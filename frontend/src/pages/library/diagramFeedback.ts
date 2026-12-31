/**
 * Adding and deleting by hand in the BPMN diagram: a question before activities, events, gateways and roles are deleted, and a
 * notification after every change. Changes the application makes itself (Activities tab, generator) tell about themselves.
 */
import { confirmAction, notify } from '@/lib/feedback';

/* eslint-disable @typescript-eslint/no-explicit-any -- diagram-js has no types for its services */
type El = any;

const KINDS: [RegExp, string][] = [
  [/SequenceFlow|MessageFlow|Association/, 'Line'],
  [/Gateway/, 'Gateway'],
  [/Event/, 'Event'],
  [/Lane/, 'Swimlane'],
  [/Participant/, 'Pool'],
  [/TextAnnotation/, 'Note'],
  [/Data/, 'Data object'],
  [/Group/, 'Group'],
];
export const kindOf = (e: El): string =>
  KINDS.find(([re]) => re.test(e.businessObject?.$type ?? e.type ?? ''))?.[1] ?? 'Activity';
const isLine = (e: El) => !!e.waypoints;
const isLabel = (e: El) => !!e.labelTarget;
const nameOf = (e: El): string => (e.businessObject?.name ?? '').trim();
const LATER = 'It is saved when you select “Save model”.';

/** What the question says. */
export function deleteQuestion(els: El[]) {
  const shapes = els.filter((e) => !isLine(e) && !isLabel(e));
  const one = shapes.length === 1 ? shapes[0] : null;
  const kind = one ? kindOf(one).toLowerCase() : '';
  return {
    tone: 'danger' as const,
    title: one
      ? `Delete the ${kind}${nameOf(one) ? ` “${nameOf(one)}”` : ''}?`
      : `Delete ${shapes.length} elements of the diagram?`,
    text: `The lines to and from ${one ? 'it' : 'them'} go too. Ctrl + Z brings everything back until you leave the editor.`,
    points: one ? undefined : shapes.slice(0, 8).map((e) => `${kindOf(e)}${nameOf(e) ? `: ${nameOf(e)}` : ''}`),
    confirm: one ? `Delete ${kind}` : `Delete ${shapes.length} elements`,
  };
}

export function diagramFeedback(bpmn: { get: (name: string) => any }, host: HTMLElement) {
  // the keys of the editor (Delete, Ctrl + Z, Ctrl + C …) work while the diagram has the focus, and nowhere else on the page
  host.tabIndex = -1;
  const focus = () => host.focus({ preventScroll: true });
  const down = (e: MouseEvent) => {
    if (!(e.target as HTMLElement).closest('input, textarea, [contenteditable]')) focus();
  };
  host.addEventListener('mousedown', down);
  bpmn.get('keyboard').bind(host);

  const bus = bpmn.get('eventBus');
  bus.on('diagram.destroy', 100, () => host.removeEventListener('mousedown', down));
  const modeling = bpmn.get('modeling');
  const selection = bpmn.get('selection');
  const added = (e: El) =>
    e && notify.info({ key: 'diagram', title: `${kindOf(e)} added to the diagram`, text: LATER });

  const remove = async (els: El[]) => {
    if (!els.length) return;
    const shapes = els.filter((e) => !isLine(e) && !isLabel(e));
    if (shapes.length && !(await confirmAction(deleteQuestion(els)))) return;
    const there = bpmn.get('elementRegistry');
    const left = els.filter((e) => there.get(e.id)); // the diagram may have changed while the question was open
    if (!left.length) return;
    modeling.removeElements(left);
    focus();
    const what = left.length === 1 ? kindOf(left[0]) : `${left.length} elements`;
    notify.success({
      key: 'diagram',
      title: `${what} deleted from the diagram`,
      text: `${LATER} Ctrl + Z brings it back.`,
    });
  };

  // the details panel may lie over the right side of the diagram: the selected element and its signs move out from under it
  bus.on('selection.changed', 100, (e: { newSelection?: El[] }) => {
    const el = e.newSelection?.[0];
    if (!el || isLine(el)) return;
    setTimeout(() => {
      const panel = document.querySelector('.inspector')?.getBoundingClientRect();
      const shape = bpmn.get('elementRegistry').getGraphics(el)?.getBoundingClientRect();
      const stage = host.getBoundingClientRect();
      if (!panel || !shape || panel.left >= stage.right || panel.right <= stage.left) return;
      const over = shape.right + 120 - panel.left;
      if (over > 0 && shape.width < stage.width / 2) bpmn.get('canvas').scroll({ dx: -Math.round(over), dy: 0 });
    }, 80);
  });

  // the Delete key
  const actions = bpmn.get('editorActions');
  actions.unregister('removeSelection');
  actions.register('removeSelection', () => void remove(selection.get().slice()));

  // the bin next to a selected element
  const wrap = (els: El[]) => (entries: any) => {
    if (entries.delete) {
      const run = () => {
        bpmn.get('contextPad').close();
        void remove(els.slice());
      };
      entries.delete = { ...entries.delete, action: { ...entries.delete.action, click: run } };
    }
    return entries;
  };
  bpmn.get('contextPad').registerProvider(500, {
    getContextPadEntries: (e: El) => wrap([e]),
    getMultiElementContextPadEntries: (els: El[]) => wrap(els),
  });

  // placed from the palette, or with the signs next to an element
  bus.on('create.end', 100, (e: El) => {
    if (e.context?.canExecute) added(e.context.shape ?? e.context.elements?.find((x: El) => !isLabel(x) && !isLine(x)));
  });
  bus.on('autoPlace.end', 100, (e: El) => void added(e.shape));
  bus.on('connect.end', 100, (e: El) => {
    if (e.context?.canExecute) notify.info({ key: 'diagram', title: 'Line added to the diagram', text: LATER });
  });
}
