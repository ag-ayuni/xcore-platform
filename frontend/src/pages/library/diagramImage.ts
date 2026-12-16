/**
 * Images of a BPMN diagram (SVG / PNG) in colour — by element type, as on screen — or classic black and white.
 * Used by the Export menu of the model and by the SOP generator.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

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
      const kind = TASK_KIND[el.businessObject?.$type ?? el.type];
      if (!kind || el.type === 'label') return;
      const cls = `xc-${kind}`;
      if (!canvas.hasMarker(el.id, cls)) {
        canvas.addMarker(el.id, cls);
        added.push([el.id, cls]);
      }
    });
  return () => added.forEach(([id, cls]) => canvas.removeMarker(id, cls));
}

/** The diagram of a bpmn-js instance as SVG, in colour or classic. */
export async function diagramSvg(bpmn: any, colour: boolean): Promise<string> {
  const undo = colour ? addColourMarkers(bpmn) : () => undefined;
  try {
    const { svg } = await bpmn.saveSVG();
    return colour ? colourSvg(svg) : svg;
  } finally {
    undo();
  }
}

export async function svgToPng(svg: string, scale = 2): Promise<Blob> {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not render the diagram as an image.'));
    img.src = url;
  });
  const canvas = document.createElement('canvas');
  canvas.width = img.width * scale;
  canvas.height = img.height * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(url);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png'),
  );
}

/** Render a BPMN model off screen and return its PNG (for documents such as the SOP). */
export async function renderDiagramPng(xml: string, colour: boolean): Promise<Blob> {
  const { default: Viewer } = await import('bpmn-js/lib/NavigatedViewer');
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;width:1600px;height:900px;';
  document.body.appendChild(host);
  const viewer: any = new (Viewer as any)({ container: host });
  try {
    await viewer.importXML(xml);
    return await svgToPng(await diagramSvg(viewer, colour), 2);
  } finally {
    viewer.destroy();
    host.remove();
  }
}

export const blobToDataUrl = (b: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });

/** Save a file the browser received. */
export function saveFile(name: string, content: Blob): void {
  const url = URL.createObjectURL(content);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
