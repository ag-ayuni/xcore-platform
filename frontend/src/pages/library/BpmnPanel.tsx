import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  FileCode2,
  Layers,
  ListChecks,
  Image as ImageIcon,
  Maximize,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Save,
  ScanSearch,
  SquareDashed,
} from 'lucide-react';
import { drawFrames, lightFrame, removeFrames, taskMeta } from './activityFrames';
import { taskView } from './taskView';
import { activityAround, isActivitySubProcess } from './modelOps';
import { COLOUR_KINDS, diagramSvg, drawModel, isTaskList, kindOf, stackSvg, svgToPng } from './diagramImage';
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-js.css';
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn.css';

import { Loading } from '@/components/Loading';
import { ErrorBox, Modal, useFullscreen } from '@/components/ui';
import { notify } from '@/lib/feedback';
import { diagramFeedback } from './diagramFeedback';
import { copyText, downloadFile, notifySaved, saveFile } from '@/lib/files';
import { keepInside } from '@/lib/keepInside';

interface Canvas {
  zoom: (v?: string | number, center?: 'auto') => number;
  resized: () => void;
  viewbox: (box?: { x: number; y: number; width: number; height: number }) => {
    inner: { x: number; y: number; width: number; height: number };
    outer: { width: number; height: number };
  };
  addMarker: (id: string, cls: string) => void;
  removeMarker: (id: string, cls: string) => void;
  getRootElement: () => DiagramElement;
  setRootElement: (root: unknown) => void;
  findRoot: (id: string) => unknown;
}
interface Registry {
  getAll: () => { id: string; type: string; businessObject?: { $type?: string } }[];
}
interface EventBus {
  on: (event: string, cb: (e: never) => void) => void;
}
interface Overlays {
  add: (id: string, type: string, o: { position: Record<string, number>; html: HTMLElement | string }) => string;
  remove: (filter: { type?: string; element?: string }) => void;
}
interface BusinessObject {
  $type?: string;
  id?: string;
  name?: string;
  documentation?: { text?: string }[];
  outgoing?: { name?: string; targetRef?: { name?: string; id?: string } }[];
  incoming?: unknown[];
  extensionElements?: { values?: ({ $type?: string } & Record<string, unknown>)[] };
  childLaneSet?: { lanes?: unknown[] };
}
interface DiagramElement {
  id: string;
  type: string;
  businessObject?: BusinessObject;
  parent?: DiagramElement;
}

/** What the inspector needs to know about the element the user clicked. */
export interface SelectedElement {
  id: string;
  type: string;
  name: string;
  documentation: string;
  outgoing: { name: string; target: string }[];
  incoming: number;
  /** inside the L5 diagram of an activity: the id of that L4 activity */
  activityId?: string;
  /** in the Tasks (L5) view: which task of that activity it is, 1 = the first */
  taskOrder?: number;
}

/** Small markers drawn on activities: number of L5 tasks, control, decision, open issues. */
export interface ElementBadge {
  tasks: number;
  control: boolean;
  decision: boolean;
  issues: number;
}

function describe(el: DiagramElement): SelectedElement {
  const bo = el.businessObject ?? {};
  const task = taskMeta(bo); // in the Tasks (L5) view every box says which task of which activity it is
  return {
    id: bo.id ?? el.id,
    activityId: task?.activity ?? activityAround(bo)?.id,
    taskOrder: task?.order,
    type: bo.$type ?? el.type,
    name: bo.name ?? '',
    documentation: bo.documentation?.[0]?.text ?? '',
    outgoing: (bo.outgoing ?? []).map((f) => ({
      name: f.name ?? '',
      target: f.targetRef?.name ?? f.targetRef?.id ?? '',
    })),
    incoming: (bo.incoming ?? []).length,
  };
}

function badgeHtml(b: ElementBadge): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'xc-ov';
  const add = (cls: string, text: string, title: string) => {
    const s = document.createElement('span');
    s.className = `xc-ov__b xc-ov__b--${cls}`;
    s.textContent = text;
    s.title = title;
    wrap.appendChild(s);
  };
  if (b.tasks) add('tasks', `${b.tasks}`, `${b.tasks} tasks`);
  if (b.control) add('control', 'C', 'Control point');
  if (b.decision) add('decision', '?', 'Decision point');
  if (b.issues) add('issues', '!', `${b.issues} detail(s) to complete`);
  return wrap;
}
type Instance = {
  importXML: (xml: string) => Promise<unknown>;
  saveXML: (o: { format: boolean }) => Promise<{ xml?: string }>;
  saveSVG: () => Promise<{ svg: string }>;
  destroy: () => void;
  get: (name: string) => unknown;
};

