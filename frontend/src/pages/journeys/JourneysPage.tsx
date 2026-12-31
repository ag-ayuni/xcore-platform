/** Guided journeys: animated walks through the application, played step by step. */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Hand,
  Maximize2,
  Minimize2,
  Network,
  Pause,
  Play,
  RotateCcw,
  UsersRound,
  Workflow,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';

import { useOrganization } from '@/api/hooks';
import type { OrganizationData } from '@/api/types';
import { Loading } from '@/components/Loading';
import { Empty, ErrorBox, PageHeader, useFullscreen } from '@/components/ui';

import { calm, useClock, type Step } from './clock';
import { Pointer } from './Pointer';
import { organizationSteps, type OrgScene } from './organizationJourney';
import { PEOPLE_STEPS } from './peopleJourney';
import { PROCESS_STEPS } from './processJourney';

const LiveChart = lazy(() => import('./LiveChart'));

type JourneyId = 'process' | 'people' | 'organization';
const JOURNEYS: { id: JourneyId; title: string; text: string; icon: typeof Workflow }[] = [
  {
    id: 'process',
    title: 'From a new process to an approved version',
    text: 'Create the process, fill its profile, add activities and tasks, generate the model (L4 and L5), submit it and get it approved.',
    icon: Workflow,
  },
  {
    id: 'people',
    title: 'Users, roles and governance',
    text: 'Add the people with their roles, then see each of them work: the modeler describes and submits, the approvers return and approve, everybody reads.',
    icon: UsersRound,
  },
  {
    id: 'organization',
    title: 'The organization structure in every view',
    text: 'Levels, domains, directions and colours, then the filters one by one and together, on the real chart with your own data.',
    icon: Network,
  },
];
/** The journeys that are drawn; the one of the organization is made from the data at hand. */
const DRAWN: Record<string, Step<unknown>[]> = { process: PROCESS_STEPS, people: PEOPLE_STEPS };
/** After one journey the next is offered, and the page to do it oneself. */
const AFTER: Record<JourneyId, { next: JourneyId; label: string; own: string }> = {
  process: { next: 'people', label: 'Users, roles and governance', own: '/library' },
  people: { next: 'organization', label: 'Organization structure', own: '/approvals' },
  organization: { next: 'process', label: 'A new process', own: '/organization' },
};
const minutes = (steps: Step<unknown>[]) => {
  const s = steps.reduce((n, x) => n + x.seconds, 0);
  return `${steps.length} steps · about ${Math.max(1, Math.round(s / 60))} min`;
};

/** **bold** in the texts of the steps. */
export const Rich = ({ text }: { text: string }) => (
  <>{text.split('**').map((x, i) => (i % 2 ? <strong key={i}>{x}</strong> : x))}</>
);

export default function JourneysPage() {
  const [params, setParams] = useSearchParams();
  const id = JOURNEYS.find((j) => j.id === params.get('journey'))?.id ?? 'process';
  const org = useOrganization();
  const orgSteps = useMemo(
    () => (org.data && org.data.processes.length ? organizationSteps(org.data) : null),
    [org.data],
  );
  const steps: Step<unknown>[] | null = DRAWN[id] ?? orgSteps;
  const [chosen, setChosen] = useState(false); // picked here, so it plays at once
  const pick = (next: JourneyId) => {
    setChosen(true);
    setParams({ journey: next }, { replace: true });
  };
  const asked = params.get('step');
  const first = Math.max(0, steps?.findIndex((s) => s.id === asked) ?? 0);
  const remember = useCallback((step: string) => setParams({ journey: id, step }, { replace: true }), [id, setParams]);
  return (
    <>
      <PageHeader
        eyebrow="Help"
        title="Guided Journeys"
        help="journeys"
        subtitle="See how the work is done, step by step. Nothing you watch here changes the library."
      />
      <div className="jy-choice" role="group" aria-label="Journeys">
        {JOURNEYS.map((j) => {
          const Icon = j.icon;
          const list = DRAWN[j.id] ?? orgSteps;
          return (
            <button
              key={j.id}
              type="button"
              className={id === j.id ? 'is-on' : ''}
              aria-pressed={id === j.id}
              onClick={() => pick(j.id)}
            >
              <span className={`jy-choice__icon is-${j.id}`}>
                <Icon size={22} />
              </span>
              <span>
                <strong>{j.title}</strong>
                <span>{j.text}</span>
                <small>{list ? minutes(list) : ' '}</small>
              </span>
            </button>
          );
        })}
      </div>
      {id === 'organization' && org.isLoading && (
        <Loading shape="organization" chip label="Loading the organization…" />
      )}
      {id === 'organization' && <ErrorBox error={org.error} onRetry={org.refetch} retrying={org.isFetching} />}
      {id === 'organization' && org.data && !org.data.processes.length && (
        <Empty>There is nothing in the library that you can see yet, so there is no chart to show.</Empty>
      )}
      {steps && (
        <Player
          key={id}
          id={id}
          steps={steps}
          first={first}
          auto={chosen}
          data={id === 'organization' ? org.data : undefined}
          onStep={remember}
          onOther={() => pick(AFTER[id].next)}
        />
      )}
    </>
  );
}

