import { afterEach, describe, expect, it, vi } from 'vitest';

import { feedbackStore, formAdded, formRemove, notify } from '@/lib/feedback';
import { deleteQuestion, diagramFeedback } from '@/pages/library/diagramFeedback';
import { computePriority, CRITERIA_FALLBACK } from '@/pages/library/finalL3Data';

const task = (id: string, name: string) => ({
  id,
  type: 'bpmn:UserTask',
  businessObject: { $type: 'bpmn:UserTask', name },
});
const line = { id: 'F1', type: 'bpmn:SequenceFlow', waypoints: [], businessObject: { $type: 'bpmn:SequenceFlow' } };
const titles = () => feedbackStore.get().notices.map((n) => n.title);

function modeler(selected: unknown[]) {
  const heard: Record<string, (e: unknown) => void> = {};
  let onDelete = () => {};
  const removeElements = vi.fn();
  const services: Record<string, unknown> = {
    eventBus: { on: (name: string, _p: number, f: (e: unknown) => void) => (heard[name] = f) },
    modeling: { removeElements },
    selection: { get: () => selected },
    elementRegistry: { get: () => ({}) },
    editorActions: { unregister: () => {}, register: (_n: string, f: () => void) => (onDelete = f) },
    keyboard: { bind: () => {} },
    contextPad: { registerProvider: () => {}, close: () => {} },
  };
  diagramFeedback({ get: (n) => services[n] }, document.createElement('div'));
  return { heard, press: () => onDelete(), removeElements };
}
afterEach(() => notify.clear());

describe('deleting in the diagram', () => {
  it('asks before an activity goes, and tells that it is gone', async () => {
    const m = modeler([task('T1', 'Check the invoice')]);
    m.press();
    expect(feedbackStore.get().question?.title).toBe('Delete the activity “Check the invoice”?');
    feedbackStore.get().question?.answer(false);
    await Promise.resolve();
    expect(m.removeElements).not.toHaveBeenCalled();
    m.press();
    feedbackStore.get().question?.answer(true);
    await vi.waitFor(() => expect(titles()).toEqual(['Activity deleted from the diagram']));
    expect(m.removeElements).toHaveBeenCalledOnce();
  });

  it('takes a line away without a question', async () => {
    const m = modeler([line]);
    m.press();
    await vi.waitFor(() => expect(titles()).toEqual(['Line deleted from the diagram']));
    expect(feedbackStore.get().question).toBeNull();
  });

  it('names what goes when it is more than one', () => {
    const q = deleteQuestion([task('T1', 'A'), task('T2', ''), line]);
    expect(q.title).toBe('Delete 2 elements of the diagram?');
    expect(q.points).toEqual(['Activity: A', 'Activity']);
  });

  it('tells what was added', () => {
    const m = modeler([]);
    m.heard['create.end']({ context: { canExecute: false, shape: task('T1', '') } });
    expect(titles()).toEqual([]);
    m.heard['autoPlace.end']({ shape: { type: 'bpmn:ExclusiveGateway' } });
    expect(titles()).toEqual(['Gateway added to the diagram']);
  });
});

describe('rows of a form', () => {
  it('with content are removed after a yes only', async () => {
    const gone = vi.fn();
    const no = formRemove({ what: 'Task', name: 'Check the amount', save: 'Save' }, gone);
    feedbackStore.get().question?.answer(false);
    expect(await no).toBe(false);
    const yes = formRemove({ what: 'Task', name: 'Check the amount', save: 'Save' }, gone);
    feedbackStore.get().question?.answer(true);
    expect(await yes).toBe(true);
    expect(gone).toHaveBeenCalledOnce();
    expect(titles()).toEqual(['Task removed']);
  });

  it('without content go at once', async () => {
    expect(await formRemove({ what: 'Role', name: ' ', save: 'Save' }, () => {})).toBe(true);
    formAdded('Role', 'Save');
    expect(titles()).toEqual(['Role added']);
  });
});

describe('the prioritization score', () => {
  it('shows a percentage from the first criterion on and is final with all ten', () => {
    expect(computePriority({}, CRITERIA_FALLBACK)).toMatchObject({ percent: null, so_far: null, scored: 0 });
    expect(computePriority({ business_impact: 5, financial_impact: 4 }, CRITERIA_FALLBACK)).toMatchObject({
      percent: null,
      so_far: 27,
      scored: 2,
    });
    const all = Object.fromEntries(CRITERIA_FALLBACK.map((c) => [c.key, 4]));
    expect(computePriority(all, CRITERIA_FALLBACK)).toEqual({ percent: 80, so_far: 80, scored: 10, total: 10 });
    expect(CRITERIA_FALLBACK.reduce((s, c) => s + c.weight, 0)).toBeCloseTo(1);
  });
});
