import { useState } from 'react';
import {
  ArchiveRestore,
  CheckCircle2,
  DatabaseBackup,
  Download,
  HardDriveUpload,
  ShieldAlert,
  Trash2,
} from 'lucide-react';

import { api } from '@/api/client';
import { useAction, useApi } from '@/api/hooks';
import { useAuth } from '@/auth/AuthContext';
import { usePaged } from '@/components/Pager';
import { Badge, Empty, ErrorBox, fmtDate, fmtDateTime, Modal, PageHeader, Spinner, Stat } from '@/components/ui';

interface BackupRow {
  id: number;
  created_at: string;
  created_by: string;
  kind: 'manual' | 'pre_restore' | 'uploaded' | 'scheduled';
  kind_label: string;
  note: string;
  app_version: string;
  counts: Record<string, number>;
  size: number;
  sha256: string;
  restored_at: string | null;
  compatible: boolean;
  problems: string[];
}
interface BackupList {
  backups: BackupRow[];
  current: { counts: Record<string, number>; schema: Record<string, string>; app_version: string };
}

const KEY_COUNTS: [string, string][] = [
  ['processes.processnode', 'Nodes'],
  ['processes.activity', 'Activities'],
  ['processes.task', 'Tasks'],
  ['processes.processversion', 'Models'],
  ['accounts.user', 'Users'],
  ['core.auditentry', 'Audit entries'],
];
const size = (n: number) =>
  n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
const total = (c: Record<string, number>) => Object.values(c).reduce((a, b) => a + b, 0);
const KIND_TONE: Record<BackupRow['kind'], 'info' | 'warn' | 'muted' | 'ok'> = {
  manual: 'info',
  pre_restore: 'warn',
  uploaded: 'muted',
  scheduled: 'ok',
};

