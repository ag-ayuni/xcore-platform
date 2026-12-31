/** System settings → SOP templates: the built-in ones and the Word templates of the organization. */
import { useRef, useState } from 'react';
import { Download, FileText, Pencil, Trash2, Upload } from 'lucide-react';

import { api } from '@/api/client';
import { useAction, useApi } from '@/api/hooks';
import type { SopChoices, SopLayout, SystemSettings, WordTemplate } from '@/api/types';
import { Field, serverFieldErrors, Toggle } from '@/components/form';
import { Loading } from '@/components/Loading';
import { Badge, ErrorBox, fmtDate, Modal } from '@/components/ui';
import { confirmAction } from '@/lib/feedback';
import { downloadFile } from '@/lib/files';

type Docs = SystemSettings['documents'];
const REFRESH = [['templates'], ['sop-choices'], ['settings']];
const LAYOUTS: { id: SopLayout; name: string; hint: string }[] = [
  {
    id: 'full',
    name: 'Full SOP',
    hint: 'Cover, document control, contents, 12 sections and diagrams. For issue and audit.',
  },
  {
    id: 'short',
    name: 'Short procedure',
    hint: 'A few pages: purpose, scope, responsibilities, procedure, exceptions, records, approval.',
  },
  {
    id: 'work_instruction',
    name: 'Work instruction',
    hint: 'For the people who do the work: what they need, every step, what to do when it waits.',
  },
];

