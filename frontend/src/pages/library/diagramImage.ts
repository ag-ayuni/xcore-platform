/**
 * Images of a BPMN diagram (SVG / PNG) in colour — by element type, as on screen — or classic black and white.
 * Used by the Export menu of the model and by the SOP generator.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

import { drawFrames } from './activityFrames';

/** BPMN element type → colour class (xc-…) */
export const TASK_KIND: Record<string, string> = {
  'bpmn:UserTask': 'user',
  'bpmn:ServiceTask': 'service',
  'bpmn:ScriptTask': 'service',
  'bpmn:BusinessRuleTask': 'service',
  'bpmn:ManualTask': 'manual',
  'bpmn:Task': 'task',
  'bpmn:SendTask': 'task',
  'bpmn:ReceiveTask': 'task',
  'bpmn:SubProcess': 'sub',
  'bpmn:CallActivity': 'sub',
  'bpmn:StartEvent': 'start',
  'bpmn:EndEvent': 'end',
  'bpmn:ExclusiveGateway': 'gateway',
  'bpmn:ParallelGateway': 'gateway',
  'bpmn:InclusiveGateway': 'gateway',
};
/** Colour class of an element; an activity drawn as a sub-process keeps the colour of its own type. */
export function kindOf(el: any): string | undefined {
  const bo = el.businessObject;
  const own = bo?.extensionElements?.values?.find((v: any) => v.$type === 'hub:activity')?.taskType;
  const type = own ? `bpmn:${own.charAt(0).toUpperCase()}${own.slice(1)}` : (bo?.$type ?? el.type);
  return TASK_KIND[type];
}
export const COLOUR_KINDS = ['user', 'service', 'manual', 'task', 'sub', 'start', 'end', 'gateway'];

/** The colours of the "Colour by type" view, as a stylesheet that travels inside the exported SVG. */
const COLOUR_CSS = `
.djs-element.xc-user .djs-visual > rect { fill: #e0f2fe !important; stroke: #0369a1 !important; }
.djs-element.xc-service .djs-visual > rect { fill: #dcfce7 !important; stroke: #15803d !important; }
.djs-element.xc-manual .djs-visual > rect { fill: #fef3c7 !important; stroke: #b45309 !important; }
.djs-element.xc-task .djs-visual > rect { fill: #f1f5f9 !important; stroke: #475569 !important; }
.djs-element.xc-sub .djs-visual > rect { fill: #f5f3ff !important; fill-opacity: 0.55 !important; stroke: #7c3aed !important; }
.djs-element.xc-gateway .djs-visual > polygon { fill: #fff7ed !important; stroke: #c2410c !important; }
.djs-element.xc-start .djs-visual > circle { fill: #dcfce7 !important; stroke: #15803d !important; }
.djs-element.xc-end .djs-visual > circle { fill: #fee2e2 !important; stroke: #b91c1c !important; }
`;

/** Put the colour stylesheet inside an SVG exported from bpmn-js (shapes carry the xc-… marker classes). */
export function colourSvg(svg: string): string {
  const at = svg.indexOf('>', svg.indexOf('<svg'));
  if (at < 0) return svg;
  return `${svg.slice(0, at + 1)}<style type="text/css"><![CDATA[${COLOUR_CSS}]]></style>${svg.slice(at + 1)}`;
}

/** Add the colour marker of every element to a bpmn-js canvas; returns a function that takes them away again. */
export function addColourMarkers(bpmn: any): () => void {
  const canvas = bpmn.get('canvas');
  const added: [string, string][] = [];
  bpmn
    .get('elementRegistry')
    .getAll()
    .forEach((el: any) => {
      const kind = kindOf(el);
      if (!kind || el.type === 'label') return;
      const cls = `xc-${kind}`;
      if (!canvas.hasMarker(el.id, cls)) {
        canvas.addMarker(el.id, cls);
        added.push([el.id, cls]);
      }
    });
  return () => added.forEach(([id, cls]) => canvas.removeMarker(id, cls));
}

