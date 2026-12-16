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
  Upload,
  Wand2,
} from 'lucide-react';

import { api } from '@/api/client';
import { useAction, useActivities, useApi, useVersion, useVersions } from '@/api/hooks';
import type { ProcessNode, ProcessVersion, VersionDiff } from '@/api/types';
import { Field, FormErrorSummary, maxLen, pattern, required, useForm } from '@/components/form';
import { Badge, Empty, ErrorBox, fmtDate, Modal, Spinner, useFullscreen } from '@/components/ui';

import { BpmnPanel, type DiffMark, type SelectedElement } from './BpmnPanel';
import { ModelBuilderCard, ModelWizard } from './ModelBuilder';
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
  const [ok, setOk] = useState<string | null>(null);
  const [compare, setCompare] = useState(false);
  const [importing, setImporting] = useState(false);
  const inv = [['versions'], ['version'], ['approvals'], ['node'], ['tree']];
  const save = useAction(
    (v: { xml: string; base: string }) =>
      api.put(`/processes/versions/${id}/model/`, { bpmn_xml: v.xml, base_xml: v.base }),
    [['version'], ['versions'], ['activities'], ['lanes'], ['tasks'], ['node'], ['index']],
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
  );
  const [submitting, setSubmitting] = useState<ProcessVersion | null>(null);
  const [wizard, setWizard] = useState(false);
  const [notation, setNotation] = useState(false);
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

  if (versions.isLoading) return <Spinner />;
  if (!list.length)
    return (
      <Empty>
        No BPMN model yet.{' '}
        {canEdit && (
          <>
            <ModelBuilderCard node={node} />
            <button className="btn btn--sm" onClick={() => setImporting(true)}>
              <Upload size={14} /> Import a BPMN file
            </button>
            {importing && (
              <ImportBpmnModal
                node={node}
                versions={list}
                onClose={() => setImporting(false)}
                onDone={(id) => setChosen(id)}
              />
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
                title="Describe roles, activities and decisions — X-Core draws the model"
              >
                <Wand2 size={15} /> Model builder
              </button>
            )}
            {canEdit && (
              <button
                className="btn btn--ghost"
                onClick={() => setImporting(true)}
                title="Import a .bpmn file from Signavio, Camunda, Bizagi, Visio …"
              >
                <Upload size={15} /> Import BPMN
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
                onClick={() =>
                  draft.mutate(v, {
                    onSuccess: (d) => {
                      setChosen(d.id);
                      setOk(
                        `New ${d.kind} v${d.version} draft created from v${v.version} — edit it below, then submit for approval.`,
                      );
                    },
                  })
                }
              >
                <GitBranchPlus size={15} /> New version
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
        <ErrorBox error={save.error ?? draft.error} />
        {submitting && (
          <SubmitDialog
            version={submitting}
            onClose={() => setSubmitting(null)}
            onDone={() => {
              setSubmitting(null);
              setOk('Submitted to Process Governance for approval.');
            }}
          />
        )}
        {ok && <div className="alert alert--ok">{ok}</div>}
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
              onSave={(xml, base) =>
                save.mutate({ xml, base }, { onSuccess: () => setOk('Model saved to the draft.') })
              }
              onSelect={setSelected}
              badges={badges}
              metadataUrl={api.url(`/processes/versions/${detail.id}/export/`, { metadata: 1 })}
              modelerRef={modelerRef}
              fullscreen={stageFs}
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
          <Spinner label="Loading model…" />
        )}
      </div>
      {importing && (
        <ImportBpmnModal
          node={node}
          versions={list}
          onClose={() => setImporting(false)}
          onDone={(newId, msg) => {
            setChosen(newId);
            if (msg) setOk(msg);
          }}
        />
      )}
      {notation && <NotationModal onClose={() => setNotation(false)} />}
      {wizard && (
        <ModelWizard
          node={node}
          onClose={() => setWizard(false)}
          onDone={(r) => {
            setWizard(false);
            setChosen(r.version);
            setOk(
              `Model generated in ${r.version_label}: ${r.roles} swimlanes, ${r.activities} activities, ${r.events ?? 2} events, ${r.gateways} gateways${r.partners ? `, ${r.partners} partner pool(s)` : ''}, ${r.tasks} tasks — also filled on Activities (L4) & Tasks (L5).`,
            );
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
          <div className="compare-grid__label">{d?.base.label ?? 'Base'}</div>
          {a.data?.bpmn_xml ? (
            <BpmnPanel key={`a${base}`} xml={a.data.bpmn_xml} compact marks={marksA} height={340} />
          ) : (
            <Spinner />
          )}
        </div>
        <div>
          <div className="compare-grid__label">{d?.target.label ?? 'Target'}</div>
          {b.data?.bpmn_xml ? (
            <BpmnPanel key={`b${target}`} xml={b.data.bpmn_xml} compact marks={marksB} height={340} />
          ) : (
            <Spinner />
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

const MAX_BPMN = 2 * 1024 * 1024;
const BPMN_NS = 'http://www.omg.org/spec/BPMN/20100524/MODEL';

/** Read a .bpmn / .xml file in the browser and check it is BPMN 2.0 before uploading. */
function inspectBpmn(xml: string): { tasks: number; lanes: number; error?: string } {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length)
    return { tasks: 0, lanes: 0, error: 'The file is not well-formed XML.' };
  const root = doc.documentElement;
  if (root.localName !== 'definitions' || root.namespaceURI !== BPMN_NS)
    return { tasks: 0, lanes: 0, error: 'Not a BPMN 2.0 file (root must be bpmn:definitions).' };
  const kinds = [
    'task',
    'userTask',
    'serviceTask',
    'manualTask',
    'scriptTask',
    'businessRuleTask',
    'sendTask',
    'receiveTask',
    'callActivity',
  ];
  const tasks = kinds.reduce((n, k) => n + doc.getElementsByTagNameNS(BPMN_NS, k).length, 0);
  const lanes = doc.getElementsByTagNameNS(BPMN_NS, 'lane').length;
  if (!tasks) return { tasks, lanes, error: 'The model has no activities (tasks).' };
  if (!doc.getElementsByTagNameNS('http://www.omg.org/spec/BPMN/20100524/DI', 'BPMNDiagram').length)
    return {
      tasks,
      lanes,
      error: 'The file has no diagram layout (BPMNDiagram) — export it with diagram information.',
    };
  return { tasks, lanes };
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
  const f = useForm<V>(
    { kind: 'To-Be', version: nextVersion(versions, 'To-Be'), note: '', xml: '', file: '' },
    {
      version: [required(), pattern(/^\d{1,3}\.\d{1,3}$/, 'Use major.minor, e.g. 2.0.')],
      note: [maxLen(500)],
      xml: [required('Choose a .bpmn or .xml file.'), (v) => (v ? (inspectBpmn(String(v)).error ?? null) : null)],
    },
  );
  const v = f.values;
  const openDraft = versions.find((x) => x.kind === v.kind && x.status === 'Draft');
  const busy = versions.find((x) => x.kind === v.kind && x.status === 'In review');
  const info = v.xml ? inspectBpmn(v.xml) : null;
  const run = useAction(async () => {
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
    const spec = await api.get<{ roles: unknown[]; activities: { tasks: unknown[]; description: string }[] }>(
      `/processes/nodes/${node.code}/model-spec/`,
    );
    const tasks = spec.activities.reduce((n, a) => n + a.tasks.length, 0);
    const described = spec.activities.filter((a) => a.description).length;
    return {
      id,
      message: `Imported ${v.file}: ${spec.activities.length} activities, ${spec.roles.length} roles (swimlanes), ${tasks} tasks and ${described} activity descriptions are now on Activities (L4) & Tasks (L5).`,
    };
  }, [['versions'], ['version'], ['activities'], ['lanes'], ['tasks'], ['node'], ['tree']]);
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_BPMN) {
      f.set('xml', '');
      f.set('file', '');
      window.alert('The file is larger than 2 MB.');
      return;
    }
    f.set('file', file.name);
    f.set('xml', await file.text());
  };
  const submit = () =>
    f.check() &&
    run.mutate(undefined, {
      onSuccess: (r) => {
        onDone(r.id, r.message);
        onClose();
      },
      onError: f.applyServer,
    });
  return (
    <Modal
      title={
        <span className="modal-title-icon">
          <FileUp size={18} /> Import a BPMN 2.0 model · {node.code}
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={run.isPending || !!busy} onClick={submit}>
            <Upload size={14} />{' '}
            {openDraft ? `Replace draft v${openDraft.version}` : `Create ${v.kind} v${v.version} draft`}
          </button>
        </>
      }
    >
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
        <Field label="BPMN file (.bpmn / .xml, ≤ 2 MB)" required error={f.errors.xml} span={3}>
          <input
            type="file"
            accept=".bpmn,.xml,application/xml,text/xml"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </Field>
        {info && !info.error && (
          <div className="alert alert--ok small" style={{ gridColumn: '1 / -1' }}>
            {v.file}: {info.tasks} activities, {info.lanes} lanes — ready to import.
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
            Each lane → a role (swimlane); lanes named like a sub job family are mapped to it, suppliers / clients
            marked external.
          </li>
          <li>
            Documentation or a text annotation → description; data objects flowing in / out → input / output; a named
            gateway after an activity → decision question and exits.
          </li>
          <li>Files exported from X-Core “with activity & task details” also bring every detail and the L5 tasks.</li>
        </ul>
        <span className="muted">
          Details already entered in X-Core are kept. An As-Is model is kept for comparison; the lists follow the To-Be.
        </span>
      </div>
    </Modal>
  );
}
