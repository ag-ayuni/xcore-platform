/**
 * What the application tells people about their actions — one place, used by every page.
 *
 *  notify.success / info / warn / error   a notification at the top right
 *  notify.work                            something that takes a while: stays until it is finished
 *  confirmAction({...})                   asks before something important happens; resolves true or false
 *
 * `useAction` (api/hooks.ts) needs both messages for every change, so no action ends in silence.
 */
import { errorText } from '@/api/client';

export type Tone = 'success' | 'info' | 'warn' | 'error' | 'work';

export interface Message {
  title: string;
  text?: string;
  tone?: Tone;
  /** a next step, shown as a link in the notification */
  link?: { label: string; to: string };
  /** a notification with the same key replaces the earlier one (quick edits, moving a row up and down …) */
  key?: string;
  /** of a notification about work that goes on: how far it is (0 – 100), when that is known */
  percent?: number;
}

export interface Notice extends Message {
  id: number;
  tone: Tone;
  /** milliseconds on screen; 0 = until it is closed */
  stay: number;
}

export interface Question {
  title: string;
  /** what will happen, in one or two sentences */
  text: string;
  /** more facts, one per line */
  points?: string[];
  /** the person's own words, e.g. the decision note */
  quote?: string;
  /** the button names the action: "Approve", "Delete backup" — never "OK" */
  confirm: string;
  cancel?: string;
  tone?: 'normal' | 'good' | 'danger';
}

export interface OpenQuestion extends Question {
  id: number;
  answer: (yes: boolean) => void;
}

interface State {
  notices: Notice[];
  question: OpenQuestion | null;
}

const MAX_NOTICES = 4;
let state: State = { notices: [], question: null };
let seq = 0;
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export const feedbackStore = {
  subscribe: (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  get: () => state,
};

/** Long enough to read: 5 seconds, more for longer texts. Errors stay until they are closed. */
const stayFor = (m: Message, tone: Tone) =>
  tone === 'error' || tone === 'work'
    ? 0
    : Math.min(14_000, Math.max(5_000, 2_500 + 55 * (m.title.length + (m.text?.length ?? 0))));

function show(tone: Tone, message: Message | string): number {
  const m = typeof message === 'string' ? { title: message } : message;
  const t = m.tone ?? tone;
  const id = ++seq;
  const same = (n: Notice) => (m.key ? n.key === m.key : n.title === m.title && n.text === m.text && n.tone === t);
  const rest = state.notices.filter((n) => !same(n));
  set({ notices: [...rest, { ...m, id, tone: t, stay: stayFor(m, t) }].slice(-MAX_NOTICES) });
  return id;
}

export const notify = {
  success: (m: Message | string) => show('success', m),
  info: (m: Message | string) => show('info', m),
  warn: (m: Message | string) => show('warn', m),
  /** Work that goes on. `update` tells more on the same notification; `close` when it is over. */
  work: (m: Message) => {
    const id = show('work', m);
    return {
      update: (more: Partial<Message>) =>
        set({ notices: state.notices.map((n) => (n.id === id ? { ...n, ...more, tone: 'work' as const } : n)) }),
      close: () => notify.close(id),
    };
  },
  /** `title` says what did not happen; the reason comes from the error, in plain words. */
  error: (title: string, error?: unknown) =>
    show('error', { title, text: error === undefined ? undefined : errorText(error) }),
  close: (id: number): void => set({ notices: state.notices.filter((n) => n.id !== id) }),
  clear: () => set({ notices: [] }),
};

export function confirmAction(q: Question): Promise<boolean> {
  state.question?.answer(false); // one question at a time
  return new Promise((resolve) => {
    set({
      question: {
        ...q,
        id: ++seq,
        answer: (yes) => {
          set({ question: null });
          resolve(yes);
        },
      },
    });
  });
}

// ------------------------------------------------- changes in a form that is not saved yet (wizard rows, access lines …)
/** Something was added to a form: what, and which button saves it. */
export const formAdded = (what: string, save: string) =>
  notify.info({ key: 'form', title: `${what} added`, text: `It is saved when you select “${save}”.` });

/**
 * Something is taken out of a form. Asks first when it has content (`name`), an empty row goes without a question;
 * afterwards a notification says that it is gone and which button saves that. Resolves true when it was removed.
 */
export async function formRemove(
  x: { what: string; name?: string; save: string; effect?: string },
  remove: () => void,
): Promise<boolean> {
  const name = x.name?.trim();
  if (name) {
    const yes = await confirmAction({
      tone: 'danger',
      title: `Remove the ${x.what.toLowerCase()} “${name.length > 90 ? `${name.slice(0, 88)}…` : name}”?`,
      text: `${x.effect ? `${x.effect} ` : ''}Nothing changes in the library until you select “${x.save}”.`,
      confirm: `Remove ${x.what.toLowerCase()}`,
    });
    if (!yes) return false;
  }
  remove();
  notify.success({
    key: 'form',
    title: `${x.what} removed`,
    text: `${name ? `“${name.length > 60 ? `${name.slice(0, 58)}…` : name}”. ` : ''}This is saved when you select “${x.save}”.`,
  });
  return true;
}