/** True for the L5 task lists v3.10 drew under each activity (text annotations L5-… and their links L5A-…). */
export const isTaskList = (id: string | undefined) => !!id && /^L5A?-/.test(id);

/** The image without the L5 task lists (approved models of v3.10 have them inside). */
export function withoutTaskLists(svg: string): string {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  doc.querySelectorAll('[data-element-id]').forEach((el) => {
    if (isTaskList(el.getAttribute('data-element-id') ?? '')) (el.closest('.djs-group') ?? el).remove();
  });
  return new XMLSerializer().serializeToString(doc);
}

/** The diagram on screen of a bpmn-js instance as SVG, in colour or classic. */
export async function diagramSvg(bpmn: any, colour: boolean): Promise<string> {
  const undo = colour ? addColourMarkers(bpmn) : () => undefined;
  try {
    const { svg: raw } = await bpmn.saveSVG();
    const svg = withoutTaskLists(raw);
    return colour ? colourSvg(svg) : svg;
  } finally {
    undo();
  }
}

/** Browsers refuse canvases beyond about 16,000 pixels a side: a very long flow gets a smaller scale instead. */
const MAX_SIDE = 16000;
const MAX_AREA = 120_000_000;

export async function svgToPng(svg: string, wanted = 2): Promise<Blob> {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Could not render the diagram as an image.'));
      img.src = url;
    });
    const scale = Math.min(
      wanted,
      MAX_SIDE / Math.max(img.width, img.height),
      Math.sqrt(MAX_AREA / (img.width * img.height)),
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png'),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A diagram drawn off screen: its SVG, the part of the plane it covers, and where its shapes stand. */
interface Drawing {
  svg: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** left and right side of every step, event and document */
  spans: [number, number][];
  /** the same of the names written beside events, gateways and arrows */
  labels: [number, number][];
  /** right side of the pool and swimlane names, 0 without pools */
  names: number;
  /** partners drawn as an empty band, whose name stands in the middle of the whole diagram */
  partners: { y: number; height: number; name: string; from: number; to: number }[];
}

/**
 * Draw the main diagram of a model off screen (never the one of an opened activity). With ``frames`` the tasks of an L5 view
 * stand in the frame of their activity.
 */
export async function drawModel(xml: string, colour: boolean, frames = colour): Promise<Drawing> {
  const { default: Viewer } = await import('bpmn-js/lib/NavigatedViewer');
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;width:1600px;height:900px;';
  document.body.appendChild(host);
  const viewer: any = new (Viewer as any)({ container: host });
  try {
    await viewer.importXML(xml);
    if (frames) drawFrames(viewer);
    const svg = await diagramSvg(viewer, colour);
    const [x, y, width, height] = (/viewBox="([^"]+)"/.exec(svg)?.[1] ?? '0 0 1600 900').split(/[ ,]+/).map(Number);
    const root = viewer.get('canvas').getRootElement();
    const spans: [number, number][] = [];
    const labels: [number, number][] = [];
    let names = 0;
    const partners: Drawing['partners'] = [];
    viewer
      .get('elementRegistry')
      .getAll()
      .forEach((el: any) => {
        if (el.waypoints || !el.parent) return;
        let top = el;
        while (top.parent) top = top.parent;
        if (top !== root) return;
        if (el.type === 'label' || el.labelTarget) labels.push([el.x - 4, el.x + el.width + 4]);
        else if (el.type === 'bpmn:Participant' && !el.businessObject?.processRef) {
          const name = String(el.businessObject?.name ?? '');
          const mid = el.x + el.width / 2;
          const half = name.length * 3.6 + 10;
          labels.push([mid - half, mid + half]);
          partners.push({ y: el.y, height: el.height, name, from: mid - half, to: mid + half });
        } else if (el.type === 'bpmn:Participant' || el.type === 'bpmn:Lane')
          names = Math.max(names, el.x + 38); // two lines of a name
        else if (!el.isFrame && el.type !== 'bpmn:Group') spans.push([el.x - 8, el.x + el.width + 8]);
      });
    // never into the first step or its name
    const first = Math.min(...spans.map(([l]) => l), ...labels.map(([l]) => l));
    if (names) names = Math.max(names - 17, Math.min(names, first));
    return { svg, x, y, width, height, spans, labels, names, partners };
  } finally {
    viewer.destroy();
    host.remove();
  }
}

