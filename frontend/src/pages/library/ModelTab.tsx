import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  FileUp,
  GitBranchPlus,
  GitCompareArrows,
  Minus,
  PanelRightClose,
  PanelRightOpen,
  PencilLine,
  Plus,
  Send,
  Shapes,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';

import { api } from '@/api/client';
import { confirmAction, notify } from '@/lib/feedback';
import { useAction, useActivities, useApi, useVersion, useVersions } from '@/api/hooks';
import type { Activity, Lane, ProcessNode, ProcessVersion, VersionDiff } from '@/api/types';
import { Field, FormErrorSummary, maxLen, pattern, required, useForm } from '@/components/form';
import { JobProgress, Loading } from '@/components/Loading';
import { Badge, Empty, ErrorBox, fmtDate, Modal, useFullscreen } from '@/components/ui';

import { BpmnPanel, type DiffMark, type SelectedElement } from './BpmnPanel';
import { ModelBuilderCard, ModelWizard } from './ModelBuilder';
import { GenerateDialog } from './GenerateFromList';
import { NotationModal } from './NotationModal';
import { ModelEditorProvider, useModelEditor } from './modelEditor';
import { ModelInspector, useBadges } from './ModelInspector';
import { SubmitDialog } from './StandardTabs';

const fileName = (v: ProcessVersion) => `${v.process_code}_${v.kind}_v${v.version}`.replace(/\s+/g, '_');

