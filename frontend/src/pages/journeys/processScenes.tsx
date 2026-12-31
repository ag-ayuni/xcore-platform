/** The pictures of journey 1: a new process, from the empty form to the approved version. */
import type { ReactNode } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileText,
  GitCompareArrows,
  Globe2,
  ListPlus,
  Pencil,
  Plus,
  ShieldCheck,
  Sparkles,
  ArrowRight,
} from 'lucide-react';

import { DataTable } from '@/components/DataTable';
import { Gauge } from '@/components/charts';
import { Badge, fmtDate } from '@/components/ui';
import { useTable, type Column } from '@/lib/useTable';
import { PriorityRing } from '@/pages/library/finalL3';
import { computePriority, CRITERIA_FALLBACK } from '@/pages/library/finalL3Data';

import { at, part } from './clock';
import { ACTIVITIES, P, QUALITY, ROLES } from './example/example';
import {
  Applies,
  Bounds,
  Identity as IdentityForm,
  Owners,
  Performance,
  ProcessForm,
  Scores,
  Systems,
} from './formScenes';
import { Decide, Life, SubmitBox, today } from './governScenes';
import {
  Dialog,
  Fill,
  glide,
  Hero,
  Library,
  ProcessHero,
  ProcessTabs,
  Screen,
  Toast,
  Tree,
  WHO,
  type Scene,
  type TreeRow,
} from './kit';
import { BuildActivities, BuildTasks, Model, Review } from './modelScenes';

const AT = '/library';
/** Two real neighbours of the example in Accounting Management. */
const NEIGHBOURS: TreeRow[] = [
  { level: 3, name: 'Approving new petty requests and create the advance invoices', code: 'ACM-FIN-13-044' },
  { level: 3, name: 'Calculate the sales commission and create the accounting entries', code: 'ACM-FIN-13-045' },
];
export const NEW_ROW: TreeRow = { level: 3, name: P.name, code: P.code, on: true, isNew: true };

export function OwnTree({ on, extra, open = true }: { on: 'fin' | 'acm' | 'none'; extra?: TreeRow; open?: boolean }) {
  return (
    <Tree
      counts={[1, 1, extra ? 70 : 69]}
      access="Modeler · FIN / ACM"
      rows={[
        { level: 1, name: 'Finance', code: '13 FIN', count: 1, open: true, on: on === 'fin' },
        {
          level: 2,
          name: 'Accounting Management',
          code: 'ACM',
          count: extra ? 70 : 69,
          open,
          on: on === 'acm',
          c: 'acm',
        },
        ...(open ? NEIGHBOURS : []),
        ...(open && extra ? [extra] : []),
      ]}
    />
  );
}

/** Accounting Management with its processes. */
export function SubFunction({ addable = true }: { addable?: boolean }) {
  return (
    <>
      <Hero level={2} code="ACM" name="Accounting Management" crumbs={['FIN · Finance']} stats={[[69, 'processes']]}>
        {addable && (
          <>
            <span className="btn btn--hero-add" data-c="add">
              <Plus size={16} /> Add process
            </span>
            <span className="btn btn--hero-copy">
              <Sparkles size={15} /> Generate models
            </span>
          </>
        )}
        <span className="btn btn--hero-copy">
          <ClipboardCheck size={15} /> Check data quality
        </span>
      </Hero>
      <section className="card">
        <div className="card__head">
          <h3>Processes in ACM</h3>
        </div>
        <div className="child-grid">
          {NEIGHBOURS.map((n) => (
            <span key={n.code} className="child-card child-card--l3">
              <span className="child-card__code">{n.code}</span>
              <strong>{n.name}</strong>
              <span className="small muted">Not detailed yet</span>
            </span>
          ))}
        </div>
      </section>
    </>
  );
}

export const Place: Scene = ({ t }) => {
  const open = t >= 1.9;
  return (
    <Screen at={AT} who="modeler">
      <Library tree={<OwnTree on={open ? 'acm' : 'fin'} open={open} />}>
        {open ? (
          <SubFunction />
        ) : (
          <Hero level={1} code="FIN" name="Finance" crumbs={[]} stats={[[1, 'sub-function you can see']]} />
        )}
        <div className={`jy-ladder ${at(t, 3.2)}`}>
          {['Function', 'Sub-function', 'Process', 'Activity', 'Task'].map((x, i) => (
            <span key={x} className={`is-l${i + 1} ${at(t, 3.2 + i * 0.3)} ${i === 2 && t > 5 ? 'is-now' : ''}`}>
              <b>L{i + 1}</b> {x}
            </span>
          ))}
        </div>
      </Library>
    </Screen>
  );
};