export default function BackupPage() {
  const { user, signOut } = useAuth();
  const q = useApi<BackupList>(['backups'], user?.is_admin ? '/system/backups/' : null);
  const [note, setNote] = useState('');
  const [restoring, setRestoring] = useState<BackupRow | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const create = useAction(() => api.post<BackupRow>('/system/backups/', { note }), [['backups']]);
  const del = useAction((id: number) => api.del(`/system/backups/${id}/`), [['backups']]);
  const [uploadErr, setUploadErr] = useState<unknown>(null);
  const [uploading, setUploading] = useState(false);
  const rows = q.data?.backups ?? [];
  const { pageRows, pager } = usePaged(rows, 10);
  if (!user?.is_admin) return <Empty>Only administrators manage backups.</Empty>;

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploadErr(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      await api.upload('/system/backups/upload/', form);
      await q.refetch();
      setDone(`Uploaded ${file.name}. Check it in the list, then restore it if needed.`);
    } catch (e) {
      setUploadErr(e);
    } finally {
      setUploading(false);
    }
  };

  const latest = rows.find((r) => r.kind !== 'pre_restore');
  const current = q.data?.current;

  return (
    <>
      <PageHeader
        help="backup"
        eyebrow="Administration"
        title="Backup & restore"
        subtitle="Take a complete copy of the application data — processes, models, activities, tasks, users and access, approvals, reference data, settings and the audit trail — and restore it when needed."
      />
      <div className="stats">
        <Stat label="Backups kept" value={rows.length} />
        <Stat
          label="Latest backup"
          value={latest ? fmtDate(latest.created_at) : '—'}
          hint={latest ? `${fmtDateTime(latest.created_at)} · ${latest.created_by}` : 'none yet'}
        />
        <Stat
          label="Rows in the application"
          value={current ? total(current.counts).toLocaleString() : '—'}
          hint={`v${current?.app_version ?? ''}`}
        />
        <Stat label="Storage used" value={size(rows.reduce((n, r) => n + r.size, 0))} />
      </div>
      {done && (
        <div className="alert alert--ok small" role="status">
          <CheckCircle2 size={15} /> {done}
        </div>
      )}

      <div className="backup-actions">
        <section className="card backup-card">
          <div className="backup-card__icon">
            <DatabaseBackup size={22} />
          </div>
          <div className="backup-card__body">
            <h3>Create a backup</h3>
            <p className="small muted">
              Takes a few seconds. The copy is kept here and can be downloaded as a .zip file.
            </p>
            <div className="backup-card__row">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={250}
                placeholder="Note, e.g. Before go-live of Procurement"
              />
              <button
                className="btn btn--primary"
                disabled={create.isPending}
                onClick={() =>
                  create.mutate(undefined, {
                    onSuccess: (b) => {
                      setNote('');
                      setDone(`Backup ${b.id} created (${size(b.size)}).`);
                    },
                  })
                }
              >
                <DatabaseBackup size={15} /> {create.isPending ? 'Creating…' : 'Create backup'}
              </button>
            </div>
            <ErrorBox error={create.error} />
          </div>
        </section>
        <section className="card backup-card">
          <div className="backup-card__icon backup-card__icon--alt">
            <HardDriveUpload size={22} />
          </div>
          <div className="backup-card__body">
            <h3>Upload a backup file</h3>
            <p className="small muted">
              A .zip downloaded from this or another X-Core environment of the same version.
            </p>
            <input type="file" accept=".zip" disabled={uploading} onChange={(e) => void upload(e.target.files?.[0])} />
            <ErrorBox error={uploadErr} />
          </div>
        </section>
      </div>

      <div className="card card--flush">
        <div className="card__head backup-list__head">
          <h3>Backups</h3>
          <span className="small muted">Newest first. A safety copy is taken automatically before every restore.</span>
        </div>
        <ErrorBox error={q.error ?? del.error} />
        {q.isLoading ? (
          <Spinner />
        ) : rows.length ? (
          <table className="table">
            <thead>
              <tr>
                <th>Taken</th>
                <th>Type</th>
                <th>Contents</th>
                <th>Size</th>
                <th>Version</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {pageRows.map((b) => (
                <tr key={b.id}>
                  <td>
                    <strong>{fmtDateTime(b.created_at)}</strong>
                    <div className="small muted">
                      #{b.id} · {b.created_by || '—'}
                      {b.note && ` · ${b.note}`}
                    </div>
                    {b.restored_at && <div className="small q-ok">Restored {fmtDateTime(b.restored_at)}</div>}
                  </td>
                  <td>
                    <Badge tone={KIND_TONE[b.kind]}>{b.kind_label}</Badge>
                  </td>
                  <td className="small">
                    <div className="backup-counts">
                      {KEY_COUNTS.map(([k, l]) => (
                        <span key={k}>
                          <strong>{b.counts[k] ?? 0}</strong> {l}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="small nowrap">{size(b.size)}</td>
                  <td className="small">
                    v{b.app_version || '?'}
                    {!b.compatible && (
                      <div title={b.problems.join('\n')}>
                        <Badge tone="bad">other version</Badge>
                      </div>
                    )}
                  </td>
                  <td className="nowrap">
                    <div className="row-actions">
                      <a
                        className="btn btn--sm btn--ghost"
                        href={api.url(`/system/backups/${b.id}/download/`)}
                        download
                      >
                        <Download size={13} /> Download
                      </a>
                      <button className="btn btn--sm" disabled={!b.compatible} onClick={() => setRestoring(b)}>
                        <ArchiveRestore size={13} /> Restore
                      </button>
                      <button
                        className="icon-btn icon-btn--sm"
                        aria-label={`Delete backup ${b.id}`}
                        onClick={() =>
                          window.confirm(`Delete backup #${b.id}? This cannot be undone.`) && del.mutate(b.id)
                        }
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty>No backups yet — create the first one before teams start entering data.</Empty>
        )}
        {pager}
      </div>

      <section className="card backup-tips small">
        <strong>Good practice</strong>
        <ul>
          <li>
            Create a backup before go-live of each department, before bulk Excel imports and before changing settings.
          </li>
          <li>
            Download important backups and keep them in a secured company location (for example SharePoint with
            restricted access).
          </li>
          <li>
            Delete old backups you no longer need; the database provider’s daily backups remain your disaster-recovery
            copy.
          </li>
          <li>Restore only into the same application version that made the backup.</li>
        </ul>
      </section>

      {restoring && (
        <RestoreModal
          backup={restoring}
          current={current?.counts ?? {}}
          onClose={() => setRestoring(null)}
          onDone={() => {
            setRestoring(null);
            void signOut();
          }}
        />
      )}
    </>
  );
}

function RestoreModal({
  backup,
  current,
  onClose,
  onDone,
}: {
  backup: BackupRow;
  current: Record<string, number>;
  onClose: () => void;
  onDone: () => void;
}) {
  const [confirm, setConfirm] = useState('');
  const restore = useAction(() => api.post(`/system/backups/${backup.id}/restore/`, { confirm }), []);
  return (
    <Modal
      title={`Restore backup #${backup.id}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose} disabled={restore.isPending}>
            Cancel
          </button>
          <button
            className="btn btn--danger"
            disabled={confirm !== 'RESTORE' || restore.isPending}
            onClick={() => restore.mutate(undefined, { onSuccess: onDone })}
          >
            <ArchiveRestore size={14} /> {restore.isPending ? 'Restoring…' : 'Replace all data'}
          </button>
        </>
      }
    >
      <div className="restore-warn">
        <ShieldAlert size={20} />
        <div>
          <strong>All current data will be replaced</strong> by the backup of {fmtDateTime(backup.created_at)}. Changes
          made since then are lost. A safety copy of the current data is taken first, and everyone is signed out.
        </div>
      </div>
      <table className="table restore-compare">
        <thead>
          <tr>
            <th />
            <th className="num">Now</th>
            <th className="num">After restore</th>
          </tr>
        </thead>
        <tbody>
          {KEY_COUNTS.map(([k, l]) => (
            <tr key={k}>
              <td>{l}</td>
              <td className="num">{current[k] ?? 0}</td>
              <td className={`num ${(backup.counts[k] ?? 0) !== (current[k] ?? 0) ? 'q-bad' : ''}`}>
                {backup.counts[k] ?? 0}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <label className="field">
        <span>Type RESTORE to confirm</span>
        <input
          value={confirm}
          onChange={(e) => setConfirm(e.target.value.toUpperCase())}
          autoFocus
          placeholder="RESTORE"
        />
      </label>
      <ErrorBox error={restore.error} />
    </Modal>
  );
}
