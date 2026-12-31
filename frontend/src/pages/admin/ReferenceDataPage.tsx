import { useMemo, useState } from 'react';
import { Building2, Database, Pencil, Plus, Trash2, Users } from 'lucide-react';

import { api } from '@/api/client';
import { confirmAction } from '@/lib/feedback';
import { useAction, useApi, useReferenceCategories } from '@/api/hooks';
import { useAuth } from '@/auth/AuthContext';
import { Field, FormErrorSummary, maxLen, minLen, pattern, range, required, useForm } from '@/components/form';
import { Loading } from '@/components/Loading';
import { DataTable } from '@/components/DataTable';
import { useTable, type Column } from '@/lib/useTable';
import { Badge, Empty, ErrorBox, Modal, PageHeader, SearchBox } from '@/components/ui';
import { usePaged } from '@/components/Pager';

type Row = Record<string, unknown>;

interface ListSpec {
  id: string;
  label: string;
  group: 'Reference lists' | 'Job architecture (HCM)';
  hint: string;
  path: string;
  query?: Record<string, string>;
  key: 'id' | 'code';
  nameField: 'name' | 'title';
  extra?: 'job_family' | 'sub_job_family';
  usedBy: string;
}

const REF_HINTS: Record<string, string> = {
  system: 'Executing systems named on processes and on activities.',
  domain: 'Domains a process can serve (process profile › Applicable domain).',
  document_type: 'Types of governing documents linked to a process.',
  frequency: 'How often an L5 task is done.',
  control_type: 'Types of controls that mitigate a process risk.',
  external_party: 'Parties that may appear as external BPMN lanes.',
};

const HCM: ListSpec[] = [
  {
    id: 'bu',
    label: 'Entities (business units)',
    group: 'Job architecture (HCM)',
    hint: 'Applicable entities of a process: HLD, ISB, EQP, PRD.',
    path: '/hcm/business-units/',
    key: 'code',
    nameField: 'name',
    usedBy: 'Process main data · users',
  },
  {
    id: 'jf',
    label: 'Job families',
    group: 'Job architecture (HCM)',
    hint: 'Top level of the job architecture.',
    path: '/hcm/job-families/',
    key: 'code',
    nameField: 'name',
    usedBy: 'Process main data',
  },
  {
    id: 'sjf',
    label: 'Sub job families',
    group: 'Job architecture (HCM)',
    hint: 'Map to BPMN lanes (roles) of the process models.',
    path: '/hcm/sub-job-families/',
    key: 'code',
    nameField: 'name',
    extra: 'job_family',
    usedBy: 'BPMN lanes (roles)',
  },
  {
    id: 'jobs',
    label: 'Jobs',
    group: 'Job architecture (HCM)',
    hint: 'Accountable owner job of a process.',
    path: '/hcm/jobs/',
    key: 'code',
    nameField: 'title',
    extra: 'sub_job_family',
    usedBy: 'Process owner job',
  },
];

export default function ReferenceDataPage() {
  const { user } = useAuth();
  const cats = useReferenceCategories();
  const specs: ListSpec[] = useMemo(
    () => [
      ...(cats.data ?? []).map(
        (c): ListSpec => ({
          id: c.id,
          label: c.label,
          group: 'Reference lists',
          hint: REF_HINTS[c.id] ?? '',
          path: '/reference/items/',
          query: { category: c.id },
          key: 'id',
          nameField: 'name',
          usedBy: 'Validated on save',
        }),
      ),
      ...HCM,
    ],
    [cats.data],
  );
  const [active, setActive] = useState('system');
  const spec = specs.find((s) => s.id === active) ?? specs[0];
  if (!user?.is_admin) return <Empty>Only administrators maintain reference data.</Empty>;

  return (
    <>
      <PageHeader
        help="reference"
        eyebrow="System administration"
        title="Reference Data"
        subtitle="The lists every form in the application offers — executing systems, applicable domains, document and control types, external parties and the job architecture (entities, job families, sub job families, jobs). Changes apply immediately."
      />
      <div className="ref-layout">
        <nav className="ref-nav card" aria-label="Lists">
          {(['Reference lists', 'Job architecture (HCM)'] as const).map((group) => (
            <div key={group}>
              <div className="ref-nav__group">
                {group === 'Reference lists' ? <Database size={13} /> : <Building2 size={13} />} {group}
              </div>
              {specs
                .filter((s) => s.group === group)
                .map((s) => {
                  const count = cats.data?.find((c) => c.id === s.id)?.count;
                  return (
                    <button
                      key={s.id}
                      className={`ref-nav__item ${spec?.id === s.id ? 'is-active' : ''}`}
                      onClick={() => setActive(s.id)}
                    >
                      <span>{s.label}</span>
                      {count !== undefined && <span className="tab__count">{count}</span>}
                    </button>
                  );
                })}
            </div>
          ))}
          <p className="small muted ref-nav__foot">
            <Users size={12} /> Job architecture lists are maintained here until the Oracle Fusion HCM sync is
            connected.
          </p>
        </nav>
        {cats.isLoading || !spec ? <Loading shape="table" cols={4} /> : <ListPanel key={spec.id} spec={spec} />}
      </div>
    </>
  );
}

