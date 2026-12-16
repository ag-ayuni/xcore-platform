import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  FileCode2,
  Image as ImageIcon,
  Maximize,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Save,
  ScanSearch,
} from 'lucide-react';
import { diagramSvg, svgToPng, TASK_KIND } from './diagramImage';
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-js.css';
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn.css';

import { ErrorBox, Modal, useFullscreen } from '@/components/ui';

interface Canvas {
  zoom: (v?: string | number, center?: 'auto') => number;
  resized: () => void;
  addMarker: (id: string, cls: string) => void;
  removeMarker: (id: string, cls: string) => void;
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
  return {
    id: el.id,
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

function download(name: string, content: Blob) {
  const url = URL.createObjectURL(content);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface Props {
  xml: string;
  editable?: boolean;
  /**
   * Save the edited model. ``base`` is the model the editor started from, so the server writes to the activities
   * only what was changed in the diagram (details edited meanwhile on the Activities tab are kept).
   */
  onSave?: (xml: string, base: string) => void;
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
  /** download link of the model with activity / task metadata embedded */
  metadataUrl?: string;
  /** element to select and centre, e.g. from the inspector */
  focus?: string | null;
  /**
   * Full screen owned by a wrapper (the model stage with its details panel), so the details of the selected
   * element stay visible in full screen. Without it the panel goes full screen on its own.
   */
  fullscreen?: { on: boolean; toggle: () => void };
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
}: Props) {
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<Instance | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [zoom, setZoom] = useState(1);
  const [mode, setMode] = useState<ColorMode>('type');
  const [ready, setReady] = useState(0);
  const [xmlView, setXmlView] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  // diagram images are exported in colour (by element type) unless Classic is chosen
  const [exportColour, setExportColour] = useState(true);
  const own = useFullscreen<HTMLDivElement>();
  const fs = fullscreen ?? own;
  const userZoomed = useRef(false);

  useEffect(() => {
    const el = host.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const c = instance.current?.get('canvas') as Canvas | undefined;
        if (!c) return;
        c.resized();
        if (!userZoomed.current) c.zoom('fit-viewport', 'auto');
      });
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, []);

  const canvas = () => instance.current?.get('canvas') as Canvas | undefined;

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
        base.current = shown;
        dirty.current = false;
        Object.assign(bpmn, {
          xcoreBase: () => base.current,
          xcoreMarkSaved: () => {
            dirty.current = false;
          },
        });
        const c = bpmn.get('canvas') as Canvas;
        c.resized();
        c.zoom('fit-viewport', 'auto');
        setZoom(c.zoom());
        // keep the diagram fitted while the panel settles (fonts, toolbars, full screen)
        userZoomed.current = false;
        const bus = bpmn.get('eventBus') as EventBus;
        bus.on('canvas.viewbox.changed', () => setZoom((bpmn.get('canvas') as Canvas).zoom()));
        bus.on('commandStack.changed', () => {
          dirty.current = true;
        });
        bus.on('selection.changed', (e: { newSelection: DiagramElement[] }) => {
          const el = e.newSelection?.[0];
          onSelectRef.current?.(el && el.type !== 'label' ? describe(el) : null);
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
    const c = bpmn.get('canvas') as Canvas;
    const all = (bpmn.get('elementRegistry') as Registry).getAll();
    all.forEach((el) => {
      const kind = TASK_KIND[el.businessObject?.$type ?? el.type];
      if (!kind || el.type === 'label') return;
      ['user', 'service', 'manual', 'task', 'sub', 'start', 'end', 'gateway'].forEach((k) =>
        c.removeMarker(el.id, `xc-${k}`),
      );
      ['added', 'changed', 'removed'].forEach((k) => c.removeMarker(el.id, `xc-diff-${k}`));
      if (mode === 'type' && !marks) c.addMarker(el.id, `xc-${kind}`);
      const mark = marks?.[el.id];
      if (mark) c.addMarker(el.id, `xc-diff-${mark}`);
    });
  }, [mode, marks, ready]);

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
      ov.add(id, 'xc-meta', { position: { top: -11, right: 14 }, html: badgeHtml(b) });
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
    canvas()?.zoom('fit-viewport', 'auto');
  };

  const currentXml = useCallback(
    async () => (await instance.current?.saveXML({ format: true }))?.xml ?? shown,
    [shown],
  );

  const exportAs = async (kind: 'bpmn' | 'xml' | 'svg' | 'png') => {
    setMenu(false);
    try {
      if (kind === 'bpmn' || kind === 'xml') {
        download(`${fileName}.${kind}`, new Blob([await currentXml()], { type: 'application/xml' }));
        return;
      }
      const svg = await diagramSvg(instance.current!, exportColour);
      const suffix = exportColour ? '' : '_classic';
      if (kind === 'svg') download(`${fileName}${suffix}.svg`, new Blob([svg], { type: 'image/svg+xml' }));
      else download(`${fileName}${suffix}.png`, await svgToPng(svg));
    } catch (e) {
      setError(e);
    }
  };

  const save = async () => {
    const res = await instance.current?.saveXML({ format: true });
    if (res?.xml) {
      dirty.current = false;
      onSave?.(res.xml, base.current);
    }
  };

  return (
    <div ref={own.ref} className={`fs-panel bpmn-panel ${compact ? 'bpmn-panel--compact' : ''}`}>
      <div className="bpmn-toolbar">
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
        <span className="toolbar__spacer" />
        {!compact && (
          <>
            <button className="btn btn--ghost btn--sm" onClick={async () => setXmlView(await currentXml())}>
              <Code2 size={14} /> XML
            </button>
            <div className="dropdown">
              <button className="btn btn--ghost btn--sm" onClick={() => setMenu((m) => !m)} aria-expanded={menu}>
                <Download size={14} /> Export
              </button>
              {menu && (
                <div className="dropdown__menu" role="menu" onMouseLeave={() => setMenu(false)}>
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
                  </button>
                  {metadataUrl && (
                    <a role="menuitem" href={metadataUrl} download onClick={() => setMenu(false)}>
                      <FileCode2 size={14} /> BPMN with activity &amp; task details
                    </a>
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
          <button className="btn btn--sm" onClick={save} disabled={saving}>
            <Save size={14} /> {saving ? 'Saving…' : 'Save model'}
          </button>
        )}
      </div>
      <ErrorBox error={error} />
      <div className="bpmn-stage">
        <div
          ref={host}
          className={`bpmn-canvas ${editable ? 'bpmn-canvas--edit' : ''}`}
          style={height ? { height } : undefined}
        />
        {editable && <span className="bpmn-stage__badge">Editing draft</span>}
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
              await navigator.clipboard.writeText(xml);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            className="btn"
            onClick={() => download(`${fileName}.bpmn`, new Blob([xml], { type: 'application/xml' }))}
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