/** The repository behind a dialog. */
export const Behind = ({ over }: { over: ReactNode }) => (
  <Screen at={AT} who="modeler" over={over}>
    <Library tree={<OwnTree on="acm" />}>
      <SubFunction />
    </Library>
  </Screen>
);

export const Identity: Scene = ({ t }) => <Behind over={<IdentityForm t={t} from={0} />} />;
export const Boundaries: Scene = ({ t }) => (
  <Behind over={t < 5.6 ? <Bounds t={t} from={0.2} /> : <Owners t={t} from={5.6} />} />
);
export const Profile: Scene = ({ t }) => (
  <Behind
    over={
      t < 4.8 ? <Performance t={t} from={0.1} /> : t < 9.2 ? <Applies t={t} from={5} /> : <Systems t={t} from={9.4} />
    }
  />
);
export const Priority: Scene = ({ t }) => <Behind over={<Scores t={t} from={0.4} every={0.75} />} />;

const PROFILE_BLOCKS = [
  'Identity',
  'Boundaries',
  'Ownership',
  'Performance',
  'Applicability',
  'Systems',
  'Prioritization',
  'Governance',
];
export function ProfileCard({ t, from }: { t: number; from: number }) {
  const facts: [string, string][] = [
    ['Trigger → Outcome', `${P.trigger} → ${P.outcome}`],
    ['Process SME', P.sme],
    ['KPI', P.kpi],
    ['Frequency · Volume', `${P.frequency} · ${P.volume}`],
    ['Entity · Location', `${P.entity} · ${P.location}`],
    ['System · Automation', `${P.systems} · ${P.automation}`],
  ];
  return (
    <section className="card">
      <div className="card__head">
        <h3>
          Process profile <span className="small muted">42 of 42 filled · 100%</span>
        </h3>
        <span className="btn btn--sm">
          <Pencil size={13} /> Edit profile
        </span>
      </div>
      <div className="jy-blocks">
        {PROFILE_BLOCKS.map((b, i) => (
          <span key={b} className={at(t, from + i * 0.15)}>
            <CheckCircle2 size={14} /> {b}
          </span>
        ))}
      </div>
      <div className="jy-profile">
        <dl>
          {facts.map(([k, v], i) => (
            <div key={k} className={at(t, from + 0.6 + i * 0.25)}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <div className={at(t, from + 1.6)}>
          <PriorityRing priority={computePriority(P.scores, CRITERIA_FALLBACK)} size={92} />
          <strong>Prioritization</strong>
        </div>
      </div>
    </section>
  );
}

export const CREATED = {
  title: 'Process created',
  text: `${P.code} · ${P.name} is in the process index now. Prioritization score 76.8%.`,
};
export const Created: Scene = ({ t }) =>
  t < 1.7 ? (
    <Behind
      over={
        <ProcessForm on="H" left={[]}>
          <fieldset className="form-section">
            <legend>Governance</legend>
            <div className="form-grid">
              <Fill label="Status" value="Active" t={9} from={0} select />
              <Fill label="State, version" value="Follow the model versions" t={9} from={0} select span={2} />
            </div>
          </fieldset>
        </ProcessForm>
      }
    />
  ) : (
    <Screen
      at={AT}
      who="modeler"
      up={glide(t, 4.4, 130)}
      over={<Toast t={t} from={1.9} title={CREATED.title} text={CREATED.text} />}
    >
      <Library tree={<OwnTree on="none" extra={NEW_ROW} />}>
        <ProcessHero stats={[0, 0, 0]}>
          <Buttons start />
        </ProcessHero>
        <ProcessTabs on="main" detailed={false} />
        <ProfileCard t={t} from={2.4} />
      </Library>
    </Screen>
  );

function Buttons({ start }: { start?: boolean }) {
  return (
    <>
      {start && (
        <span className="btn btn--hero-add" data-c="start">
          <ListPlus size={16} /> Start detailing (L4 &amp; L5)
        </span>
      )}
      <span className="btn btn--hero-copy">
        <ClipboardCheck size={15} /> Check data quality
      </span>
      <span className="btn btn--hero-copy">
        <FileText size={15} /> Generate SOP
      </span>
      <span className="btn btn--hero-copy">
        <Copy size={15} /> Copy process
      </span>
    </>
  );
}

export const Detailing: Scene = ({ t }) => {
  const done = t > 7.4;
  return (
    <Screen
      at={AT}
      who="modeler"
      over={
        <>
          {t > 1.8 && !done && (
            <Dialog
              icon={ListPlus}
              title={`Start detailing · ${P.code}`}
              foot={
                <>
                  <span className="btn btn--ghost">Cancel</span>
                  <span className="btn btn--primary" data-c="go">
                    <Sparkles size={14} /> Start detailing
                  </span>
                </>
              }
            >
              <p className="small">
                <strong>{P.name}</strong> gets its L4 activities and L5 tasks. The Process Hub creates the{' '}
                <strong>To-Be v1.0</strong> draft with an initial BPMN model.
              </p>
              <div className="detail-preview">
                <span className="detail-preview__event">{P.trigger}</span>
                <ArrowRight size={14} />
                <span className="detail-preview__task">
                  <small>{t > 3.2 ? ROLES[0] : 'Role'}</small>
                  {t > 4.8 ? ACTIVITIES[0].name : 'First activity'}
                </span>
                <ArrowRight size={14} />
                <span className="detail-preview__event detail-preview__event--end">{P.outcome}</span>
              </div>
              <div className="form-grid">
                <Fill
                  label="First role (swimlane)"
                  value={ROLES[0]}
                  t={t}
                  from={2.5}
                  required
                  hint="Who performs the first activity"
                />
                <Fill
                  label="First activity (L4)"
                  value={ACTIVITIES[0].name}
                  t={t}
                  from={3.7}
                  required
                  hint="Verb + object"
                />
              </div>
            </Dialog>
          )}
          <Toast t={t} from={7.6} title="Detailing started" text={`${P.code} has its first draft, To-Be v1.0.`} />
        </>
      }
    >
      <Library tree={<OwnTree on="none" extra={{ ...NEW_ROW, isNew: false }} />}>
        <ProcessHero stats={done ? [1, 1, 0] : [0, 0, 0]} open={done ? { text: 'To-Be v1.0 draft' } : undefined}>
          <Buttons start={!done} />
        </ProcessHero>
        <ProcessTabs on={done ? 'activities' : 'main'} detailed={done} />
        {done ? (
          <section className="card">
            <div className="card__head">
              <h3>To-Be v1.0</h3>
              <span className="small muted">the first draft of the model: one role, one activity</span>
            </div>
            <div className="detail-preview">
              <span className="detail-preview__event">{P.trigger}</span>
              <ArrowRight size={14} />
              <span className="detail-preview__task">
                <small>{ROLES[0]}</small>
                {ACTIVITIES[0].name}
              </span>
              <ArrowRight size={14} />
              <span className="detail-preview__event detail-preview__event--end">{P.outcome}</span>
            </div>
          </section>
        ) : (
          <ProfileCard t={99} from={0} />
        )}
      </Library>
    </Screen>
  );
};

/** The process with its first draft, behind the builder. */
export const Drafted = ({ over }: { over: ReactNode }) => (
  <Screen at={AT} who="modeler" over={over}>
    <Library tree={<OwnTree on="none" extra={{ ...NEW_ROW, isNew: false }} />}>
      <ProcessHero stats={[1, 1, 0]} open={{ text: 'To-Be v1.0 draft' }} />
      <ProcessTabs on="activities" />
    </Library>
  </Screen>
);
export const Activities: Scene = ({ t }) => <Drafted over={<BuildActivities t={t} from={0.8} every={1.7} />} />;
export const Tasks: Scene = ({ t }) => <Drafted over={<BuildTasks t={t} from={0.4} every={1.9} />} />;

export const GENERATED = {
  title: 'Model generated in To-Be v1.0',
  text: '2 swimlanes, 5 activities, 1 gateway and 10 tasks are filled in. Check the model, then submit it for approval.',
};
export const Generate: Scene = ({ t }) =>
  t < 3 ? (
    <Drafted over={<Review />} />
  ) : (
    <Screen at={AT} who="modeler" over={<Toast t={t} from={10.4} title={GENERATED.title} text={GENERATED.text} />}>
      <Model t={t} view="l4" draw={{ from: 3.6, long: 6.5 }} />
    </Screen>
  );

export const TasksView: Scene = ({ t }) => (
  <Screen at={AT} who="modeler">
    {t < 1.6 ? <Model t={t} view="l4" /> : <Model t={t} view="l5" draw={{ from: 1.9, long: 9 }} />}
  </Screen>
);

export const Quality: Scene = ({ t }) => {
  const x = part(t, 0.6, 2.4);
  return (
    <Screen at={AT} who="modeler" up={70}>
      <Library tree={<OwnTree on="none" extra={{ ...NEW_ROW, isNew: false }} />}>
        <ProcessHero stats={[5, 1, 10]} open={{ text: 'To-Be v1.0 draft' }} />
        <ProcessTabs on="quality" />
        <section className="quality">
          <div className="quality__top">
            <div className="card quality__gauge">
              <Gauge value={Math.round(QUALITY.score * x)} label="Quality score" size={200} />
              <div className="quality__verdict">
                <span className={at(t, 3.2)}>
                  <Badge tone="ok">Ready to submit</Badge>
                </span>
                <span className="muted small">
                  {Math.round(QUALITY.passed * x)} of {QUALITY.total} checks passed
                </span>
              </div>
            </div>
            <div className="card quality__groups">
              <h3>By level</h3>
              {QUALITY.levels.map(([name, ok, all], i) => {
                const y = part(t, 1 + i * 0.5, 1.2);
                return (
                  <div key={name} className="qgroup">
                    <span className="qgroup__name">{name}</span>
                    <div className="qgroup__track">
                      <span
                        style={{
                          width: `${(100 * ok * y) / all}%`,
                          background: ok === all ? 'var(--ok)' : 'var(--warn)',
                        }}
                      />
                    </div>
                    <span className="qgroup__val">
                      {Math.round(ok * y)}/{all}
                    </span>
                  </div>
                );
              })}
              <p className={`small muted ${at(t, 3.8)}`}>
                All required checks pass. The two open ones are advice and do not stop the approval.
              </p>
            </div>
          </div>
        </section>
      </Library>
    </Screen>
  );
};

export const SUBMITTED = {
  title: 'Submitted for approval',
  text: 'To-Be v1.0 is with the approvers now. It is read only until they decide.',
};
export const Submit: Scene = ({ t }) => (
  <Screen
    at={AT}
    who="modeler"
    over={
      <>
        {t > 1.7 && t < 9 && <SubmitBox u={t - 1.7} />}
        <Toast t={t} from={9.1} title={SUBMITTED.title} text={SUBMITTED.text} />
      </>
    }
  >
    <Model t={t} view="l4" state={t >= 9 ? 'In review' : 'Draft'} />
  </Screen>
);

/** The second approver comes after this second. */
export const SECOND = 10.5;
export const Approve: Scene = ({ t }) =>
  t < SECOND ? (
    <Decide u={t} who="sub" approve note="Checked against the way we work." />
  ) : (
    <Decide u={t - SECOND} who="fn" approve note="Agreed for Finance." />
  );

interface Version {
  model: string;
  by: string;
}
const VERSIONS: Column<Version>[] = [
  { id: 'model', label: 'Model', sort: (v) => v.model },
  { id: 'status', label: 'Status', sort: () => 'Approved' },
  { id: 'based', label: 'Based on', sort: () => '' },
  { id: 'note', label: 'Note', sort: () => '' },
  { id: 'approved', label: 'Approved', sort: (v) => v.by },
];
export function VersionsTable() {
  const table = useTable('journey-versions', [{ model: 'To-Be v1.0', by: WHO.fn.name }], VERSIONS);
  return (
    <div className="table-wrap">
      <DataTable table={table}>
        <tbody>
          {table.rows.map((v) => (
            <tr key={v.model}>
              <td>
                <strong>{v.model}</strong>
                <div className="small muted">created {fmtDate(today('09:00'))}</div>
              </td>
              <td data-c="badge">
                <Badge>Approved</Badge>
              </td>
              <td className="small">—</td>
              <td className="small">Generated by the model builder</td>
              <td className="small">
                {fmtDate(today('09:00'))} · {v.by}
              </td>
            </tr>
          ))}
        </tbody>
      </DataTable>
    </div>
  );
}

export const Approved: Scene = ({ t }) => (
  <Screen at={AT} who="modeler" up={glide(t, 2.4, 150)}>
    <Library tree={<OwnTree on="none" extra={{ ...NEW_ROW, isNew: false }} />}>
      <ProcessHero toBe="v1.0" stats={[5, 1, 10]}>
        <Buttons />
      </ProcessHero>
      <ProcessTabs on="versions" />
      <VersionsTable />
      <Life now={2} />
      <div className="jy-after">
        {(
          [
            [
              Globe2,
              'Live for everyone',
              'Everyone with access sees it; the Organization Structure counts it as approved.',
            ],
            [ShieldCheck, 'Protected', 'An approved version is read only and stays in the history.'],
            [
              GitCompareArrows,
              'Ready for the next change',
              'A new draft starts the next version; v1.0 stays live until then.',
            ],
          ] as const
        ).map(([Icon, a, b], i) => (
          <div key={a} className={at(t, 2.4 + i * 0.9)}>
            <Icon size={19} />
            <span>
              <strong>{a}</strong>
              {b}
            </span>
          </div>
        ))}
      </div>
    </Library>
  </Screen>
);
