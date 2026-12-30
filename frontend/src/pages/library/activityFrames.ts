/**
 * The Tasks (L5) view shows which tasks belong together: a frame around the tasks of each activity, with the number and the name
 * of the activity. The dash-dot line is that of the BPMN group, the standard mark for "these belong together"; the frames are
 * drawn under the tasks and are not part of the model.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

export interface TaskBox {
  activity: string;
  /** a decision or event between the tasks of the activity: it stands in the frame, too */
  between?: boolean;
  /** “03.01”: the activity, then the task */
  sequence: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Frame {
  activity: string;
  number: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** the name in the lines it is written in */
  lines: string[];
  hue: string;
  /** a further part of an activity whose tasks stand apart */
  part: boolean;
}

/** Neighbours differ in colour; what tells the activities apart is the number and the name on the frame. */
export const FRAME_HUES = ['#0f766e', '#4f46e5', '#a21caf', '#c2410c'];
const SIDE = 11;
const BELOW = 10;
const LINE = 13;
const LETTER = 5.7; // px, 11px bold Arial on average
const PILL = 24;

const around = (rows: TaskBox[]) => {
  const x = Math.min(...rows.map((r) => r.x));
  const y = Math.min(...rows.map((r) => r.y));
  return {
    x,
    y,
    right: Math.max(...rows.map((r) => r.x + r.width)),
    bottom: Math.max(...rows.map((r) => r.y + r.height)),
  };
};

/** The name in at most two lines of the width there is. */
export function headline(name: string, room: number): string[] {
  const most = Math.max(4, Math.floor(room / LETTER));
  const lines = [''];
  for (const word of name.split(/\s+/).filter(Boolean)) {
    const line = lines[lines.length - 1];
    if (!line || line.length + 1 + word.length <= most) lines[lines.length - 1] = line ? `${line} ${word}` : word;
    else lines.push(word);
  }
  const cut = (t: string, more: boolean) =>
    t.length > most || more ? `${t.slice(0, most - 1).replace(/[\s,;–-]+$/, '')}…` : t;
  if (lines.length <= 2) return lines.map((l) => cut(l, false));
  return [cut(lines[0], false), cut(lines[1], true)];
}

/** One frame for each activity. Where other tasks stand between its own, it gets one frame for each row, or for each task. */
export function framesOf(tasks: TaskBox[]): Frame[] {
  const groups = new Map<string, TaskBox[]>();
  tasks.forEach((t) => groups.set(t.activity, [...(groups.get(t.activity) ?? []), t]));
  const alone = (rows: TaskBox[]) => {
    const b = around(rows);
    return !tasks.some(
      (t) =>
        t.activity !== rows[0].activity &&
        t.x < b.right + SIDE &&
        t.x + t.width > b.x - SIDE &&
        t.y < b.bottom + BELOW &&
        t.y + t.height > b.y - BELOW,
    );
  };
  const named = [...groups.values()].map((rows) => rows.sort((a, b) => Number(!!a.between) - Number(!!b.between)));
  const order = named
    .filter((rows) => !rows[0].between)
    .sort((a, b) => a[0].sequence.localeCompare(b[0].sequence, 'en', { numeric: true }));
  return order.flatMap((rows, i) => {
    let parts = [rows];
    if (!alone(rows)) {
      const byRow = new Map<number, TaskBox[]>();
      rows.forEach((t) => {
        const middle = Math.round((t.y + t.height / 2) / 20);
        byRow.set(middle, [...(byRow.get(middle) ?? []), t]);
      });
      parts = [...byRow.values()].flatMap((r) => (alone(r) ? [r] : r.map((t) => [t])));
    }
    return parts.map((part, k) => {
      const b = around(part);
      const width = b.right - b.x + 2 * SIDE;
      const lines = headline(rows[0].name, width - PILL - 20);
      const head = lines.length * LINE + 13;
      return {
        activity: rows[0].activity,
        number: rows[0].sequence.split('.')[0] || String(i + 1).padStart(2, '0'),
        name: rows[0].name,
        x: b.x - SIDE,
        y: b.y - head - 6,
        width,
        height: b.bottom - b.y + head + 6 + BELOW,
        lines,
        hue: FRAME_HUES[i % FRAME_HUES.length],
        part: k > 0,
      };
    });
  });
}

/** What the server writes on every task of the view: its activity, its number, the name of the activity. */
export function taskMeta(bo: any): { activity: string; order: number; sequence: string; name: string } | null {
  const meta = bo?.extensionElements?.values?.find((v: any) => v.$type === 'hub:task' && v.activity);
  if (!meta) return null;
  return {
    activity: String(meta.activity),
    order: Number(meta.order),
    sequence: String(meta.sequence ?? ''),
    name: String(meta.activityName ?? ''),
  };
}