export type DiffMark = 'added' | 'changed' | 'removed';
type ColorMode = 'type' | 'none';

export const LEGEND = [
  { cls: 'user', label: 'User task' },
  { cls: 'service', label: 'Service / system task' },
  { cls: 'manual', label: 'Manual task' },
  { cls: 'sub', label: 'Sub-process' },
  { cls: 'gateway', label: 'Gateway' },
];

interface Props {
  xml: string;
  editable?: boolean;
  /**
   * Save the edited model. ``base`` is the model the editor started from, so the server writes to the activities
   * only what was changed in the diagram (details edited meanwhile on the Activities tab are kept).
   */
  onSave?: (xml: string, base: string) => Promise<unknown>;
  /** receives the live bpmn-js modeler (null when it is destroyed) so lists can edit the open diagram */
  modelerRef?: { current: unknown };
  saving?: boolean;
  /** base file name for exports, e.g. 15-030_To-Be_v3.0 */
  fileName?: string;
  /** colour activities by diff state (compare view) */
  marks?: Record<string, DiffMark>;
  compact?: boolean;
  height?: number;
  /** called when the user selects an element (null = nothing selected) */
  onSelect?: (el: SelectedElement | null) => void;
  /** badges drawn on activities, by BPMN element id */
  badges?: Record<string, ElementBadge>;
  /** API path of the model with activity / task metadata embedded */
  metadataUrl?: string;
  /** element to select and centre, e.g. from the inspector */
  focus?: string | null;
  /**
   * Full screen owned by a wrapper (the model stage with its details panel), so the details of the selected
   * element stay visible in full screen. Without it the panel goes full screen on its own.
   */
  fullscreen?: { on: boolean; toggle: () => void };
  /** offer the two views of the model: its activities (L4), or its tasks (L5) in their place */
  views?: boolean;
}

type ExportLevel = 'l4' | 'l5' | 'both' | 'open';

const VIEW_KEY = 'hub.model.view';
const FRAMES_KEY = 'hub.model.frames';
/** the smallest zoom at which the text of a task can be read: the Tasks view opens no smaller */
const READABLE = 0.6;

/** The number of each task on its box, e.g. 02.01 (its activity, then the task). */
function numberTasks(bpmn: Instance) {
  const ov = bpmn.get('overlays') as Overlays;
  (bpmn.get('elementRegistry') as { getAll: () => DiagramElement[] }).getAll().forEach((el) => {
    const sequence = taskMeta(el.businessObject)?.sequence;
    if (!sequence || el.type === 'label') return;
    const html = document.createElement('div');
    html.className = 'xc-ov';
    const no = document.createElement('span');
    no.className = 'xc-ov__b xc-ov__b--tasks';
    no.textContent = sequence;
    html.appendChild(no);
    ov.add(el.id, 'xc-meta', { position: { top: -11, right: 34 }, html });
  });
}

/**
 * Show the whole diagram, clear of what lies over the drawing area: the palette on the left when editing, the path
 * bar at the top and the buttons at the bottom of an L5 diagram. With ``least``, a diagram too long to be read at
 * that size is shown from its start instead.
 */
function fitView(c: Canvas, left: number, least = 0) {
  c.zoom('fit-viewport', 'auto');
  const { inner, outer } = c.viewbox();
  const inside = c.getRootElement()?.businessObject?.$type === 'bpmn:SubProcess';
  const pad = { l: inside ? Math.max(left, 56) : left, r: 16, t: inside ? 56 : 16, b: 16 };
  const w = outer.width - pad.l - pad.r;
  const h = outer.height - pad.t - pad.b;
  if (!inner.width || !inner.height || w < 80 || h < 80) return;
  const scale = Math.max(least, Math.min(1, w / inner.width, h / inner.height));
  c.viewbox({
    x: inner.x - (pad.l + Math.max(0, w - inner.width * scale) / 2) / scale,
    y: inner.y - (pad.t + Math.max(0, h - inner.height * scale) / 2) / scale,
    width: outer.width / scale,
    height: outer.height / scale,
  });
}