/** The size the drawn scenes are made in; they grow and shrink as a whole. */
const WIDE = 1200;
const HIGH = 680;
const SPEEDS = [0.75, 1, 1.5];

function Player({
  id,
  steps,
  first,
  auto,
  data,
  onStep,
  onOther,
}: {
  id: JourneyId;
  steps: Step<unknown>[];
  first: number;
  auto: boolean;
  data?: OrganizationData;
  onStep: (id: string) => void;
  onOther: () => void;
}) {
  // take: each start of a step is a new one, also of the same step
  const [at, setAt] = useState({ i: first, take: 1, whole: calm() });
  const [playing, setPlaying] = useState(auto && !calm());
  const [begun, setBegun] = useState(auto || calm());
  const [over, setOver] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [touched, setTouched] = useState(false);
  const { ref: player, on: full, toggle: toggleFull } = useFullscreen<HTMLElement>();
  const show = useCallback(
    () => player.current?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' }),
    [player],
  );
  const step = steps[at.i];
  const live = !!data;
  const last = at.i === steps.length - 1;

  const go = (i: number, play = playing) => {
    setAt((a) => ({ i, take: a.take + 1, whole: !play }));
    setPlaying(play);
    setBegun(true);
    setOver(false);
    setTouched(false);
    onStep(steps[i].id);
  };
  const [t, jump] = useClock(`${id}${at.take}`, step.seconds, playing, speed, at.whole, () => {
    if (!last) return go(at.i + 1, true);
    setPlaying(false);
    setOver(true);
  });
  const toggle = () => {
    if (playing) return setPlaying(false);
    if (!begun) show();
    if (over) return go(0, true);
    // the picture stands at its end, or somebody worked with the chart: the step starts again
    if (!begun || t >= step.seconds || touched) return go(at.i, true);
    setPlaying(true);
  };
  const keys = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, textarea, select, .org-stage')) return;
    if (e.key === 'ArrowRight' && !last) go(at.i + 1);
    else if (e.key === 'ArrowLeft' && at.i) go(at.i - 1);
    else if (e.key === ' ' && !(e.target as HTMLElement).closest('button, a')) toggle();
    else return;
    e.preventDefault();
  };

  // picked from the cards above: bring the player into sight
  useEffect(() => {
    if (auto) show();
  }, [auto, show]);
  // the page in the background: the journey waits
  useEffect(() => {
    const away = () => document.hidden && setPlaying(false);
    document.addEventListener('visibilitychange', away);
    return () => document.removeEventListener('visibilitychange', away);
  }, []);

  const room = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = room.current;
    if (!el || live) return;
    // with its title and its buttons the picture has to stand on one screen
    const fit = () => {
      const high = full ? el.clientHeight : Math.max(0.62 * HIGH, window.innerHeight - 325);
      setScale(Math.min(el.clientWidth / WIDE, high / HIGH));
    };
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    fit();
    window.addEventListener('resize', fit);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [live, full]);

  const Scene = live ? null : (step.scene as (p: { t: number }) => JSX.Element);
  const parts = [...new Set(steps.map((s) => s.part))];
  const share = Math.min(1, t / step.seconds);
  return (
    <section
      ref={player}
      className={`jy-player ${playing ? 'is-playing' : 'is-paused'} ${live ? 'is-live' : ''}`}
      aria-label={JOURNEYS.find((j) => j.id === id)!.title}
      tabIndex={-1}
      onKeyDown={keys}
    >
      <ol className="jy-rail">
        {parts.map((p) => {
          const own = steps.map((s, i) => ({ s, i })).filter((x) => x.s.part === p);
          const now = step.part === p;
          return (
            <li key={p} className={now ? 'is-now' : ''} style={{ flexGrow: own.length }}>
              <span>{p}</span>
              <div>
                {own.map(({ s, i }) => {
                  const done = i < at.i || (i === at.i && over);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      className={i === at.i ? 'is-now' : done ? 'is-done' : ''}
                      aria-current={i === at.i ? 'step' : undefined}
                      aria-label={`Step ${i + 1}: ${s.title}`}
                      title={s.title}
                      onClick={() => go(i)}
                    >
                      <i style={{ width: `${done ? 100 : i === at.i && begun ? share * 100 : 0}%` }} />
                      <b>{done ? <Check size={12} /> : i + 1}</b>
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ol>

      <div className="jy-caption" key={step.id} aria-live="polite">
        <span className="jy-caption__n">
          {at.i + 1}
          <small>/{steps.length}</small>
        </span>
        <div>
          <h3>{step.title}</h3>
          <p>
            <Rich text={step.text} />
          </p>
        </div>
      </div>

      <div className="jy-room" ref={room} style={live || full ? undefined : { height: HIGH * scale }}>
        <div
          ref={stage}
          className={live ? 'jy-live' : 'jy-stage'}
          style={live ? undefined : { width: WIDE, height: HIGH, transform: `scale(${scale}) translateX(-50%)` }}
          role={live ? undefined : 'img'}
          aria-label={live ? undefined : `${step.title}. ${step.text.replaceAll('**', '')}`}
          onPointerDownCapture={() => live && !playing && setTouched(true)}
        >
          {Scene ? (
            // drawn with real buttons and fields: nobody can press or reach them
            <div className="jy-still" ref={(el) => el?.setAttribute('inert', '')}>
              <Scene key={`scene${at.take}`} t={t} />
            </div>
          ) : (
            <Suspense fallback={<Loading shape="organization" />}>
              <LiveChart data={data!} take={at.take} step={step as Step<OrgScene>} t={t} stage={stage} active={begun} />
            </Suspense>
          )}
          {live && playing && <div className="jy-shield" />}
          {begun && !over && (playing || t < step.seconds) && (
            <Pointer key={`pointer${at.take}`} stage={stage} moves={step.moves} t={t} scale={live ? 1 : scale} />
          )}
        </div>
        {!begun && (
          <button type="button" className="jy-cover" onClick={toggle}>
            <span>
              <Play size={34} />
            </span>
            <strong>{at.i ? 'Play from this step' : 'Start the journey'}</strong>
            <small>{minutes(steps)}</small>
          </button>
        )}
        {over && (
          <div className="jy-cover is-over">
            <span>
              <Check size={34} />
            </span>
            <strong>That is the whole journey</strong>
            <div className="jy-cover__go">
              <button type="button" className="btn btn--primary" onClick={() => go(0, true)}>
                <RotateCcw size={15} /> Watch again
              </button>
              <button type="button" className="btn" onClick={onOther}>
                <Play size={15} /> {AFTER[id].label}
              </button>
              <Link className="btn btn--ghost" to={AFTER[id].own}>
                Do it yourself <ExternalLink size={14} />
              </Link>
            </div>
          </div>
        )}
      </div>

      <div className="jy-controls">
        <button
          type="button"
          className="icon-btn"
          disabled={!at.i}
          aria-label="Previous step"
          title="Previous step (←)"
          onClick={() => go(at.i - 1)}
        >
          <ChevronLeft size={19} />
        </button>
        <button type="button" className="btn btn--primary jy-play" onClick={toggle}>
          {playing ? <Pause size={16} /> : <Play size={16} />} {playing ? 'Pause' : 'Play'}
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={last}
          aria-label="Next step"
          title="Next step (→)"
          onClick={() => go(at.i + 1)}
        >
          <ChevronRight size={19} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Repeat this step"
          title="Repeat this step"
          onClick={() => go(at.i, true)}
        >
          <RotateCcw size={16} />
        </button>
        {live ? (
          <span className="jy-time">
            <i style={{ width: `${share * 100}%` }} />
          </span>
        ) : (
          <input
            type="range"
            className="jy-seek"
            min={0}
            max={step.seconds}
            step={0.1}
            value={t}
            aria-label="Position in this step"
            style={{ '--at': `${share * 100}%` } as React.CSSProperties}
            onChange={(e) => {
              setBegun(true);
              setOver(false);
              setPlaying(false);
              jump(Number(e.target.value));
            }}
          />
        )}
        <span className="seg" role="group" aria-label="Speed">
          {SPEEDS.map((x) => (
            <button
              key={x}
              type="button"
              className={`seg__btn ${speed === x ? 'is-on' : ''}`}
              aria-pressed={speed === x}
              onClick={() => setSpeed(x)}
            >
              {x}×
            </button>
          ))}
        </span>
        {live && !playing && begun && !over && (
          <span className="jy-try">
            <Hand size={15} /> Paused: try the chart yourself
          </span>
        )}
        <span className="jy-controls__end">
          {step.go && (
            <Link className="btn btn--ghost" to={step.go.to}>
              {step.go.label} <ExternalLink size={14} />
            </Link>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label={full ? 'Exit full screen' : 'Full screen'}
            title={full ? 'Exit full screen' : 'Full screen'}
            onClick={toggleFull}
          >
            {full ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
          </button>
        </span>
      </div>
    </section>
  );
}
