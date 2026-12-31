import { Component, useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { AlertTriangle, CheckCircle2, CircleHelp, Info, Loader, RotateCcw, X, XCircle } from 'lucide-react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';

import { Bar } from './Loading';

import { feedbackStore, notify, type Notice, type OpenQuestion, type Question, type Tone } from '@/lib/feedback';

const ICON: Record<Tone, typeof Info> = {
  success: CheckCircle2,
  info: Info,
  warn: AlertTriangle,
  error: XCircle,
  work: Loader,
};
const SAYS: Record<Tone, string> = {
  success: 'Done',
  info: 'Information',
  warn: 'Please note',
  error: 'Problem',
  work: 'Working',
};

/** Notifications and the confirmation dialog: rendered once, above everything (also in full screen). */
export function FeedbackHost() {
  const { notices, question } = useSyncExternalStore(feedbackStore.subscribe, feedbackStore.get);
  const [host, setHost] = useState<HTMLElement>(document.body);
  useEffect(() => {
    const sync = () => setHost((document.fullscreenElement as HTMLElement | null) ?? document.body);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  return createPortal(
    <>
      {question && <ConfirmDialog key={question.id} q={question} />}
      <div className="notices" role="region" aria-label="Notifications">
        {notices.map((n) => (
          <NoticeCard key={n.id} n={n} />
        ))}
      </div>
    </>,
    host,
  );
}

export function NoticeCard({ n }: { n: Notice }) {
  const [held, setHeld] = useState(false); // reading it (pointer or keyboard on it) keeps it on screen
  useEffect(() => {
    if (!n.stay || held) return;
    const t = setTimeout(() => notify.close(n.id), n.stay);
    return () => clearTimeout(t);
  }, [n.id, n.stay, held]);
  const Icon = ICON[n.tone];
  return (
    <div
      className={`notice notice--${n.tone}`}
      role={n.tone === 'error' || n.tone === 'warn' ? 'alert' : 'status'}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      {n.tone === 'work' ? <i className="ring" aria-hidden /> : <Icon size={20} className="notice__icon" aria-hidden />}
      <div className="notice__body">
        <strong>
          <span className="sr-only">{SAYS[n.tone]}: </span>
          {n.title}
        </strong>
        {n.text && <p>{n.text}</p>}
        {n.tone === 'work' && <Bar percent={n.percent} label={n.title} />}
        {n.link && (
          <Link to={n.link.to} onClick={() => notify.close(n.id)}>
            {n.link.label}
          </Link>
        )}
      </div>
      <button type="button" className="icon-btn icon-btn--sm" aria-label="Close" onClick={() => notify.close(n.id)}>
        <X size={14} />
      </button>
    </div>
  );
}

function ConfirmDialog({ q }: { q: OpenQuestion }) {
  const box = useRef<HTMLDivElement>(null);
  const danger = q.tone === 'danger';
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    // the safe answer has the focus when something would be lost
    box.current?.querySelector<HTMLElement>(danger ? '[data-no]' : '[data-yes]')?.focus();
    // first in line, so that Escape closes this question and not the dialog behind it
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        e.preventDefault();
        q.answer(false);
      } else if (e.key === 'Tab') {
        const stops = [...(box.current?.querySelectorAll<HTMLElement>('button') ?? [])];
        const i = stops.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        stops[(i + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      before?.focus?.();
    };
  }, [q, danger]);
  return <ConfirmBox q={q} box={box} onAnswer={q.answer} />;
}

/** The question as it looks, also in a journey. */
export function ConfirmBox({
  q,
  box,
  onAnswer,
}: {
  q: Question;
  box?: RefObject<HTMLDivElement>;
  onAnswer?: (yes: boolean) => void;
}) {
  const danger = q.tone === 'danger';
  const Icon = danger ? AlertTriangle : q.tone === 'good' ? CheckCircle2 : CircleHelp;
  return (
    <div className="confirm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onAnswer?.(false)}>
      <div
        ref={box}
        className={`confirm confirm--${q.tone ?? 'normal'}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-text"
      >
        <span className="confirm__icon" aria-hidden>
          <Icon size={24} />
        </span>
        <div className="confirm__body">
          <h2 id="confirm-title">{q.title}</h2>
          <div id="confirm-text">
            <p>{q.text}</p>
            {!!q.points?.length && (
              <ul>
                {q.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
          </div>
          {q.quote && (
            <blockquote>
              <b>Your note</b>
              {q.quote}
            </blockquote>
          )}
        </div>
        <div className="confirm__foot">
          <button type="button" data-no className="btn btn--ghost" onClick={() => onAnswer?.(false)}>
            {q.cancel ?? 'Cancel'}
          </button>
          <button
            type="button"
            data-yes
            className={`btn ${danger ? 'btn--danger' : q.tone === 'good' ? 'btn--ok' : 'btn--primary'}`}
            onClick={() => onAnswer?.(true)}
          >
            {q.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A page that fails to draw shows a clear message instead of an empty screen. */
export class PageBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(error);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    // after an update of the application, an open tab asks for files that no longer exist
    const updated = /dynamically imported module|importing a module script|loading (css )?chunk/i.test(error.message);
    return (
      <div className="page-problem" role="alert">
        <AlertTriangle size={30} aria-hidden />
        <h2>{updated ? 'The application was updated' : 'This page could not be shown'}</h2>
        <p>
          {updated
            ? 'A newer version is available. Reload the page to continue.'
            : 'Something unexpected happened while opening it. Your saved work is safe. Reload the page; if it happens again, tell your administrator what you were doing.'}
        </p>
        <button type="button" className="btn btn--primary" onClick={() => window.location.reload()}>
          <RotateCcw size={15} /> Reload the page
        </button>
      </div>
    );
  }
}