/** Colour by element type, or the diff marks of the compare view. */
function paint(bpmn: Instance, mode: ColorMode, marks?: Record<string, DiffMark>) {
  const c = bpmn.get('canvas') as Canvas;
  (bpmn.get('elementRegistry') as Registry).getAll().forEach((el) => {
    const kind = kindOf(el);
    if (!kind || el.type === 'label') return;
    COLOUR_KINDS.forEach((k) => c.removeMarker(el.id, `xc-${k}`));
    ['added', 'changed', 'removed'].forEach((k) => c.removeMarker(el.id, `xc-diff-${k}`));
    if (mode === 'type' && !marks) c.addMarker(el.id, `xc-${kind}`);
    const mark = marks?.[el.id];
    if (mark) c.addMarker(el.id, `xc-diff-${mark}`);
  });
}

/** Tell the inspector what is selected; inside an L5 diagram with nothing selected it shows the activity. */
function reportSelection(bpmn: Instance, el: DiagramElement | undefined, report?: (e: SelectedElement | null) => void) {
  const root = (bpmn.get('canvas') as Canvas).getRootElement();
  // the frame around the swimlanes of an L5 diagram stands for the activity itself
  const bo = el?.businessObject;
  const frame = bo?.$type === 'bpmn:Lane' && bo.childLaneSet?.lanes?.length && activityAround(bo);
  if (el && el.type !== 'label' && !frame) return report?.(describe(el));
  report?.(isActivitySubProcess(root?.businessObject) ? describe(root) : null);
}

/** BPMN 2.0 viewer / modeler with zoom, colour coding, export (BPMN · XML · SVG · PNG) and XML source view. */

