/**
 * Edit a BPMN model from the activity / role lists — the same changes a modeler would make on the diagram.
 *
 * Every operation works on a bpmn-js modeler: the live one on the Model tab, or a hidden one created for the
 * Activities tab (editXml). bpmn-js keeps the diagram consistent: lanes resize, flows re-route, lane membership
 * (flowNodeRef) follows the position of each shape.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

export const ACTIVITY_TYPES = [
  {
    type: 'bpmn:UserTask',
    label: 'User task',
    hint: 'A person does it in a system',
    automation: 'Workflow / Assisted',
  },
  { type: 'bpmn:ServiceTask', label: 'System task', hint: 'The system does it by itself', automation: 'Automated' },
  { type: 'bpmn:ManualTask', label: 'Manual task', hint: 'Done by hand, outside any system', automation: 'Manual' },
  { type: 'bpmn:ScriptTask', label: 'Script task', hint: 'A script runs it automatically', automation: 'Automated' },
  {
    type: 'bpmn:BusinessRuleTask',
    label: 'Business rule task',
    hint: 'A decision table / rule engine decides',
    automation: 'Automated',
  },
  {
    type: 'bpmn:SendTask',
    label: 'Send task',
    hint: 'Sends a message to another party',
    automation: 'Workflow / Assisted',
  },
  {
    type: 'bpmn:ReceiveTask',
    label: 'Receive task',
    hint: 'Waits for a message from another party',
    automation: 'Workflow / Assisted',
  },
  { type: 'bpmn:CallActivity', label: 'Call activity', hint: 'Runs another (reusable) process', automation: '—' },
  { type: 'bpmn:Task', label: 'Task', hint: 'Not specified yet', automation: '—' },
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number]['type'];

/** bpmn_type as stored by the server (userTask, serviceTask …) → BPMN element type. */
export const toElementType = (bpmnType: string): string =>
  `bpmn:${bpmnType.charAt(0).toUpperCase()}${bpmnType.slice(1)}`;

export type ModelOp =
  | { op: 'renameActivity'; id: string; name: string }
  | { op: 'setActivityType'; id: string; type: string }
  | { op: 'setActivityRole'; id: string; role: string }
  | { op: 'addActivity'; name: string; role?: string; type?: string; after?: string }
  | { op: 'deleteActivity'; id: string }
  /** after: an activity id, or 'START' to make it the first activity */
  | { op: 'moveActivity'; id: string; after: string }
  | { op: 'addRole'; name: string }
  | { op: 'renameRole'; from: string; to: string }
  | { op: 'deleteRole'; name: string };

export class ModelOpError extends Error {}

export interface OpsResult {
  /** ids of activities created by addActivity, in order */
  created: string[];
  /** human-readable notes, e.g. "Swimlanes added to the model" */
  notes: string[];
}

type El = any;
const TASK_RE =
  /^bpmn:(Task|UserTask|ServiceTask|ManualTask|ScriptTask|BusinessRuleTask|SendTask|ReceiveTask|CallActivity)$/;
/** The Process Hub details of an element; an L4 activity drawn as a sub-process (with its L5 diagram) has them. */
const hubDetails = (bo: El) => bo?.extensionElements?.values?.find((v: El) => v.$type === 'hub:activity');
export const isActivitySubProcess = (bo: El) => bo?.$type === 'bpmn:SubProcess' && !!hubDetails(bo);
/** The L4 activity whose L5 diagram holds this element, if any. */
export const activityAround = (bo: El): El | undefined => {
  for (let p = bo?.$parent; p; p = p.$parent) if (isActivitySubProcess(p)) return p;
  return undefined;
};
const isTask = (e: El) =>
  e && e.type !== 'label' && (TASK_RE.test(e.type) || (!!e.parent && isActivitySubProcess(e.businessObject)));
const rootOf = (e: El): El => (e.parent ? rootOf(e.parent) : e);
const same = (a?: string, b?: string) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
const mid = (e: El) => ({ x: e.x + e.width / 2, y: e.y + e.height / 2 });