export function ModelTab({ node, canEdit }: { node: ProcessNode; canEdit: boolean }) {
  const versions = useVersions(node.code);
  const list = useMemo(() => versions.data ?? [], [versions.data]);
  const live = list.find((v) => v.kind === 'To-Be' && v.status === 'Approved') ?? list[0];
  // modelers open on the draft they are working on; everyone else on the live (approved) model
  const workingDraft = list.find((v) => v.kind === 'To-Be' && v.status === 'Draft');
  const [chosen, setChosen] = useState<number | null>(null);
  const id = chosen ?? (canEdit && workingDraft ? workingDraft.id : live?.id) ?? null;
  const version = useVersion(id);
  const [compare, setCompare] = useState(false);
  const [importing, setImporting] = useState(false);
  const inv = [
    ['versions'],
    ['version'],
    ['approvals'],
    ['node'],
    ['tree'],
    ['activities'],
    ['lanes'],
    ['tasks'],
    ['index'],
  ];
  const save = useAction(
    (v: { xml: string; base: string }) =>
      api.put(`/processes/versions/${id}/model/`, { bpmn_xml: v.xml, base_xml: v.base }),
    [['version'], ['versions'], ['activities'], ['lanes'], ['tasks'], ['node'], ['index']],
    {
      done: {
        key: 'model',
        title: 'Model saved',
        text: 'The activities, roles and tasks of the process follow it. Submit the draft for approval when it is ready.',
      },
      failed: 'The model was not saved',
    },
  );
  const acts = useActivities({ process__code: node.code, in_current_model: true });
  const activities = useMemo(() => acts.data ?? [], [acts.data]);
  const badges = useBadges(activities);
  const [selected, setSelected] = useState<SelectedElement | null>(null);
  const [showDetails, setShowDetails] = useState(true);
  // full screen covers the model and its details panel: selecting an element shows its details on the same screen
  const stageFs = useFullscreen<HTMLDivElement>();
  useEffect(() => {
    if (stageFs.on) setShowDetails(true);
  }, [stageFs.on]);
  const inspect = showDetails;
  useEffect(() => setSelected(null), [id]);
  const draft = useAction(
    (v: ProcessVersion) => api.post<ProcessVersion>(`/processes/versions/${v.id}/new-draft/`, {}),
    inv,
    {
      done: (d, from) => ({
        title: `Draft v${d.version} created`,
        text: `It starts from v${from.version}, which ${from.status === 'Approved' ? 'stays live' : 'is kept'}. Edit the draft, then submit it for approval.`,
      }),
      failed: 'The new version was not created',
    },
  );
  const [submitting, setSubmitting] = useState<ProcessVersion | null>(null);
  const [wizard, setWizard] = useState(false);
  const [notation, setNotation] = useState(false);
  const [fromList, setFromList] = useState(false);
  const modelerRef = useRef<unknown>(null);
  const editor = useModelEditor(
    node,
    canEdit,
    version.data && version.data.status === 'Draft'
      ? {
          versionId: version.data.id,
          modeler: () => modelerRef.current,
          save: (xml, renames, base) =>
            api.put(`/processes/versions/${version.data!.id}/model/`, {
              bpmn_xml: xml,
              base_xml: base,
              lane_renames: renames ?? [],
            }),
        }
      : undefined,
  );

  if (versions.isLoading) return <Loading shape="model" chip height={560} label="Loading the model…" />;
  if (!list.length)
    return (
      <Empty>
        No BPMN model yet.{' '}
        {canEdit && (
          <>
            <ModelBuilderCard node={node} />
            <button className="btn btn--sm" onClick={() => setImporting(true)}>
              <Upload size={14} /> Import a BPMN or Visio file
            </button>
            {importing && (
              <ImportBpmnModal node={node} versions={list} onClose={() => setImporting(false)} onDone={setChosen} />
            )}
          </>
        )}
      </Empty>
    );
  const v = list.find((x) => x.id === id);
  const detail = version.data;
  const openDraft = v
    ? list.find((x) => x.kind === v.kind && (x.status === 'Draft' || x.status === 'In review'))
    : undefined;
  const groups = (['To-Be', 'As-Is'] as const).map((k) => ({ kind: k, items: list.filter((x) => x.kind === k) }));

  return (
    <section className="model-tab">
      <aside className="version-rail">
        {groups.map((g) => (
          <div key={g.kind}>
            <div className="version-rail__head">{g.kind}</div>
            {g.items.map((x) => (
              <button
                key={x.id}
                className={`version-chip ${x.id === id ? 'is-active' : ''} version-chip--${x.status.replace(' ', '-').toLowerCase()}`}
                onClick={() => setChosen(x.id)}
              >
                <span className="version-chip__v">v{x.version}</span>
                <Badge>{x.status}</Badge>
                <span className="version-chip__date">{fmtDate(x.approved_at ?? x.created_at)}</span>
              </button>
            ))}
          </div>
        ))}
      </aside>

      <div className="model-main">
        <div className="model-head">
          <div>
            <div className="model-head__title">
              {v?.kind} model · v{v?.version} <Badge>{v?.status}</Badge>
              {v?.id === live?.id && v?.status === 'Approved' && <Badge tone="ok">live</Badge>}
            </div>
            <div className="small muted">
              {v?.based_on_label ? `Based on ${v.based_on_label} · ` : ''}
              {v?.approved_at
                ? `approved ${fmtDate(v.approved_at)} by ${v.approved_by}`
                : `created ${fmtDate(v?.created_at)}`}
            </div>
            {v?.note && <p className="model-head__note">{v.note}</p>}
          </div>
          <div className="model-head__actions">
            <button
              className="btn btn--ghost"
              onClick={() => setNotation(true)}
              title="Every BPMN 2.0 element and what it means"
            >
              <Shapes size={15} /> BPMN 2.0 notation
            </button>
            {canEdit && !list.some((x) => x.kind === 'To-Be' && x.status === 'In review') && (
              <button
                className="btn btn--ghost"
                onClick={() => setWizard(true)}
                title="Describe roles, activities and decisions — the Process Hub draws the model"
              >
                <Wand2 size={15} /> Model builder
              </button>
            )}
            {canEdit &&
              node.to_be_outline.length > 0 &&
              !list.some((x) => x.kind === 'To-Be' && x.status === 'In review') && (
                <button
                  className="btn btn--ghost"
                  onClick={() => setFromList(true)}
                  title="Draw a new draft from the TO-BE activities of the process; the open draft is kept"
                >
                  <Sparkles size={15} /> From TO-BE activities
                </button>
              )}
            {canEdit && (
              <button
                className="btn btn--ghost"
                onClick={() => setImporting(true)}
                title="Import a .bpmn file from Signavio, Camunda, Bizagi, Visio …"
              >
                <Upload size={15} /> Import BPMN / Visio
              </button>
            )}
            <button
              className={`btn btn--ghost ${showDetails ? 'is-on' : ''}`}
              onClick={() => setShowDetails((x) => !x)}
              title="Show the details of the selected element"
            >
              {showDetails ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />} Details
            </button>
            <button className="btn btn--ghost" onClick={() => setCompare(true)} disabled={list.length < 2}>
              <GitCompareArrows size={15} /> Compare versions
            </button>
            {canEdit && v?.status === 'Approved' && !openDraft && (
              <button
                className="btn"
                disabled={draft.isPending}
                aria-busy={draft.isPending}
                onClick={() => draft.mutate(v, { onSuccess: (d) => setChosen(d.id) })}
              >
                <GitBranchPlus size={15} /> New version
              </button>
            )}
            {canEdit && (v?.status === 'Superseded' || v?.status === 'Draft') && openDraft?.status !== 'In review' && (
              <button
                className="btn btn--ghost"
                disabled={draft.isPending}
                aria-busy={draft.isPending}
                title={
                  v.status === 'Draft'
                    ? 'Keep this draft as it is and go on in a copy, to compare the two later'
                    : 'Make a new draft from this version; the draft that is open now is kept'
                }
                onClick={() => draft.mutate(v, { onSuccess: (d) => setChosen(d.id) })}
              >
                <GitBranchPlus size={15} /> {v.status === 'Draft' ? 'Keep & copy' : 'Go on from here'}
              </button>
            )}
            {canEdit && openDraft && openDraft.id !== v?.id && (
              <button className="btn btn--ghost" onClick={() => setChosen(openDraft.id)}>
                <PencilLine size={15} /> Open v{openDraft.version} {openDraft.status.toLowerCase()}
              </button>
            )}
            {canEdit && v?.status === 'Draft' && (
              <button className="btn" onClick={() => setSubmitting(v)}>
                <Send size={15} /> Submit for approval
              </button>
            )}
          </div>
        </div>
        {submitting && (
          <SubmitDialog version={submitting} onClose={() => setSubmitting(null)} onDone={() => setSubmitting(null)} />
        )}
        {detail?.bpmn_xml && v ? (
          <div
            ref={stageFs.ref}
            className={`model-stage ${inspect ? 'model-stage--inspect' : ''} ${selected ? 'has-selection' : 'no-selection'} ${stageFs.on ? 'model-stage--fs' : ''}`}
          >
            <BpmnPanel
              key={detail.id}
              xml={detail.bpmn_xml}
              fileName={fileName(v)}
              editable={canEdit && detail.status === 'Draft'}
              saving={save.isPending}
              onSave={(xml, base) => save.mutateAsync({ xml, base })}
              onSelect={setSelected}
              badges={badges}
              metadataUrl={`/processes/versions/${detail.id}/export/`}
              modelerRef={modelerRef}
              fullscreen={stageFs}
              views
            />
            {inspect && (
              <ModelEditorProvider value={editor}>
                <ModelInspector
                  node={node}
                  selected={selected}
                  activities={activities}
                  canEdit={canEdit}
                  isDraft={detail.status === 'Draft'}
                  onClose={() => setShowDetails(false)}
                />
              </ModelEditorProvider>
            )}
          </div>
        ) : (
          <Loading shape="model" chip height={560} label="Loading the model…" />
        )}
      </div>
      {importing && (
        <ImportBpmnModal node={node} versions={list} onClose={() => setImporting(false)} onDone={setChosen} />
      )}
      {notation && <NotationModal onClose={() => setNotation(false)} />}
      {wizard && (
        <ModelWizard
          node={node}
          onClose={() => setWizard(false)}
          onDone={(r) => {
            setWizard(false);
            setChosen(r.version);
          }}
        />
      )}
      {fromList && (
        <GenerateDialog
          node={node}
          onClose={() => setFromList(false)}
          onDone={(id) => {
            setFromList(false);
            setChosen(id);
          }}
        />
      )}
      {compare && v && <CompareModal versions={list} initialTarget={v} onClose={() => setCompare(false)} />}
    </section>
  );
}