/** A part of a drawing as a nested SVG at a place of its own. */
function windowOf(d: Drawing, from: number, width: number, atX: number, atY: number): string {
  const at = d.svg.indexOf('>', d.svg.indexOf('<svg'));
  const inside = d.svg.slice(at + 1, d.svg.lastIndexOf('</svg>'));
  return `<svg x="${atX}" y="${atY}" width="${width}" height="${d.height}" viewBox="${from} ${d.y} ${width} ${d.height}" overflow="hidden">${inside}</svg>`;
}

const escapeXml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const page = (width: number, height: number, inside: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" version="1.1">${inside}</svg>`;

/** Several diagrams under each other in one image, each under its title. */
export function stackSvg(parts: { title: string; drawing: Drawing }[]): string {
  const width = Math.max(...parts.map((p) => p.drawing.width)) + 40;
  let y = 20;
  let inside = '';
  for (const { title, drawing } of parts) {
    inside += `<text x="20" y="${y + 20}" font-family="Arial, sans-serif" font-size="20" font-weight="bold" fill="#0b3b5c">${title}</text>`;
    inside += windowOf(drawing, drawing.x, drawing.width, 20, y + 36);
    y += 36 + drawing.height + 34;
  }
  return page(width, y, inside);
}

const SHEET = 1500;

/**
 * The diagram as images for landscape pages. One that is too long to be read on a page is cut into parts, between
 * the steps; every part repeats the names of the pool and the swimlanes, and as many as fit share a page.
 */
export async function diagramSheets(xml: string, colour: boolean): Promise<Blob[]> {
  const d = await drawModel(xml, colour);
  if (d.width <= SHEET * 1.35) return [await svgToPng(d.svg, 2)];
  const names = d.names ? d.names - d.x : 0;
  const end = d.x + d.width;
  const clear = (x: number, boxes: [number, number][]) => !boxes.some(([l, r]) => l < x && x < r);
  const cuts = [d.x];
  while (end - cuts[cuts.length - 1] > SHEET) {
    const from = cuts[cuts.length - 1];
    const most = from + SHEET - (cuts.length > 1 ? names : 0);
    // between the steps and clear of every name; at least between the steps; else wherever the page ends
    const find = (boxes: [number, number][]) => {
      for (let x = most; x > from + SHEET / 2; x -= 4) if (clear(x, boxes)) return x;
      return null;
    };
    cuts.push(find([...d.spans, ...d.labels]) ?? find(d.spans) ?? most);
  }
  cuts.push(end);
  const strips = cuts.slice(0, -1).map((from, i) => ({ from, width: cuts[i + 1] - from, head: i > 0 ? names : 0 }));
  const gap = 36;
  const perPage = Math.max(1, Math.floor((SHEET * 0.78 + gap) / (d.height + gap)));
  const sheets: Blob[] = [];
  for (let i = 0; i < strips.length; i += perPage) {
    const rows = strips.slice(i, i + perPage);
    const inside = rows
      .map((s, k) => {
        const y = k * (d.height + gap);
        // a partner whose name stands on another part is named here as well
        const named = d.partners
          .filter((p) => p.name && !(p.from >= s.from && p.to <= s.from + s.width))
          .map(
            (p) =>
              `<text x="${s.head + 60}" y="${y + p.y - d.y + p.height / 2 + 4}" font-family="Arial, sans-serif" font-size="12">${escapeXml(p.name)}</text>`,
          )
          .join('');
        return (s.head ? windowOf(d, d.x, s.head, 0, y) : '') + windowOf(d, s.from, s.width, s.head, y) + named;
      })
      .join('');
    sheets.push(await svgToPng(page(SHEET + 4, rows.length * (d.height + gap) - gap, inside), 1.8));
  }
  return sheets;
}
