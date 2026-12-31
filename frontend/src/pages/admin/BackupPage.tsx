import { useState } from 'react';
import { ArchiveRestore, DatabaseBackup, Download, HardDriveUpload, ShieldAlert, Trash2 } from 'lucide-react';

import { api, type Progress } from '@/api/client';
import { confirmAction, notify } from '@/lib/feedback';
import { downloadFile } from '@/lib/files';
import { useAction, useApi } from '@/api/hooks';
import { useAuth } from '@/auth/AuthContext';
import { usePaged } from '@/components/Pager';
import { DataTable } from '@/components/DataTable';
import { useTable, type Column } from '@/lib/useTable';
import { JobProgress, Loading, type JobStep } from '@/components/Loading';
import { useStay } from '@/lib/waiting';
import { Badge, Empty, ErrorBox, fmtDate, fmtDateTime, Modal, PageHeader, Stat } from '@/components/ui';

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
/** the steps as the server names them (apps/core/backup.py) */
const BACKUP_STEPS: JobStep[] = [
  { key: 'collect', label: 'Collect the data' },
  { key: 'pack', label: 'Compress and seal the file' },
  { key: 'save', label: 'Keep it in the list' },
];
const RESTORE_STEPS: JobStep[] = [
  { key: 'check', label: 'Check the backup file' },
  { key: 'safety', label: 'Take a safety copy of the current data' },
  { key: 'clear', label: 'Make room for the backup' },
  { key: 'load', label: 'Bring back the data' },
  { key: 'finish', label: 'Check that everything fits together' },
];
const UPLOAD_STEPS: JobStep[] = [
  { key: 'send', label: 'Send the file' },
  { key: 'check', label: 'Check that it is complete and unchanged' },
];

const KIND_TONE: Record<BackupRow['kind'], 'info' | 'warn' | 'muted' | 'ok'> = {
  manual: 'info',
  pre_restore: 'warn',
  uploaded: 'muted',
  scheduled: 'ok',
};

const COLUMNS: Column<BackupRow>[] = [
  { id: 'taken', label: 'Taken', first: 'desc', sort: (b) => b.created_at },
  { id: 'type', label: 'Type', sort: (b) => b.kind_label },
  {
    id: 'contents',
    label: 'Contents',
    first: 'desc',
    sort: (b) => KEY_COUNTS.reduce((n, [k]) => n + (b.counts[k] ?? 0), 0),
  },
  { id: 'size', label: 'Size', first: 'desc', sort: (b) => b.size },
  { id: 'version', label: 'Version', first: 'desc', sort: (b) => b.app_version },
  { id: 'actions', label: '' },
];