export default function DocumentSettings({ docs, onChange }: { docs: Docs; onChange: (patch: Partial<Docs>) => void }) {
  const q = useApi<WordTemplate[]>(['templates'], '/processes/templates/');
  const rows = q.data ?? [];
  const options = [
    ...LAYOUTS.filter((l) => docs.sop_layouts.includes(l.id)).map((l) => ({ id: l.id as string, name: l.name })),
    ...rows.filter((t) => t.is_active).map((t) => ({ id: `template:${t.id}`, name: `${t.name} (Word template)` })),
  ];
  return (
    <>
      <section className="card settings-card">
        <h3>SOP</h3>
        <Toggle
          checked={docs.sop_enabled}
          onChange={(v) => onChange({ sop_enabled: v })}
          title="People can generate the SOP of a process"
        >
          The button is in the header of each process.
        </Toggle>
        {docs.sop_enabled && (
          <>
            <h4>Built-in templates people can choose</h4>
            <div className="tpl-grid">
              {LAYOUTS.map((l) => (
                <Toggle
                  key={l.id}
                  checked={docs.sop_layouts.includes(l.id)}
                  onChange={(v) =>
                    onChange({
                      sop_layouts: LAYOUTS.map((x) => x.id).filter((x) =>
                        x === l.id ? v : docs.sop_layouts.includes(x),
                      ),
                    })
                  }
                  title={l.name}
                >
                  {l.hint}
                </Toggle>
              ))}
            </div>
            <label className="field" style={{ maxWidth: 420 }}>
              <span>Template proposed first</span>
              <select
                value={options.some((o) => o.id === docs.sop_default) ? docs.sop_default : ''}
                onChange={(e) => onChange({ sop_default: e.target.value })}
              >
                {!options.some((o) => o.id === docs.sop_default) && <option value="">The first one available</option>}
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </section>
      {docs.sop_enabled && <WordTemplates rows={rows} loading={q.isLoading} error={q.error} />}
    </>
  );
}

function WordTemplates({ rows, loading, error }: { rows: WordTemplate[]; loading: boolean; error: unknown }) {
  const [edit, setEdit] = useState<WordTemplate | 'new' | null>(null);
  const choices = useApi<SopChoices>(['sop-choices'], '/processes/templates/choices/');
  const remove = useAction((t: WordTemplate) => api.del(`/processes/templates/${t.id}/`), REFRESH, {
    done: (_r, t) => ({ title: 'Template deleted', text: `“${t.name}” can no longer be chosen.` }),
    failed: 'The template was not deleted',
  });
  const askRemove = async (t: WordTemplate) => {
    const yes = await confirmAction({
      tone: 'danger',
      title: `Delete “${t.name}”?`,
      text: 'SOPs already generated with it are not affected. Download the template first if you want to keep it.',
      confirm: 'Delete',
    });
    if (yes) remove.mutate(t);
  };
  return (
    <section className="card settings-card">
      <div className="wf-head">
        <div>
          <h3>Your own Word templates</h3>
          <p className="small muted">
            Use the organization’s SOP format: put placeholders such as {'{{process_name}}'} and {'{{procedure}}'} in
            the Word document, then upload it. Start from the template below, or from your own.
          </p>
        </div>
        <span className="tpl-actions">
          <button
            className="btn btn--ghost"
            onClick={() => void downloadFile('/processes/templates/starter/', 'template')}
          >
            <Download size={14} /> Template to adapt
          </button>
          <button className="btn btn--primary" onClick={() => setEdit('new')}>
            <Upload size={14} /> Upload a template
          </button>
        </span>
      </div>
      <ErrorBox error={error} />
      {loading && <Loading shape="list" rows={3} label="Loading the templates…" />}
      <ul className="wf-list">
        {rows.map((t) => (
          <li key={t.id} className={t.is_active ? '' : 'is-off'}>
            <div className="wf-list__top">
              <FileText size={15} />
              <strong>{t.name}</strong>
              {!t.is_active && <Badge tone="off">Switched off</Badge>}
              <span className="small muted">
                {t.file_name} · {Math.max(1, Math.round(t.size / 1024))} KB · {fmtDate(t.updated_at)}
              </span>
              <span className="wf-list__actions">
                <button
                  className="icon-btn icon-btn--sm"
                  title="Download"
                  aria-label={`Download ${t.name}`}
                  onClick={() => void downloadFile(`/processes/templates/${t.id}/download/`, 'template')}
                >
                  <Download size={14} />
                </button>
                <button className="btn btn--ghost btn--sm" onClick={() => setEdit(t)}>
                  <Pencil size={13} /> Edit
                </button>
                <button
                  className="icon-btn icon-btn--sm"
                  title="Delete"
                  aria-label={`Delete ${t.name}`}
                  onClick={() => void askRemove(t)}
                >
                  <Trash2 size={14} />
                </button>
              </span>
            </div>
            {t.description && <div className="small muted">{t.description}</div>}
            {t.notes.map((n) => (
              <div key={n} className="small tpl-note">
                {n}
              </div>
            ))}
          </li>
        ))}
      </ul>
      {choices.data && (
        <details className="tpl-marks">
          <summary>Placeholders you can use</summary>
          <div className="grid grid--2">
            <div>
              <h4>Fields, anywhere in the document</h4>
              <ul>
                {choices.data.fields.map((f) => (
                  <li key={f.key}>
                    <code>{`{{${f.key}}}`}</code> {f.text}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h4>Sections, alone in a paragraph of the page</h4>
              <ul>
                {choices.data.sections.map((f) => (
                  <li key={f.key}>
                    <code>{`{{${f.key}}}`}</code> {f.text}
                    {f.key === 'procedure' && <b> (required)</b>}
                  </li>
                ))}
              </ul>
              <p className="small muted">
                The steps are numbered after the heading above {'{{procedure}}'}: under “6. Procedure” they are 6.1, 6.2
                … If your headings number themselves, write the number: {'{{procedure 6}}'}.
              </p>
            </div>
          </div>
        </details>
      )}
      {edit && <TemplateForm start={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </section>
  );
}

function TemplateForm({ start, onClose }: { start: WordTemplate | null; onClose: () => void }) {
  const [name, setName] = useState(start?.name ?? '');
  const [description, setDescription] = useState(start?.description ?? '');
  const [active, setActive] = useState(start?.is_active ?? true);
  const [file, setFile] = useState<File | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const save = useAction(
    async () => {
      if (start && !file)
        return api.patch<WordTemplate>(`/processes/templates/${start.id}/`, { name, description, is_active: active });
      const form = new FormData();
      form.append('name', name);
      form.append('description', description);
      form.append('is_active', String(active));
      if (file) form.append('file', file);
      return api.sendForm<WordTemplate>(
        start ? 'PATCH' : 'POST',
        start ? `/processes/templates/${start.id}/` : '/processes/templates/',
        form,
      );
    },
    REFRESH,
    {
      done: (t) => ({
        title: 'Template saved',
        text: `People can choose “${t.name}” when they generate an SOP.${t.notes.length ? ' Read the notes under it.' : ''}`,
      }),
      failed: 'The template was not saved',
    },
  );
  const errs = serverFieldErrors(save.error);
  return (
    <Modal
      title={start ? `Edit “${start.name}”` : 'Upload a Word template'}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn--primary"
            disabled={!name.trim() || (!start && !file) || save.isPending}
            aria-busy={save.isPending}
            onClick={() => save.mutate(undefined, { onSuccess: onClose })}
          >
            {save.isPending ? 'Checking…' : 'Save template'}
          </button>
        </>
      }
    >
      <div className="field">
        <span>{start ? 'Replace the file (optional)' : 'Word document (.docx, up to 5 MB)'}</span>
        <input
          ref={input}
          type="file"
          accept=".docx"
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            setFile(f);
            if (f && !name) setName(f.name.replace(/\.docx$/i, '').replace(/[_-]+/g, ' '));
          }}
        />
        {errs.file && <em className="field__error">{errs.file}</em>}
      </div>
      <Field label="Name" error={errs.name}>
        <input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Description" hint="Shown to people when they choose a template">
        <input value={description} maxLength={300} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <Toggle checked={active} onChange={setActive} title="People can choose it" />
      {save.error && !Object.keys(errs).length ? <ErrorBox error={save.error} /> : null}
    </Modal>
  );
}