function ListPanel({ spec }: { spec: ListSpec }) {
  const list = useApi<Row[]>(['ref', spec.id], spec.path, spec.query);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Row | 'new' | null>(null);
  const del = useAction(
    (row: Row) => api.del(`${spec.path}${String(row[spec.key])}/`),
    [['ref'], ['reference'], ['reference-categories'], ['hcm'], ['sjf']],
    {
      done: (_, row) => ({
        title: 'Value deleted',
        text: `“${String(row[spec.nameField])}” is no longer in ${spec.label}.`,
      }),
      failed: (row) => `“${String(row[spec.nameField])}” was not deleted`,
    },
  );
  const askDelete = async (row: Row) => {
    const yes = await confirmAction({
      tone: 'danger',
      title: `Delete “${String(row[spec.nameField])}”?`,
      text: `It is removed from ${spec.label} for everyone. This cannot be undone.`,
      points:
        spec.key === 'id'
          ? ['To keep it for old records but hide it from the lists, edit it and make it inactive.']
          : undefined,
      confirm: 'Delete',
    });
    if (yes) del.mutate(row);
  };
  const rows = (list.data ?? []).filter(
    (r) => !q || `${r.code} ${r[spec.nameField]} ${r.description ?? ''}`.toLowerCase().includes(q.toLowerCase()),
  );
  const own = spec.key === 'id';
  const columns: Column<Row>[] = [
    { id: 'code', label: 'Code', sort: (r) => String(r.code) },
    { id: 'name', label: spec.nameField === 'title' ? 'Title' : 'Name', sort: (r) => String(r[spec.nameField]) },
    ...(own
      ? [{ id: 'description', label: 'Description', sort: (r: Row) => String(r.description ?? '') }]
      : spec.extra === 'job_family'
        ? [{ id: 'family', label: 'Job family', sort: (r: Row) => String(r.job_family_name ?? r.job_family) }]
        : []),
    ...(spec.extra === 'sub_job_family'
      ? [
          { id: 'sub', label: 'Sub job family', sort: (r: Row) => String(r.sub_job_family) },
          {
            id: 'grade',
            label: 'Grade',
            className: 'num',
            sort: (r: Row) => (r.grade == null ? null : Number(r.grade)),
          },
        ]
      : []),
    ...(own ? [{ id: 'status', label: 'Status', sort: (r: Row) => (r.is_active ? 0 : 1) }] : []),
    { id: 'actions', label: '' },
  ];
  const table = useTable(`reference-${spec.label}`, rows, columns);
  const { pageRows, pager } = usePaged(table.rows, 20, `${spec.label}|${q}|${table.key}`);

  return (
    <section className="card ref-panel">
      <div className="card__head">
        <div>
          <h3>{spec.label}</h3>
          <p className="small muted">
            {spec.hint} <span className="ref-used">Used by: {spec.usedBy}</span>
          </p>
        </div>
        <button className="btn btn--primary" onClick={() => setEdit('new')}>
          <Plus size={15} /> Add
        </button>
      </div>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder={`Search ${spec.label.toLowerCase()}…`} />
        <span className="small muted">{list.isLoading ? '' : `${rows.length} items`}</span>
      </div>
      <ErrorBox error={list.error} onRetry={list.refetch} retrying={list.isFetching} />
      {list.isLoading ? (
        <Loading shape="table" cols={4} label="Loading the list…" />
      ) : (
        <DataTable table={table} className="table--hover">
          <tbody>
            {pageRows.map((r) => (
              <tr key={String(r[spec.key])} className={r.is_active === false ? 'is-inactive' : ''}>
                <td>
                  <code>{String(r.code)}</code>
                </td>
                <td>
                  <strong>{String(r[spec.nameField])}</strong>
                </td>
                {spec.key === 'id' && <td className="small muted">{String(r.description || '—')}</td>}
                {spec.extra === 'job_family' && <td className="small">{String(r.job_family_name ?? r.job_family)}</td>}
                {spec.extra === 'sub_job_family' && (
                  <>
                    <td className="small">{String(r.sub_job_family)}</td>
                    <td className="num">{r.grade == null ? '—' : String(r.grade)}</td>
                  </>
                )}
                {spec.key === 'id' && (
                  <td>{r.is_active ? <Badge tone="ok">Active</Badge> : <Badge tone="off">Inactive</Badge>}</td>
                )}
                <td className="row-actions">
                  <button className="icon-btn" aria-label="Edit" onClick={() => setEdit(r)}>
                    <Pencil size={14} />
                  </button>
                  <button className="icon-btn" aria-label="Delete" onClick={() => void askDelete(r)}>
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
      {pager}
      {list.data && !rows.length && <Empty>Nothing here yet — add the first item.</Empty>}
      {edit && <ItemModal spec={spec} row={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </section>
  );
}

function ItemModal({ spec, row, onClose }: { spec: ListSpec; row: Row | null; onClose: () => void }) {
  const isNew = !row;
  const jf = useApi<Row[]>(['hcm', 'jf'], spec.extra === 'job_family' ? '/hcm/job-families/' : null);
  const sjf = useApi<Row[]>(['sjf'], spec.extra === 'sub_job_family' ? '/hcm/sub-job-families/' : null);
  const codeRule =
    spec.key === 'id'
      ? pattern(/^[A-Z0-9][A-Z0-9_-]{0,39}$/, 'Upper-case letters, digits, - or _ (max 40).')
      : pattern(/^[A-Z0-9][A-Z0-9-]{1,19}$/, '2–20 upper-case letters, digits or hyphens.');
  const form = useForm(
    {
      code: String(row?.code ?? ''),
      name: String(row?.[spec.nameField] ?? ''),
      description: String(row?.description ?? ''),
      order: String(row?.order ?? '100'),
      parent: String(row?.[spec.extra ?? ''] ?? ''),
      grade: row?.grade == null ? '' : String(row.grade),
    },
    {
      code: [required(), codeRule],
      name: [required(), minLen(2), maxLen(150)],
      order: spec.key === 'id' ? [range(0, 9999)] : [],
      parent: spec.extra ? [required()] : [],
      grade: [range(1, 30)],
    },
  );
  const [activeFlag, setActiveFlag] = useState(row?.is_active !== false);
  const save = useAction(
    () => {
      const v = form.values;
      const body: Row =
        spec.key === 'id'
          ? {
              category: spec.query?.category,
              code: v.code,
              name: v.name,
              description: v.description,
              order: Number(v.order || 0),
              is_active: activeFlag,
            }
          : { code: v.code, [spec.nameField]: v.name };
      if (spec.extra) body[spec.extra] = v.parent;
      if (spec.extra === 'sub_job_family') body.grade = v.grade ? Number(v.grade) : null;
      return isNew ? api.post(spec.path, body) : api.patch(`${spec.path}${String(row[spec.key])}/`, body);
    },
    [['ref'], ['reference'], ['reference-categories'], ['hcm'], ['sjf']],
    {
      done: () => ({
        title: isNew ? 'Value added' : 'Value updated',
        text: `“${form.values.name}” is ${spec.key === 'id' && !activeFlag ? 'saved as inactive: it is hidden from the lists' : `ready to use in ${spec.label}`}.`,
      }),
      failed: isNew ? 'The value was not added' : 'The value was not updated',
    },
  );
  const parents = (spec.extra === 'job_family' ? jf.data : sjf.data) ?? [];

  return (
    <Modal
      title={`${isNew ? 'Add to' : 'Edit'} ${spec.label.toLowerCase()}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn--primary"
            disabled={save.isPending}
            aria-busy={save.isPending}
            onClick={() => form.check() && save.mutate(undefined, { onSuccess: onClose, onError: form.applyServer })}
          >
            {save.isPending ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <FormErrorSummary count={form.errorCount} error={save.error} />
      <div className="form-grid">
        <Field
          label="Code"
          required
          error={form.errors.code}
          hint={!isNew && spec.key === 'code' ? 'The code is the key and cannot change' : undefined}
        >
          <input
            {...form.bind('code')}
            disabled={!isNew && spec.key === 'code'}
            onChange={(e) => form.set('code', e.target.value.toUpperCase())}
          />
        </Field>
        <Field
          label={spec.nameField === 'title' ? 'Title' : 'Name'}
          required
          error={form.errors.name}
          hint={spec.key === 'id' ? 'Shown in forms and stored on records' : undefined}
        >
          <input {...form.bind('name')} />
        </Field>
        {spec.extra && (
          <Field
            label={spec.extra === 'job_family' ? 'Job family' : 'Sub job family'}
            required
            error={form.errors.parent}
          >
            <select {...form.bind('parent')}>
              <option value="">Choose…</option>
              {parents.map((p) => (
                <option key={String(p.code)} value={String(p.code)}>
                  {String(p.code)} · {String(p.name)}
                </option>
              ))}
            </select>
          </Field>
        )}
        {spec.extra === 'sub_job_family' && (
          <Field label="Grade" error={form.errors.grade}>
            <input type="number" {...form.bind('grade')} />
          </Field>
        )}
        {spec.key === 'id' && (
          <>
            <Field label="Order" error={form.errors.order} hint="Lower numbers come first">
              <input type="number" {...form.bind('order')} />
            </Field>
            <Field label="Description" span={2}>
              <textarea {...form.bind('description')} rows={2} maxLength={500} />
            </Field>
            <label className="check">
              <input type="checkbox" checked={activeFlag} onChange={(e) => setActiveFlag(e.target.checked)} />
              <span>
                <strong>Active</strong> — offered in forms (inactive values stay on existing records)
              </span>
            </label>
          </>
        )}
      </div>
      {!isNew && spec.key === 'id' && (
        <p className="small muted">Renaming changes what new records store; records saved earlier keep the old name.</p>
      )}
    </Modal>
  );
}