export default function BackupPage() {
  const { user, signOut } = useAuth();
  const q = useApi<BackupList>(['backups'], user?.is_admin ? '/system/backups/' : null);
  const [note, setNote] = useState('');
  const [restoring, setRestoring] = useState<BackupRow | null>(null);
  const [making, setMaking] = useState<Progress | null>(null);
  const create = useAction(() => api.follow<BackupRow>('/system/backups/', { note }, setMaking), [['backups']], {
    done: (b) => ({
      title: 'Backup created',
      text: `Backup #${b.id} (${size(b.size)}) is in the list. Download it to keep a copy outside the application.`,
    }),
    failed: 'The backup was not created',
  });
  const del = useAction((b: BackupRow) => api.del(`/system/backups/${b.id}/`), [['backups']], {
    done: (_, b) => ({ title: 'Backup deleted', text: `Backup #${b.id} of ${fmtDateTime(b.created_at)} is gone.` }),
    failed: (b) => `Backup #${b.id} was not deleted`,
  });
  const askDelete = async (b: BackupRow) => {
    const yes = await confirmAction({
      tone: 'danger',
      title: `Delete backup #${b.id}?`,
      text: `The backup of ${fmtDateTime(b.created_at)} is removed for good. You can no longer restore it unless you downloaded it.`,
      confirm: 'Delete backup',
    });
    if (yes) del.mutate(b);
  };
  const [uploadErr, setUploadErr] = useState<unknown>(null);
  const [uploading, setUploading] = useState<Progress | null>(null);
  useStay(!!uploading);
  const rows = q.data?.backups ?? [];
  const table = useTable('backups', rows, COLUMNS);
  const { pageRows, pager } = usePaged(table.rows, 10, table.key);
  if (!user?.is_admin) return <Empty>Only administrators manage backups.</Empty>;

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploadErr(null);
    setUploading({ step: 'send', percent: 0 });
    try {
      const form = new FormData();
      form.append('file', file);
      await api.uploadLarge('/system/backups/upload/', form, (percent) =>
        // the server checks the whole file once it is there: how long that takes is not known
        setUploading(percent < 100 ? { step: 'send', percent } : { step: 'check' }),
      );
      await q.refetch();
      notify.success({
        title: 'Backup uploaded',
        text: `${file.name} was checked and is in the list. Restore it if you need it.`,
      });
    } catch (e) {
      setUploadErr(e);
      notify.error('The backup was not uploaded', e);
    } finally {
      setUploading(null);
    }
  };

  const latest = rows.find((r) => r.kind !== 'pre_restore');
  const current = q.data?.current;

  return (
    <>
      <PageHeader
        help="backup"
        eyebrow="System administration"
        title="Backup & Restore"
        subtitle="Take a complete copy of the application data — processes, models, activities, tasks, users and access, approvals, reference data, settings and the audit trail — and restore it when needed."
      />
      <div className="stats">
        <Stat loading={!q.data} label="Backups kept" value={rows.length} />
        <Stat
          loading={!q.data}
          label="Latest backup"
          value={latest ? fmtDate(latest.created_at) : '—'}
          hint={latest ? `${fmtDateTime(latest.created_at)} · ${latest.created_by}` : 'none yet'}
        />
        <Stat
          loading={!q.data}
          label="Rows in the application"
          value={current ? total(current.counts).toLocaleString() : '—'}
          hint={`v${current?.app_version ?? ''}`}
        />
        <Stat loading={!q.data} label="Storage used" value={size(rows.reduce((n, r) => n + r.size, 0))} />
      </div>

      <div className="backup-actions">
        <section className="card backup-card">
          <div className="backup-card__icon">
            <DatabaseBackup size={22} />
          </div>
          <div className="backup-card__body">
            <h3>Create a backup</h3>
            <p className="small muted">The copy is kept here and can be downloaded as a .zip file.</p>
            {create.isPending ? (
              <JobProgress
                title="Creating the backup"
                steps={BACKUP_STEPS}
                progress={making}
                note="You can go on working. The backup is finished also when you leave this page."
              />
            ) : (
              <div className="backup-card__row">
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={250}
                  placeholder="Note, e.g. Before go-live of Procurement"
                />
                <button
                  className="btn btn--primary"
                  onClick={() => {
                    setMaking(null);
                    create.mutate(undefined, { onSuccess: () => setNote('') });
                  }}
                >
                  <DatabaseBackup size={15} /> Create backup
                </button>
              </div>
            )}
          </div>
        </section>
        <section className="card backup-card">
          <div className="backup-card__icon backup-card__icon--alt">
            <HardDriveUpload size={22} />
          </div>
          <div className="backup-card__body">
            <h3>Upload a backup file</h3>
            <p className="small muted">
              A .zip downloaded from this or another Process Hub environment of the same version.
            </p>
            {uploading ? (
              <JobProgress
                title="Uploading the backup"
                steps={UPLOAD_STEPS}
                progress={uploading}
                note="Stay on this page until the file has arrived."
              />
            ) : (
              <input type="file" accept=".zip" onChange={(e) => void upload(e.target.files?.[0])} />
            )}
            <ErrorBox error={uploadErr} />
          </div>
        </section>
      </div>

      <div className="card card--flush">
        <div className="card__head backup-list__head">
          <h3>Backups</h3>
          <span className="small muted">Newest first. A safety copy is taken automatically before every restore.</span>
        </div>
        <ErrorBox error={q.error} onRetry={q.refetch} retrying={q.isFetching} />
        {q.isLoading ? (
          <Loading shape="table" rows={4} label="Loading the backups…" />
        ) : rows.length ? (
          <DataTable table={table}>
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
                      <button
                        className="btn btn--sm btn--ghost"
                        onClick={() => void downloadFile(`/system/backups/${b.id}/download/`, `backup #${b.id}`)}
                      >
                        <Download size={13} /> Download
                      </button>
                      <button className="btn btn--sm" disabled={!b.compatible} onClick={() => setRestoring(b)}>
                        <ArchiveRestore size={13} /> Restore
                      </button>
                      <button
                        className="icon-btn icon-btn--sm"
                        aria-label={`Delete backup ${b.id}`}
                        onClick={() => void askDelete(b)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        ) : !q.data ? null : (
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
            void signOut({
              title: 'Backup restored',
              text: `The data is as it was on ${fmtDateTime(restoring.created_at)}. Everyone was signed out: sign in again to continue.`,
              tone: 'success',
            });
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
  const compare = useTable('restore', KEY_COUNTS, [
    { id: 'what', label: 'Contents', sort: ([, l]) => l },
    { id: 'now', label: 'Now', className: 'num', sort: ([k]) => current[k] ?? 0 },
    { id: 'after', label: 'After restore', className: 'num', sort: ([k]) => backup.counts[k] ?? 0 },
  ]);
  const [confirm, setConfirm] = useState('');
  const [progress, setProgress] = useState<Progress | null>(null);
  const restore = useAction(() => api.follow(`/system/backups/${backup.id}/restore/`, { confirm }, setProgress), [], {
    done: null, // the sign-in page says it: everyone is signed out
    failed: 'The backup was not restored',
  });
  useStay(restore.isPending);
  if (restore.isPending || restore.isSuccess)
    return (
      <Modal title={`Restore backup #${backup.id}`} onClose={onClose} locked>
        <JobProgress
          title={`Bringing back the data of ${fmtDateTime(backup.created_at)}`}
          steps={RESTORE_STEPS}
          progress={progress}
          note={
            <>
              Please keep this page open. Other people may have to wait until it is finished. The data is replaced all
              at once at the end: if anything goes wrong, it stays as it is now.
            </>
          }
        />
      </Modal>
    );
  return (
    <Modal
      title={`Restore backup #${backup.id}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn--danger"
            disabled={confirm !== 'RESTORE'}
            onClick={() => {
              setProgress(null);
              restore.mutate(undefined, { onSuccess: onDone });
            }}
          >
            <ArchiveRestore size={14} /> Replace all data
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
      <DataTable table={compare} className="restore-compare">
        <tbody>
          {compare.rows.map(([k, l]) => (
            <tr key={k}>
              <td>{l}</td>
              <td className="num">{current[k] ?? 0}</td>
              <td className={`num ${(backup.counts[k] ?? 0) !== (current[k] ?? 0) ? 'q-bad' : ''}`}>
                {backup.counts[k] ?? 0}
              </td>
            </tr>
          ))}
        </tbody>
      </DataTable>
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