function CompareModal({
  versions,
  initialTarget,
  onClose,
}: {
  versions: ProcessVersion[];
  initialTarget: ProcessVersion;
  onClose: () => void;
}) {
  const defaultBase =
    versions.find((x) => x.id === initialTarget.based_on) ?? versions.find((x) => x.id !== initialTarget.id)!;
  const [base, setBase] = useState(defaultBase.id);
  const [target, setTarget] = useState(initialTarget.id);
  const diff = useApi<VersionDiff>(['compare', base, target], base !== target ? '/processes/versions/compare/' : null, {
    a: base,
    b: target,
  });
  const a = useVersion(base);
  const b = useVersion(target);
  const d = diff.data;

  const marksA = useMemo<Record<string, DiffMark>>(
    () =>
      Object.fromEntries([
        ...(d?.removed ?? []).map((t) => [t.task_id, 'removed' as const]),
        ...(d?.changed ?? []).map((t) => [t.task_id, 'changed' as const]),
      ]),
    [d],
  );
  const marksB = useMemo<Record<string, DiffMark>>(
    () =>
      Object.fromEntries([
        ...(d?.added ?? []).map((t) => [t.task_id, 'added' as const]),
        ...(d?.changed ?? []).map((t) => [t.task_id, 'changed' as const]),
      ]),
    [d],
  );
  const opt = (x: ProcessVersion) => (
    <option key={x.id} value={x.id}>
      {x.kind} v{x.version} · {x.status}
    </option>
  );

  return (
    <Modal
      wide
      title={
        <span className="modal-title-icon">
          <GitCompareArrows size={18} /> Compare model versions
        </span>
      }
      onClose={onClose}
    >
      <div className="compare-pick">
        <label className="field">
          <span>Base</span>
          <select value={base} onChange={(e) => setBase(Number(e.target.value))}>
            {versions.map(opt)}
          </select>
        </label>
        <ArrowRight size={18} className="muted" />
        <label className="field">
          <span>Compared with</span>
          <select value={target} onChange={(e) => setTarget(Number(e.target.value))}>
            {versions.map(opt)}
          </select>
        </label>
        {d && (
          <div className="diff-chips">
            <span className="diff-chip diff-chip--added">
              <Plus size={12} /> {d.added.length} added
            </span>
            <span className="diff-chip diff-chip--changed">~ {d.changed.length} changed</span>
            <span className="diff-chip diff-chip--removed">
              <Minus size={12} /> {d.removed.length} removed
            </span>
            <span className="diff-chip">{d.unchanged} unchanged</span>
          </div>
        )}
      </div>
      {base === target && <div className="alert alert--info">Choose two different versions.</div>}
      <ErrorBox error={diff.error} />
      <div className="compare-grid">
        <div>
          <SideFacts side={d?.base} fallback="Base" />
          {a.data?.bpmn_xml ? (
            <BpmnPanel key={`a${base}`} xml={a.data.bpmn_xml} compact marks={marksA} height={340} />
          ) : (
            <Loading shape="model" height={340} />
          )}
        </div>
        <div>
          <SideFacts side={d?.target} fallback="Target" />
          {b.data?.bpmn_xml ? (
            <BpmnPanel key={`b${target}`} xml={b.data.bpmn_xml} compact marks={marksB} height={340} />
          ) : (
            <Loading shape="model" height={340} />
          )}
        </div>
      </div>
      {d && (
        <div className="diff-lists">
          <DiffList title="Added activities" tone="added" rows={d.added.map((t) => [t.task_id, t.name, t.lane])} />
          <DiffList
            title="Changed activities"
            tone="changed"
            rows={d.changed.map((c) => [
              c.task_id,
              c.name,
              c.fields.map((f) => `${f}: ${c.before[f] || '—'} → ${c.after[f] || '—'}`).join(' · '),
            ])}
          />
          <DiffList
            title="Removed activities"
            tone="removed"
            rows={d.removed.map((t) => [t.task_id, t.name, t.lane])}
          />
          {(d.lanes_added.length > 0 || d.lanes_removed.length > 0) && (
            <div className="small">
              {d.lanes_added.length > 0 && <div>Lanes added: {d.lanes_added.join(', ')}</div>}
              {d.lanes_removed.length > 0 && <div>Lanes removed: {d.lanes_removed.join(', ')}</div>}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

/** What a version is made of, above its drawing. */
function SideFacts({ side, fallback }: { side?: VersionDiff['base']; fallback: string }) {
  const some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  return (
    <div className="compare-grid__label">
      {side?.label ?? fallback}
      {side && (
        <small>
          {some(side.tasks, 'activity', 'activities')} · {some(side.lanes, 'swimlane')} ·{' '}
          {some(side.gateways, 'gateway')} · {some(side.l5_tasks, 'L5 task')}
        </small>
      )}
      {side?.note && <p>{side.note}</p>}
    </div>
  );
}

function DiffList({ title, tone, rows }: { title: string; tone: DiffMark; rows: string[][] }) {
  if (!rows.length) return null;
  return (
    <div className={`diff-list diff-list--${tone}`}>
      <h4>
        {title} <span className="muted">({rows.length})</span>
      </h4>
      {rows.map((r) => (
        <div key={r[0]} className="diff-list__row">
          <code>{r[0]}</code>
          <span>{r[1]}</span>
          <span className="muted small">{r[2]}</span>
        </div>
      ))}
    </div>
  );
}

/** One page of a Visio drawing, read as BPMN by the server. */
interface ModelPage {
  name: string;
  bpmn_xml?: string;
  tasks?: number;
  lanes?: number;
  flows?: number;
  notes?: string[];
  error?: string;
}

function nextVersion(list: ProcessVersion[], kind: string) {
  const majors = list.filter((x) => x.kind === kind).map((x) => Number(x.version.split('.')[0]) || 0);
  return `${majors.length ? Math.max(...majors) + 1 : 1}.0`;
}

function ImportBpmnModal({
  node,
  versions,
  onClose,
  onDone,
}: {
  node: ProcessNode;
  versions: ProcessVersion[];
  onClose: () => void;
  onDone: (id: number, message?: string) => void;
}) {
  type V = { kind: string; version: string; note: string; xml: string; file: string };
  const [visio, setVisio] = useState<ModelPage[]>([]);
  const [page, setPage] = useState(0);
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState<unknown>(null);
  const f = useForm<V>(
    { kind: 'To-Be', version: nextVersion(versions, 'To-Be'), note: '', xml: '', file: '' },
    {
      version: [required(), pattern(/^\d{1,3}\.\d{1,3}$/, 'Use major.minor, e.g. 2.0.')],
      note: [maxLen(500)],
      xml: [required('Choose a BPMN or Visio file.')],
    },
  );
  const v = f.values;
  const openDraft = versions.find((x) => x.kind === v.kind && x.status === 'Draft');
  const busy = versions.find((x) => x.kind === v.kind && x.status === 'In review');
  const run = useAction(
    async () => {
      let id: number;
      if (openDraft) {
        await api.put(`/processes/versions/${openDraft.id}/model/`, { bpmn_xml: v.xml });
        id = openDraft.id;
      } else {
        const created = await api.post<ProcessVersion>('/processes/versions/', {
          process: node.id,
          kind: v.kind,
          version: v.version,
          note: v.note || `Imported from ${v.file}`,
          bpmn_xml: v.xml,
        });
        id = created.id;
      }
      if (v.kind !== 'To-Be')
        return { id, message: `As-Is model imported from ${v.file}. The activity lists follow the To-Be model.` };
      // what the import put into the lists
      const [activities, lanes] = await Promise.all([
        api.get<Activity[]>('/processes/activities/', { process__code: node.code, in_current_model: true }),
        api.get<Lane[]>('/processes/lanes/', { process__code: node.code }),
      ]);
      const roles = lanes.filter((l) => l.in_model).length;
      const tasks = activities.reduce((n, a) => n + a.task_count, 0);
      const described = activities.filter((a) => a.description).length;
      return {
        id,
        message: `Imported ${v.file}: ${activities.length} activities, ${roles} roles (swimlanes), ${tasks} tasks and ${described} activity descriptions are now on Activities (L4) & Tasks (L5).`,
      };
    },
    [['versions'], ['version'], ['activities'], ['lanes'], ['tasks'], ['node'], ['tree']],
    {
      done: (r) => ({ title: 'Model imported', text: r.message }),
      failed: 'The model was not imported',
    },
  );
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    f.set('xml', '');
    f.set('file', file.name);
    setVisio([]);
    setFileError(null);
    // the server reads the file of any tool: encoding, missing diagram, several pools, Visio pages …
    setReading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('title', node.name);
      const { pages } = (await api.upload<{ pages: ModelPage[] }>('/processes/versions/read-file/', form)).data;
      const first = pages.findIndex((p) => p.bpmn_xml);
      setVisio(pages);
      setPage(first);
      f.set('xml', pages[first]?.bpmn_xml ?? '');
    } catch (e) {
      setFileError(e);
      notify.error(`${file.name} cannot be imported`, e);
    } finally {
      setReading(false);
    }
  };
  const drawn = visio[page];
  const submit = async () => {
    if (!f.check()) return;
    if (openDraft) {
      const yes = await confirmAction({
        tone: 'danger',
        title: `Replace the model of draft v${openDraft.version}?`,
        text: `The drawing in the draft is replaced by ${v.file}. Approved versions stay as they are.`,
        confirm: 'Replace the model',
      });
      if (!yes) return;
    }
    run.mutate(undefined, {
      onSuccess: (r) => {
        onDone(r.id);
        onClose();
      },
      onError: f.applyServer,
    });
  };
  return (
    <Modal
      title={
        <span className="modal-title-icon">
          <FileUp size={18} /> Import a BPMN or Visio model · {node.code}
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn"
            disabled={run.isPending || reading || !!busy}
            aria-busy={run.isPending}
            onClick={() => void submit()}
          >
            <Upload size={14} />{' '}
            {openDraft ? `Replace draft v${openDraft.version}` : `Create ${v.kind} v${v.version} draft`}
          </button>
        </>
      }
    >
      {run.isPending && (
        <JobProgress
          title={`Importing ${v.file}`}
          note="The activities, roles and tasks of the process follow the model."
        />
      )}
      <FormErrorSummary count={f.errorCount} error={run.error} />
      <div className="form-grid">
        <Field label="Model kind" required>
          <select
            value={v.kind}
            onChange={(e) => {
              f.set('kind', e.target.value);
              f.set('version', nextVersion(versions, e.target.value));
            }}
          >
            <option>To-Be</option>
            <option>As-Is</option>
          </select>
        </Field>
        <Field
          label="Version"
          required
          error={f.errors.version}
          hint={openDraft ? `The open draft v${openDraft.version} will be replaced.` : undefined}
        >
          <input {...f.bind('version')} disabled={!!openDraft} />
        </Field>
        <Field
          label="BPMN 2.0 file (.bpmn, .xml) or Visio drawing (.vsdx, .vsdm)"
          required
          error={f.errors.xml}
          span={3}
        >
          <input
            type="file"
            accept=".bpmn,.xml,.vsdx,.vsdm,.vsd,application/xml,text/xml"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </Field>
        {reading && (
          <div style={{ gridColumn: '1 / -1' }}>
            <JobProgress title="Reading the file" note="The file is opened, checked and turned into BPMN 2.0." />
          </div>
        )}
        {fileError ? (
          <div style={{ gridColumn: '1 / -1' }}>
            <ErrorBox error={fileError} />
          </div>
        ) : null}
        {visio.length > 1 && (
          <Field label="Page of the drawing" required span={3} hint="Each page is a process of its own.">
            <select
              value={page}
              onChange={(e) => {
                setPage(Number(e.target.value));
                f.set('xml', visio[Number(e.target.value)].bpmn_xml ?? '');
              }}
            >
              {visio.map((p, i) => (
                <option key={i} value={i} disabled={!p.bpmn_xml}>
                  {p.name} {p.bpmn_xml ? `· ${p.tasks} activities` : '· no process steps'}
                </option>
              ))}
            </select>
          </Field>
        )}
        {drawn?.bpmn_xml && (
          <div className="alert alert--ok small" style={{ gridColumn: '1 / -1' }}>
            {v.file}: {drawn.tasks} activities, {drawn.lanes} swimlanes, {drawn.flows} flows — ready to import.
          </div>
        )}
        {drawn?.bpmn_xml && (
          <div style={{ gridColumn: '1 / -1' }}>
            {!!drawn.notes?.length && (
              <div className="alert alert--warn small">
                <strong>To check after the import</strong>
                <ul className="visio-notes">
                  {drawn.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </div>
            )}
            <BpmnPanel key={page} xml={drawn.bpmn_xml} fileName={`${node.code}_import`} height={320} compact />
          </div>
        )}
        <Field label="Note" error={f.errors.note} span={3} hint="What changed and why.">
          <textarea {...f.bind('note')} maxLength={500} />
        </Field>
      </div>
      {busy && (
        <div className="alert alert--warn small">
          {v.kind} v{busy.version} is waiting for approval — decide or withdraw it before importing another {v.kind}{' '}
          model.
        </div>
      )}
      <div className="import-reflects small">
        <strong>What a To-Be import fills in</strong>
        <ul>
          <li>Each task of the file → an L4 activity, numbered in flow order, with its type.</li>
          <li>
            A Visio drawing (flowchart, swimlanes or BPMN shapes) is turned into BPMN first: process → activity,
            decision → gateway, start / end → events, swimlane → role, document → data object.
          </li>
          <li>
            Each lane → a role (swimlane); lanes named like a sub job family are mapped to it, suppliers / clients
            marked external.
          </li>
          <li>
            Documentation or a text annotation → description; data objects flowing in / out → input / output; a named
            gateway after an activity → decision question and exits.
          </li>
          <li>
            Files exported from the Process Hub “with activity & task details” also bring every detail and the L5 tasks.
          </li>
        </ul>
        <span className="muted">
          Details already entered in the Process Hub are kept. An As-Is model is kept for comparison; the lists follow
          the To-Be.
        </span>
      </div>
    </Modal>
  );
}