const NS = 'http://www.w3.org/2000/svg';
const make = (tag: string, attrs: Record<string, string | number>, text?: string) => {
  const el = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
  if (text !== undefined) el.textContent = text;
  return el;
};

export const FRAMES = 'hub-frames';

/** Draw the frames into the diagram of a bpmn-js viewer, above the swimlanes and below everything else. */
export function drawFrames(viewer: any, onPick?: (activity: string, name: string) => void): void {
  const registry = viewer.get('elementRegistry');
  removeFrames(viewer);
  const tasks: TaskBox[] = [];
  let first: any = null;
  registry.getAll().forEach((el: any) => {
    if (el.type === 'label' || el.waypoints) return;
    const at = { x: el.x, y: el.y, width: el.width, height: el.height };
    const meta = taskMeta(el.businessObject);
    if (meta) {
      first ??= el;
      tasks.push({ ...meta, ...at });
      return;
    }
    const part = el.businessObject?.extensionElements?.values?.find((v: any) => v.$type === 'hub:part');
    if (part) tasks.push({ activity: String(part.activity), sequence: '', name: '', between: true, ...at });
  });
  if (!first) return;
  const layer = make('g', { class: FRAMES });
  // the names lie over the arrows, on a ground of their own: a line that passes there never runs through the letters
  const heads = make('g', { class: FRAMES });
  for (const f of framesOf(tasks)) {
    const g = make('g', { class: 'hub-frame', 'data-activity': f.activity });
    g.append(
      make('title', {}, `Activity ${f.number}: ${f.name}`),
      make('rect', {
        class: 'hub-frame__box',
        x: f.x,
        y: f.y,
        width: f.width,
        height: f.height,
        rx: 12,
        fill: f.hue,
        'fill-opacity': 0.07,
        stroke: f.hue,
        'stroke-width': 1.5,
        'stroke-dasharray': '10 4 2 4',
      }),
    );
    const head = make('g', { class: 'hub-frame', 'data-activity': f.activity });
    const long = Math.max(...f.lines.map((l) => l.length)) * LETTER;
    head.append(
      make('title', {}, `Activity ${f.number}: ${f.name}`),
      make('rect', {
        x: f.x + 5,
        y: f.y + 4,
        width: Math.min(f.width - 10, PILL + 15 + long),
        height: f.lines.length * LINE + 8,
        rx: 9,
        fill: '#ffffff',
        'fill-opacity': 0.78,
      }),
      make('rect', { x: f.x + 8, y: f.y + 7, width: PILL, height: 15, rx: 7.5, fill: f.hue }),
      make(
        'text',
        {
          x: f.x + 8 + PILL / 2,
          y: f.y + 18,
          fill: '#ffffff',
          'text-anchor': 'middle',
          'font-family': 'Arial, sans-serif',
          'font-size': 10,
          'font-weight': 700,
        },
        f.number,
      ),
      ...f.lines.map((l, i) =>
        make(
          'text',
          {
            x: f.x + 8 + PILL + 6,
            y: f.y + 18 + i * LINE,
            fill: f.hue,
            'font-family': 'Arial, sans-serif',
            'font-size': 11,
            'font-weight': 700,
          },
          l,
        ),
      ),
    );
    if (onPick) {
      const pick = (e: Event) => {
        e.stopPropagation();
        onPick(f.activity, f.name);
      };
      head.addEventListener('pointerenter', () => lightFrame(viewer, f.activity));
      head.addEventListener('pointerleave', () => lightFrame(viewer, null));
      for (const part of [g, head]) {
        part.addEventListener('click', pick);
        part.classList.add('is-open');
      }
    }
    layer.append(g);
    heads.append(head);
  }
  // the swimlanes come first among the shapes of the pool; the frames follow them
  const group = registry.getGraphics(first).closest('.djs-group') as Element;
  const home = group.parentNode as Element;
  const isLane = (n: Element) => {
    const id = n.querySelector(':scope > .djs-element')?.getAttribute('data-element-id');
    return id ? registry.get(id)?.type === 'bpmn:Lane' : false;
  };
  const lanes = [...home.children].filter(isLane);
  const last = lanes[lanes.length - 1];
  if (last) last.after(layer);
  else home.prepend(layer);
  home.append(heads);
}

export function removeFrames(viewer: any): void {
  viewer
    .get('canvas')
    .getContainer()
    .querySelectorAll(`.${FRAMES}`)
    .forEach((g: Element) => g.remove());
}

/** The frame of the activity under the pointer stands out, the others step back. */
export function lightFrame(viewer: any, activity: string | null): void {
  const box = viewer.get('canvas').getContainer();
  box.querySelectorAll(`.${FRAMES}`).forEach((g: Element) => g.classList.toggle('has-hot', !!activity));
  box
    .querySelectorAll('.hub-frame')
    .forEach((g: Element) => g.classList.toggle('is-hot', g.getAttribute('data-activity') === activity));
}