export function applyOps(modeler: any, ops: ModelOp[]): OpsResult {
  const modeling = modeler.get('modeling');
  const registry = modeler.get('elementRegistry');
  const canvas = modeler.get('canvas');
  const result: OpsResult = { created: [], notes: [] };

  // the L5 diagrams inside the activities are not touched: these are changes to activities and roles
  const all = (): El[] =>
    registry
      .getAll()
      .filter((e: El) => !activityAround(e.businessObject) && !(!e.parent && isActivitySubProcess(e.businessObject)));
  const mainRoot = (): El => {
    const roots: El[] = canvas.getRootElements();
    return roots.find((r) => r.businessObject?.$type !== 'bpmn:SubProcess') ?? canvas.getRootElement();
  };
  const get = (id: string): El => {
    const e = registry.get(id);
    if (!e) throw new ModelOpError(`The activity ${id} is not in this model any more. Reload the page.`);
    return e;
  };
  const tasks = () => all().filter(isTask);
  const participant = (): El | undefined => all().find((e) => e.type === 'bpmn:Participant');
  const lanes = (): El[] =>
    all().filter((e) => e.type === 'bpmn:Lane' && !e.businessObject.childLaneSet?.lanes?.length);
  const laneByName = (name: string) => lanes().find((l) => same(l.businessObject.name, name));
  const laneOf = (shape: El) =>
    lanes().find((l) => (l.businessObject.flowNodeRef ?? []).includes(shape.businessObject));
  const seqIn = (e: El) => (e.incoming ?? []).filter((c: El) => c.type === 'bpmn:SequenceFlow');
  const seqOut = (e: El) => (e.outgoing ?? []).filter((c: El) => c.type === 'bpmn:SequenceFlow');
  const top = (): El => participant() ?? mainRoot();

  const nextId = () => {
    const ids = tasks().map((t) => t.id as string);
    const pat = ids.map((i) => /^(.*?)(\d+)$/.exec(i)).find(Boolean);
    const prefix = pat ? pat[1] : 'Activity_';
    const nums = ids.filter((i) => i.startsWith(prefix)).map((i) => Number(i.slice(prefix.length)) || 0);
    let n = Math.max(0, ...nums) + 1;
    while (registry.get(`${prefix}${String(n).padStart(2, '0')}`)) n += 1;
    return `${prefix}${String(n).padStart(2, '0')}`;
  };

  /** Shift everything right of x by dx (or left when dx < 0); pools, lanes and sub-processes stretch. */
  const makeSpace = (x: number, dx: number, root: El) => {
    const moving: El[] = [];
    const resizing: El[] = [];
    for (const e of all()) {
      if (e.waypoints || !e.parent || rootOf(e) !== root) continue;
      if (
        ['bpmn:Participant', 'bpmn:Lane', 'bpmn:SubProcess'].includes(e.type) &&
        !isTask(e) &&
        e.x < x &&
        e.x + e.width > x
      ) {
        resizing.push(e);
      } else if (e.x >= x && e.type !== 'bpmn:Lane') {
        moving.push(e);
      }
    }
    if (moving.length || resizing.length) modeling.createSpace(moving, resizing, { x: dx, y: 0 }, 'e', x);
  };

  /** The activity the new one goes after when no position is given: the last one in the flow. */
  const lastActivity = (): El | undefined => {
    const t = tasks().filter((x) => !x.parent || x.parent.type !== 'bpmn:SubProcess');
    const toEnd = t.filter((x) => seqOut(x).some((c: El) => c.target.type === 'bpmn:EndEvent'));
    const pool = toEnd.length ? toEnd : t;
    return pool.sort((a, b) => b.x - a.x)[0];
  };

  const ensureRole = (name: string): El => {
    const clean = name.trim();
    if (!clean) throw new ModelOpError('Give the role a name.');
    const found = laneByName(clean);
    if (found) return found;
    let pool = participant();
    if (!pool) {
      // no pool yet: wrap the whole process in one, named like the process
      const root = mainRoot();
      const shapes = all().filter((e) => e.parent === root && e.type !== 'label' && !e.waypoints);
      const minX = Math.min(...shapes.map((s) => s.x));
      const minY = Math.min(...shapes.map((s) => s.y));
      const maxX = Math.max(...shapes.map((s) => s.x + s.width));
      const maxY = Math.max(...shapes.map((s) => s.y + s.height));
      pool = modeling.createShape(
        { type: 'bpmn:Participant' },
        {
          x: (minX + maxX) / 2 - 15,
          y: (minY + maxY) / 2,
          width: maxX - minX + 120,
          height: Math.max(maxY - minY + 80, 200),
        },
        root,
      );
      modeling.updateLabel(pool, root.businessObject.name || 'Process');
      result.notes.push('The model had no pool; one was added around the process.');
    }
    const existing = lanes();
    if (!existing.length) {
      // first role: bpmn-js puts the current content in a lane and adds an empty one; keep only the first
      const extra = modeling.addLane(pool, 'bottom');
      const content = lanes().find((l) => l !== extra);
      if (content) {
        modeling.removeShape(extra);
        modeling.updateLabel(content, clean);
        if (content.height > 180)
          modeling.resizeLane(content, { x: content.x, y: content.y, width: content.width, height: 180 });
        result.notes.push(`Swimlane “${clean}” created and given every existing activity.`);
        return content;
      }
      modeling.updateLabel(extra, clean);
      return extra;
    }
    const last = existing.sort((a, b) => a.y - b.y).at(-1);
    const lane = modeling.addLane(last, 'bottom');
    modeling.updateLabel(lane, clean);
    return lane;
  };

  const moveToLane = (shape: El, lane: El) => {
    if (laneOf(shape) === lane) return;
    if (shape.parent?.type === 'bpmn:SubProcess') {
      throw new ModelOpError(
        `“${shape.businessObject.name}” sits inside the sub-process “${shape.parent.businessObject.name}”. Change the role of the sub-process on the diagram.`,
      );
    }
    const dy = lane.y + lane.height / 2 - (shape.y + shape.height / 2);
    modeling.moveElements([shape], { x: 0, y: dy }, shape.parent);
  };

  for (const op of ops) {
    switch (op.op) {
      case 'renameActivity': {
        if (!op.name.trim()) throw new ModelOpError('The activity needs a name.');
        modeling.updateLabel(get(op.id), op.name.trim());
        break;
      }
      case 'setActivityType': {
        const shape = get(op.id);
        if (shape.type === op.type) break;
        const drawn = isActivitySubProcess(shape.businessObject) && hubDetails(shape.businessObject);
        if (drawn && op.type !== 'bpmn:SubProcess') {
          // drawn as a sub-process because of its L5 tasks: only its own type changes, the diagram inside stays
          drawn.taskType = op.type.charAt(5).toLowerCase() + op.type.slice(6);
          break;
        }
        const replaced = modeler.get('bpmnReplace').replaceElement(shape, { type: op.type });
        if (replaced.id !== op.id) modeling.updateProperties(replaced, { id: op.id });
        break;
      }
      case 'setActivityRole': {
        moveToLane(get(op.id), ensureRole(op.role));
        break;
      }
      case 'addActivity': {
        if (!op.name.trim()) throw new ModelOpError('The activity needs a name.');
        const lane = op.role ? ensureRole(op.role) : undefined;
        let anchor: El | undefined = op.after ? get(op.after) : lastActivity();
        if (!anchor) anchor = all().find((e) => e.type === 'bpmn:StartEvent');
        if (!anchor) throw new ModelOpError('The model has no start event to attach the activity to.');
        const gap = 160;
        const startX = anchor.x + anchor.width;
        makeSpace(startX + 1, gap, rootOf(anchor));
        const parent = anchor.parent?.type === 'bpmn:SubProcess' ? anchor.parent : top();
        const y = lane && parent.type !== 'bpmn:SubProcess' ? lane.y + lane.height / 2 : mid(anchor).y;
        const shape = modeling.createShape({ type: op.type || 'bpmn:UserTask' }, { x: startX + 40 + 50, y }, parent);
        const id = nextId();
        modeling.updateProperties(shape, { id, name: op.name.trim() });
        for (const c of seqOut(anchor)) {
          modeling.reconnectStart(c, shape, { x: shape.x + shape.width, y: shape.y + shape.height / 2 });
          modeling.layoutConnection(c);
        }
        modeling.connect(anchor, shape);
        result.created.push(id);
        break;
      }
      case 'deleteActivity': {
        const shape = get(op.id);
        if (tasks().length <= 1) throw new ModelOpError('A model needs at least one activity.');
        const from = seqIn(shape).map((c: El) => c.source);
        const to = seqOut(shape).map((c: El) => c.target);
        const left = shape.x;
        const width = shape.width;
        const parent = shape.parent;
        const root = rootOf(shape);
        modeling.removeElements([shape]);
        for (const a of from)
          for (const b of to) if (a !== b && !seqOut(a).some((c: El) => c.target === b)) modeling.connect(a, b);
        // close the gap when nothing else stands in that column
        const blocking = all().some(
          (e) =>
            e.parent === parent &&
            e.type !== 'label' &&
            !e.waypoints &&
            e.type !== 'bpmn:Lane' &&
            e.x < left + width &&
            e.x + e.width > left,
        );
        if (!blocking) makeSpace(left + width, -(width + 40), root);
        break;
      }
      case 'moveActivity': {
        const shape = get(op.id);
        const anchor =
          op.after === 'START'
            ? all().find((e) => e.type === 'bpmn:StartEvent' && e.parent === shape.parent)
            : get(op.after);
        if (!anchor || anchor === shape) break;
        if (anchor.parent !== shape.parent)
          throw new ModelOpError('Activities in a sub-process can only move inside it — use the diagram.');
        // take it out of the flow: its predecessors now lead to its successors
        const from = seqIn(shape).map((c: El) => c.source);
        const to = seqOut(shape).map((c: El) => c.target);
        modeling.removeElements([...seqIn(shape), ...seqOut(shape)]);
        for (const a of from)
          for (const b of to) if (a !== b && !seqOut(a).some((c: El) => c.target === b)) modeling.connect(a, b);
        // put it back right after the anchor, in its own swimlane
        makeSpace(anchor.x + anchor.width + 1, 160, rootOf(anchor));
        modeling.moveElements([shape], { x: anchor.x + anchor.width + 40 - shape.x, y: 0 }, shape.parent);
        for (const c of seqOut(anchor)) {
          modeling.reconnectStart(c, shape, { x: shape.x + shape.width, y: shape.y + shape.height / 2 });
          modeling.layoutConnection(c);
        }
        modeling.connect(anchor, shape);
        break;
      }
      case 'addRole': {
        if (laneByName(op.name)) throw new ModelOpError(`The role “${op.name}” is already in the model.`);
        ensureRole(op.name);
        break;
      }
      case 'renameRole': {
        // the swimlanes of the L5 diagrams follow the role: the Process Hub renames them when the model is saved
        const inL5 = registry.getAll().filter((e: El) => e.type === 'bpmn:Lane' && activityAround(e.businessObject));
        const lane = laneByName(op.from) ?? inL5.find((l: El) => same(l.businessObject.name, op.from));
        if (!lane) throw new ModelOpError(`The swimlane “${op.from}” is not in this model.`);
        const clash = laneByName(op.to);
        if (clash && clash !== lane) throw new ModelOpError(`There is already a swimlane called “${op.to}”.`);
        modeling.updateLabel(lane, op.to.trim());
        break;
      }
      case 'deleteRole': {
        const lane = laneByName(op.name);
        if (!lane) break;
        const refs = (lane.businessObject.flowNodeRef ?? []).filter(
          (r: El) => TASK_RE.test(r.$type) || isActivitySubProcess(r),
        );
        if (refs.length)
          throw new ModelOpError(
            `“${op.name}” still performs ${refs.length} activit${refs.length > 1 ? 'ies' : 'y'}. Give them another role first.`,
          );
        modeling.removeShape(lane);
        break;
      }
    }
  }
  return result;
}

/** Apply operations to a BPMN XML string with a hidden modeler and return the new XML. */
export async function editXml(xml: string, ops: ModelOp[]): Promise<OpsResult & { xml: string }> {
  const { default: Modeler } = await import('bpmn-js/lib/Modeler');
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-30000px;top:0;width:1600px;height:900px;visibility:hidden';
  document.body.appendChild(host);
  const modeler = new (Modeler as any)({ container: host });
  try {
    await modeler.importXML(xml);
    const res = applyOps(modeler, ops);
    const { xml: out } = await modeler.saveXML({ format: true });
    return { ...res, xml: out };
  } finally {
    modeler.destroy();
    host.remove();
  }
}