export function BpmnPanel({
  xml,
  editable = false,
  onSave,
  modelerRef,
  saving,
  fileName = 'process',
  marks,
  compact = false,
  height,
  onSelect,
  badges,
  metadataUrl,
  focus,
  fullscreen,
  views = false,
}: Props) {
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const host = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const instance = useRef<Instance | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [zoom, setZoom] = useState(1);
  const [mode, setMode] = useState<ColorMode>('type');
  const room = useRef(16);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [ready, setReady] = useState(0);
  const [xmlView, setXmlView] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  // diagram images are exported in colour (by element type) unless Classic is chosen
  const [exportColour, setExportColour] = useState(true);
  // what an export shows: the activities (default), their tasks, both, or the activity diagram that is open
  const [exportLevel, setExportLevel] = useState<ExportLevel>('l4');
  const [exporting, setExporting] = useState(false);
  // the second view: the L5 tasks in place of their activities (read only; the model stays as it is)
  const taskHost = useRef<HTMLDivElement>(null);
  const taskViewer = useRef<Instance | null>(null);
  const [wantTasks, setWantTasks] = useState(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'tasks';
    } catch {
      return false;
    }
  });
  // frames around the tasks of each activity, in the coloured Tasks view
  const [wantFrames, setWantFrames] = useState(() => {
    try {
      return localStorage.getItem(FRAMES_KEY) !== 'off';
    } catch {
      return true;
    }
  });
  const chooseFrames = (on: boolean) => {
    setWantFrames(on);
    try {
      localStorage.setItem(FRAMES_KEY, on ? 'on' : 'off');
    } catch {
      /* the choice just isn't remembered */
    }
  };
  const [taskReady, setTaskReady] = useState(0);
  const [tasksOn, setTasksOn] = useState(false);
  const [kept, setKept] = useState<string[]>([]);
  const inTasks = wantTasks && views;
  const drawing = !error && (!ready || (inTasks && !tasksOn));
  room.current = editable && !inTasks ? 84 : 16; // the palette of the modeler
  const chooseView = (tasks: boolean) => {
    if (tasks === wantTasks) return;
    setWantTasks(tasks);
    setError(null);
    onSelectRef.current?.(null);
    try {
      localStorage.setItem(VIEW_KEY, tasks ? 'tasks' : 'activities');
    } catch {
      /* the choice just isn't remembered */
    }
  };
  const own = useFullscreen<HTMLDivElement>();
  const fs = fullscreen ?? own;
  const userZoomed = useRef(false);
  const whole = useRef(false); // “Fit to screen” was asked for: all of the Tasks view, however small

  useEffect(() => {
    const el = host.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        [instance.current, taskViewer.current].forEach((b) => {
          const c = b?.get('canvas') as Canvas | undefined;
          c?.resized();
          if (c && !userZoomed.current)
            fitView(c, room.current, b === taskViewer.current && !whole.current ? READABLE : 0);
        });
      });
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, []);

  // the buttons may take two rows: a details panel that lies over the diagram starts below them
  useEffect(() => {
    const el = bar.current;
    const stage = el?.closest<HTMLElement>('.model-stage');
    if (!el || !stage || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => stage.style.setProperty('--bar', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /** the diagram on screen: the Tasks view when it is on, else the model */
  const onScreen = () => taskViewer.current ?? instance.current;
  const canvas = () => onScreen()?.get('canvas') as Canvas | undefined;
  // the L5 diagram someone is working in stays open when the model is loaded again (after a save)
  const openRoot = useRef<string | null>(null);

  // two-way sync: the model on screen is replaced when the server's copy changes (e.g. an activity or task was
  // edited on the Activities tab) — unless there are unsaved changes on the diagram, which are never thrown away
  const [shown, setShown] = useState(xml);
  const base = useRef(xml);
  const dirty = useRef(false);
  useEffect(() => {
    if (!(editable && dirty.current && instance.current)) setShown(xml);
  }, [xml, editable]);

  useEffect(() => {
    let disposed = false;
    setReady(0);
    (async () => {
      const mod = editable ? await import('bpmn-js/lib/Modeler') : await import('bpmn-js/lib/NavigatedViewer');
      if (disposed || !host.current) return;
      const Ctor = mod.default as unknown as new (o: { container: HTMLElement }) => Instance;
      const bpmn = new Ctor({ container: host.current });
      instance.current = bpmn;
      if (modelerRef && editable) modelerRef.current = bpmn;
      try {
        await bpmn.importXML(shown);
        if (disposed) return;
        if (editable && host.current) diagramFeedback(bpmn, host.current);
        base.current = shown;
        dirty.current = false;
        Object.assign(bpmn, {
          hubBase: () => base.current,
          hubMarkSaved: () => {
            dirty.current = false;
          },
        });
        const c = bpmn.get('canvas') as Canvas;
        const root = openRoot.current && c.findRoot(openRoot.current);
        if (root) c.setRootElement(root);
        else openRoot.current = null;
        c.resized();
        fitView(c, room.current);
        setZoom(c.zoom());
        // keep the diagram fitted while the panel settles (fonts, toolbars, full screen)
        userZoomed.current = false;
        const bus = bpmn.get('eventBus') as EventBus;
        bus.on('canvas.viewbox.changed', () => setZoom((bpmn.get('canvas') as Canvas).zoom()));
        bus.on('commandStack.changed', () => {
          dirty.current = true;
        });
        bus.on('selection.changed', (e: { newSelection: DiagramElement[] }) =>
          reportSelection(bpmn, e.newSelection?.[0], onSelectRef.current),
        );
        // another diagram was opened: into the L5 tasks of an activity, or back up
        bus.on('root.set', () => {
          const now = c.getRootElement();
          openRoot.current = now?.businessObject?.$type === 'bpmn:SubProcess' ? now.id : null;
          userZoomed.current = false;
          requestAnimationFrame(() => instance.current === bpmn && fitView(c, room.current));
          reportSelection(bpmn, undefined, onSelectRef.current);
        });
        // keep the inspector in step when the selected element is renamed while modelling
        bus.on('element.changed', (e: { element: DiagramElement }) => {
          const sel = (bpmn.get('selection') as { get: () => DiagramElement[] }).get();
          if (sel[0] && sel[0].id === e.element.id) onSelectRef.current?.(describe(e.element));
        });
        setError(null);
        setReady((r) => r + 1);
      } catch (e) {
        setError(e);
      }
    })();
    return () => {
      disposed = true;
      if (modelerRef && modelerRef.current === instance.current) modelerRef.current = null;
      instance.current?.destroy();
      instance.current = null;
    };
  }, [shown, editable]);

  // colour coding by element type and diff markers
  useEffect(() => {
    const bpmn = instance.current;
    if (!bpmn || !ready) return;
    paint(bpmn, mode, marks);
    if (taskViewer.current) paint(taskViewer.current, mode, marks);
  }, [mode, marks, ready]);

  // approved models of v3.10 have the tasks listed as text inside: the views show them as boxes instead
  useEffect(() => {
    const bpmn = instance.current;
    if (!bpmn || !ready) return;
    const c = bpmn.get('canvas') as Canvas;
    (bpmn.get('elementRegistry') as Registry).getAll().forEach((el) => {
      if (isTaskList(el.id.replace(/_label$/, ''))) c.addMarker(el.id, 'xc-l5-hidden');
    });
  }, [ready]);

  // the Tasks (L5) view: a read-only viewer over the model, which stays loaded underneath with its unsaved changes
  useEffect(() => {
    setTasksOn(false);
    if (!inTasks || !ready) return;
    let disposed = false;
    let viewer: Instance | null = null;
    (async () => {
      try {
        const now = (await instance.current?.saveXML({ format: false }))?.xml ?? shown;
        const view = await taskView(now);
        const mod = await import('bpmn-js/lib/NavigatedViewer');
        if (disposed || !taskHost.current) return;
        const Ctor = mod.default as unknown as new (o: { container: HTMLElement }) => Instance;
        viewer = new Ctor({ container: taskHost.current });
        await viewer.importXML(view.bpmn_xml);
        if (disposed) return;
        const v = viewer;
        taskViewer.current = v;
        setKept(view.kept);
        const c = v.get('canvas') as Canvas;
        paint(v, modeRef.current);
        numberTasks(v);
        setTaskReady((n) => n + 1);
        setTasksOn(true);
        userZoomed.current = false;
        whole.current = false;
        fitView(c, room.current, READABLE);
        setZoom(c.zoom());
        const bus = v.get('eventBus') as EventBus;
        bus.on('canvas.viewbox.changed', () => setZoom(c.zoom()));
        bus.on('selection.changed', (e: { newSelection: DiagramElement[] }) =>
          reportSelection(v, e.newSelection?.[0], onSelectRef.current),
        );
        bus.on('root.set', () => requestAnimationFrame(() => taskViewer.current === v && fitView(c, room.current)));
      } catch (e) {
        if (!disposed) setError(e);
      }
    })();
    return () => {
      disposed = true;
      taskViewer.current = null;
      viewer?.destroy();
      if (instance.current) {
        const c = instance.current.get('canvas') as Canvas;
        userZoomed.current = false;
        fitView(c, room.current);
        setZoom(c.zoom());
      }
    };
  }, [inTasks, ready, shown]);

  useEffect(() => {
    const v = taskViewer.current;
    if (!v || !inTasks) return;
    if (mode !== 'type' || !wantFrames) return removeFrames(v);
    type Elements = { get: (id: string) => DiagramElement | undefined };
    drawFrames(v, (activity, name) => {
      const own = (instance.current?.get('elementRegistry') as Elements | undefined)?.get(activity);
      onSelectRef.current?.(
        own ? describe(own) : { id: activity, type: 'bpmn:Task', name, documentation: '', outgoing: [], incoming: 0 },
      );
    });
    let alive = true;
    const bus = v.get('eventBus') as EventBus;
    bus.on('element.hover', (e: { element: DiagramElement }) => {
      if (alive) lightFrame(v, taskMeta(e.element?.businessObject)?.activity ?? null);
    });
    bus.on('element.out', () => alive && lightFrame(v, null));
    return () => {
      alive = false;
    };
  }, [inTasks, mode, wantFrames, taskReady]);

  // activity badges
  useEffect(() => {
    const bpmn = instance.current;
    if (!bpmn || !ready) return;
    const ov = bpmn.get('overlays') as Overlays;
    ov.remove({ type: 'xc-meta' });
    if (!badges) return;
    const registry = bpmn.get('elementRegistry') as { get: (id: string) => DiagramElement | undefined };
    Object.entries(badges).forEach(([id, b]) => {
      if (!registry.get(id) || !(b.tasks || b.control || b.decision || b.issues)) return;
      // the row of badges ends at the corner of the box, so it does not cover the lines and labels beside it
      const n = [b.tasks, b.control, b.decision, b.issues].filter(Boolean).length;
      ov.add(id, 'xc-meta', { position: { top: -11, right: 21 * n - 7 }, html: badgeHtml(b) });
    });
  }, [badges, ready]);

  // select and centre an element on request
  useEffect(() => {
    const bpmn = instance.current;
    if (!bpmn || !ready || !focus) return;
    const registry = bpmn.get('elementRegistry') as { get: (id: string) => DiagramElement | undefined };
    const el = registry.get(focus);
    if (!el) return;
    (bpmn.get('selection') as { select: (e: DiagramElement) => void }).select(el);
    const c = bpmn.get('canvas') as Canvas & { scrollToElement?: (e: DiagramElement) => void };
    c.scrollToElement?.(el);
  }, [focus, ready]);

  const zoomBy = (f: number) => {
    userZoomed.current = true;
    const c = canvas();
    if (c) c.zoom(Math.min(4, Math.max(0.2, c.zoom() * f)), 'auto');
  };
  const fit = () => {
    userZoomed.current = false;
    whole.current = true;
    const c = canvas();
    if (c) fitView(c, room.current);
  };

  const currentXml = useCallback(
    async () => (await (taskViewer.current ?? instance.current)?.saveXML({ format: true }))?.xml ?? shown,
    [shown],
  );

  /** the diagram of an activity that is open in the Activities view */
  const openActivity = () => {
    const root = instance.current && (instance.current.get('canvas') as Canvas).getRootElement();
    return !inTasks && root?.businessObject?.$type === 'bpmn:SubProcess' ? root : null;
  };
  const toggleMenu = () => {
    if (!menu) setExportLevel('l4');
    setMenu((m) => !m);
  };

  const exportAs = async (kind: 'bpmn' | 'xml' | 'svg' | 'png') => {
    const files: string[] = [];
    const download = (name: string, content: Blob) => {
      saveFile(name, content);
      files.push(name);
    };
    setMenu(false);
    setExporting(true);
    const work = notify.work({
      key: 'download',
      title: kind === 'svg' || kind === 'png' ? 'Drawing the image…' : 'Preparing the file…',
      text: 'The download starts by itself.',
    });
    await new Promise((shown) => setTimeout(shown, 30)); // on screen before the work starts
    try {
      const model = (await instance.current?.saveXML({ format: true }))?.xml ?? shown;
      const level = views ? exportLevel : 'l4';
      const tasks = level === 'l5' || level === 'both' ? (await taskView(model)).bpmn_xml : '';
      if (kind === 'bpmn' || kind === 'xml') {
        // the model holds the activities and, inside them, their tasks; the Tasks view is a file of its own
        const file = (xml: string, part = '') =>
          download(`${fileName}${part}.${kind}`, new Blob([xml], { type: 'application/xml' }));
        if (level !== 'l5') file(model);
        if (tasks) file(tasks, '_L5-tasks');
        return;
      }
      let svg: string;
      let part = views ? '_L4-activities' : '';
      const open = openActivity();
      if (level === 'open' && open) {
        svg = await diagramSvg(instance.current!, exportColour);
        part = `_${open.id}`;
      } else if (level === 'l5') {
        svg = (await drawModel(tasks, exportColour, exportColour && wantFrames)).svg;
        part = '_L5-tasks';
      } else if (level === 'both') {
        svg = stackSvg([
          { title: 'Activities (L4)', drawing: await drawModel(model, exportColour) },
          { title: 'Tasks (L5)', drawing: await drawModel(tasks, exportColour, exportColour && wantFrames) },
        ]);
        part = '_L4-L5';
      } else {
        svg = (await drawModel(model, exportColour)).svg;
      }
      const suffix = `${part}${exportColour ? '' : '_classic'}`;
      if (kind === 'svg') download(`${fileName}${suffix}.svg`, new Blob([svg], { type: 'image/svg+xml' }));
      else download(`${fileName}${suffix}.png`, await svgToPng(svg));
    } catch (e) {
      setError(e);
      notify.error('The diagram was not exported', e);
    } finally {
      work.close();
      if (files.length) notifySaved(files);
      setExporting(false);
    }
  };

  const save = async () => {
    const res = await instance.current?.saveXML({ format: true });
    if (!res?.xml) return;
    dirty.current = false;
    try {
      await onSave?.(res.xml, base.current);
    } catch {
      dirty.current = true; // not saved: keep the drawing (the notification says why)
    }
  };

  return (
    <div ref={own.ref} className={`fs-panel bpmn-panel ${compact ? 'bpmn-panel--compact' : ''}`}>
      <div className="bpmn-toolbar" ref={bar}>
        <div className="btn-group" role="group" aria-label="Zoom">
          <button
            className="btn btn--ghost btn--icon"
            onClick={() => zoomBy(1 / 1.2)}
            title="Zoom out"
            aria-label="Zoom out"
          >
            <Minus size={15} />
          </button>
          <button
            className="btn btn--ghost btn--zoom"
            onClick={() => {
              userZoomed.current = true;
              canvas()?.zoom(1, 'auto');
            }}
            title="Reset to 100%"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button className="btn btn--ghost btn--icon" onClick={() => zoomBy(1.2)} title="Zoom in" aria-label="Zoom in">
            <Plus size={15} />
          </button>
          <button className="btn btn--ghost btn--icon" onClick={fit} title="Fit to screen" aria-label="Fit to screen">
            <ScanSearch size={15} />
          </button>
        </div>
        {!compact && !marks && (
          <div className="btn-group" role="group" aria-label="Colouring">
            <button
              className={`btn btn--ghost btn--sm ${mode === 'type' ? 'is-on' : ''}`}
              onClick={() => setMode('type')}
            >
              Colour by type
            </button>
            <button
              className={`btn btn--ghost btn--sm ${mode === 'none' ? 'is-on' : ''}`}
              onClick={() => setMode('none')}
            >
              Classic
            </button>
          </div>
        )}
        {views && (
          <div className="btn-group" role="group" aria-label="View of the model">
            <button
              type="button"
              className={`btn btn--ghost btn--sm ${inTasks ? '' : 'is-on'}`}
              onClick={() => chooseView(false)}
              aria-pressed={!inTasks}
              title="Every activity is one box; open it to see its tasks"
            >
              <Layers size={14} /> Activities (L4)
            </button>
            <button
              type="button"
              className={`btn btn--ghost btn--sm ${inTasks ? 'is-on' : ''}`}
              onClick={() => chooseView(true)}
              aria-pressed={inTasks}
              title="Every activity is replaced by its own tasks, in one continuous flow"
            >
              <ListChecks size={14} /> Tasks (L5)
            </button>
          </div>
        )}
        {inTasks && mode === 'type' && !marks && (
          <button
            type="button"
            className={`btn btn--ghost btn--sm btn--frames ${wantFrames ? 'is-on' : ''}`}
            onClick={() => chooseFrames(!wantFrames)}
            aria-pressed={wantFrames}
            title="A frame around the tasks of each activity, with its number and name"
          >
            <SquareDashed size={14} /> Activity frames
          </button>
        )}
        <span className="toolbar__spacer" />
        {!compact && (
          <>
            <button className="btn btn--ghost btn--sm" onClick={async () => setXmlView(await currentXml())}>
              <Code2 size={14} /> XML
            </button>
            <div className="dropdown">
              <button
                className="btn btn--ghost btn--sm"
                onClick={toggleMenu}
                aria-expanded={menu}
                disabled={exporting}
                aria-busy={exporting}
              >
                <Download size={14} /> {exporting ? 'Exporting…' : 'Export'}
              </button>
              {menu && (
                <div ref={keepInside} className="dropdown__menu" role="menu" onMouseLeave={() => setMenu(false)}>
                  {views && (
                    <div className="export-colour" role="group" aria-label="What to export">
                      <span>Show</span>
                      <div className="seg seg--sm">
                        {(
                          [
                            ['l4', 'Activities (L4)'],
                            ['l5', 'Tasks (L5)'],
                            ['both', 'Both'],
                            ...(openActivity() ? [['open', 'Open activity']] : []),
                          ] as [ExportLevel, string][]
                        ).map(([k, label]) => (
                          <button
                            key={k}
                            type="button"
                            className={`seg__btn ${exportLevel === k ? 'is-on' : ''}`}
                            aria-pressed={exportLevel === k}
                            onClick={() => setExportLevel(k)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="export-colour" role="group" aria-label="Image colours">
                    <span>Images</span>
                    <div className="seg seg--sm">
                      <button
                        type="button"
                        className={`seg__btn ${exportColour ? 'is-on' : ''}`}
                        aria-pressed={exportColour}
                        onClick={() => setExportColour(true)}
                      >
                        Colour
                      </button>
                      <button
                        type="button"
                        className={`seg__btn ${!exportColour ? 'is-on' : ''}`}
                        aria-pressed={!exportColour}
                        onClick={() => setExportColour(false)}
                      >
                        Classic
                      </button>
                    </div>
                  </div>
                  <button role="menuitem" onClick={() => exportAs('bpmn')}>
                    <FileCode2 size={14} /> BPMN 2.0 (.bpmn)
                    {views && exportLevel === 'both' && ' · 2 files'}
                  </button>
                  {metadataUrl && (
                    <button
                      role="menuitem"
                      onClick={() => {
                        setMenu(false);
                        void downloadFile(metadataUrl, 'the BPMN file with details', { metadata: 1 });
                      }}
                    >
                      <FileCode2 size={14} /> BPMN with activity &amp; task details
                    </button>
                  )}
                  <button role="menuitem" onClick={() => exportAs('xml')}>
                    <Code2 size={14} /> XML (.xml)
                  </button>
                  <button role="menuitem" onClick={() => exportAs('svg')}>
                    <ImageIcon size={14} /> Vector image (.svg) · {exportColour ? 'colour' : 'classic'}
                  </button>
                  <button role="menuitem" onClick={() => exportAs('png')}>
                    <ImageIcon size={14} /> Image (.png) · {exportColour ? 'colour' : 'classic'}
                  </button>
                </div>
              )}
            </div>
            <button
              className="btn btn--ghost btn--sm btn--icon"
              onClick={fs.toggle}
              title={fs.on ? 'Exit full screen' : 'Full screen'}
              aria-label="Full screen"
            >
              {fs.on ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
          </>
        )}
        {editable && (
          <button
            className="btn btn--sm"
            onClick={save}
            disabled={saving || inTasks}
            aria-busy={!!saving}
            title={inTasks ? 'Go back to Activities (L4) to edit and save the model' : undefined}
          >
            <Save size={14} /> {saving ? 'Saving…' : 'Save model'}
          </button>
        )}
      </div>
      <ErrorBox error={error} />
      <div className="bpmn-stage">
        <div
          ref={host}
          className={`bpmn-canvas ${editable ? 'bpmn-canvas--edit' : ''} ${inTasks ? 'is-covered' : ''}`}
          style={height ? { height } : undefined}
        />
        {inTasks && <div ref={taskHost} className="bpmn-canvas bpmn-canvas--tasks" />}
        {inTasks ? (
          <span
            className="bpmn-stage__badge bpmn-stage__badge--view"
            title={kept.length ? `Without tasks yet: ${kept.join(' · ')}` : undefined}
          >
            Tasks (L5) · read only
            {kept.length > 0 && ` · ${kept.length} ${kept.length === 1 ? 'activity' : 'activities'} without tasks`}
          </span>
        ) : (
          editable && <span className="bpmn-stage__badge">Editing draft</span>
        )}
        {drawing && (
          <div className="drawing">
            <Loading shape="model" chip label={ready ? 'Drawing the tasks…' : 'Drawing the model…'} />
          </div>
        )}
        <button className="bpmn-stage__fit" onClick={fit} title="Fit to screen">
          <Maximize size={14} />
        </button>
      </div>
      {!compact && !marks && mode === 'type' && (
        <div className="legend bpmn-legend">
          {LEGEND.map((l) => (
            <span key={l.cls}>
              <i className={`swatch swatch--${l.cls}`} />
              {l.label}
            </span>
          ))}
          {inTasks && mode === 'type' && wantFrames && (
            <span>
              <i className="swatch swatch--frame" /> Frame: the tasks of one activity
            </span>
          )}
        </div>
      )}
      {xmlView !== null && <XmlModal xml={xmlView} fileName={fileName} onClose={() => setXmlView(null)} />}
    </div>
  );
}

function XmlModal({ xml, fileName, onClose }: { xml: string; fileName: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const lines = xml.split('\n');
  return (
    <Modal
      wide
      title={
        <span className="modal-title-icon">
          <Code2 size={18} /> BPMN 2.0 XML · {fileName}
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <span className="muted small" style={{ marginRight: 'auto' }}>
            {lines.length} lines · {(new Blob([xml]).size / 1024).toFixed(1)} KB
          </span>
          <button
            className="btn btn--ghost"
            onClick={async () => {
              if (!(await copyText(xml, 'XML'))) return;
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            className="btn"
            onClick={() => {
              saveFile(`${fileName}.bpmn`, new Blob([xml], { type: 'application/xml' }));
              notifySaved(`${fileName}.bpmn`);
            }}
          >
            <Download size={14} /> Download
          </button>
        </>
      }
    >
      <pre className="code-view">
        {lines.map((l, i) => (
          <div key={i} className="code-view__line">
            <span className="code-view__no">{i + 1}</span>
            <code>{l}</code>
          </div>
        ))}
      </pre>
    </Modal>
  );
}
