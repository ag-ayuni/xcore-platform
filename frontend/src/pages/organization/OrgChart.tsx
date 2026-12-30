/**
 * The drawing surface of the organization chart: moves the cards, the lines and the view.
 *
 * React decides which cards exist; positions are written straight to the SVG in one animation loop, so cards, lines and view
 * always move together, and a new step starts from wherever the last one had got to.
 */
import {
  forwardRef,
  memo,
  startTransition,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';

import { shown as shownCode } from '@/lib/codes';

import { MiniMap, type MiniMapHandle } from './MiniMap';
import { OrgCard, type Tint } from './OrgCard';
import {
  depthOf,
  LEVEL_NAME,
  linkPath,
  parentKey,
  progressOf,
  SIZE,
  type Layout,
  type Orientation,
  type Placed,
} from './structure';
import { cardId, contents, FONT, forgetWidths } from './text';

export interface View {
  /** a new number asks for a new view, together with the next drawing */
  n: number;
  /** open: the start of the chart, readable; fit: everything; reveal: a card and what is below it */
  kind: 'open' | 'fit' | 'reveal';
  key?: string;
}

export interface OrgChartHandle {
  zoom: (factor: number) => void;
  fit: () => void;
  /** the whole chart as an SVG file with its colours written in */
  picture: (title: string, note: string) => string;
}

interface Props {
  layout: Layout;
  view: View;
  selected: string;
  /** space on the right that is covered by the details */
  covered: number;
  /** part of the height that they cover on a phone, 0–1 */
  below: number;
  total: number;
  /** what the colours say */
  tint: Tint;
  onPick: (key: string) => void;
  onToggle: (key: string) => void;
  onLeave: () => void;
  label: string;
}

interface Spot {
  x: number;
  y: number;
  /** opacity */
  o: number;
}
interface Camera {
  x: number;
  y: number;
  k: number;
}
interface CardMove {
  from: Map<string, Spot>;
  to: Map<string, Spot & { wait?: number }>;
  longest: number;
  t0: number;
  done: () => void;
}
interface ViewMove {
  from: Camera;
  to: Camera;
  time: number;
  t0: number;
}
interface Area {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const MIN = 0.03;
const MAX = 2.2;
const READABLE = 0.55;
/** Where somebody clicks, the names have to be easy to read. */
const CLOSE = 0.72;
/** From this many cards on, only those near the visible part are drawn. */
const MANY = 220;
/** With more than this the cards do not travel to their places, they are there. */
const CROWD = 600;
/** Below this zoom a large chart shows shapes instead of cards: nobody reads a name of three pixels. Back a little later. */
const FAR = 0.3;
const NEAR = 0.34;
/** Below this one the names stand beside the shapes, in a size of their own. */
const SIGNS = 0.16;
/** Part of the chart that always stays on the screen, however far it is dragged. */
const HOLD = 140;
const TIME = 520;

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
/** New cards are solid early and leaving ones until late, so that names never shine through each other. */
const fade = (t: number, to: number) => (to ? Math.min(1, t * 2.5) : Math.max(0, (t - 0.88) / 0.12));
const between = (a: number, b: number, t: number) => a + (b - a) * t;
const limit = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Function codes in the overview: one that would lie over another is left out; its label comes with the pointer. */
function thinSigns(svg: SVGSVGElement | null, k: number): void {
  const taken: [number, number, number][] = [];
  svg?.querySelectorAll<SVGTextElement>('.oc-sign[data-at]').forEach((el) => {
    const [x, y] = el.dataset.at!.split(' ').map((v) => Number(v) * k);
    const right = x + 5 + el.textContent!.length * 7.4;
    const free = !taken.some(([l, r, t]) => Math.abs(t - y) < 10 && x < r && right > l);
    if (free) taken.push([x, right, y]);
    el.style.display = free ? '' : 'none';
  });
}

/** The closest card above `key` that has a place. */
function above<T>(key: string, places: { get: (k: string) => T | undefined }): T | undefined {
  for (let k = parentKey(key); k; k = parentKey(k)) {
    const found = places.get(k);
    if (found) return found;
  }
  return undefined;
}

const OrgChart = forwardRef<OrgChartHandle, Props>(function OrgChart(
  { layout, view, selected, covered, below, total, tint, onPick, onToggle, onLeave, label },
  handle,
) {
  const svg = useRef<SVGSVGElement>(null);
  const world = useRef<SVGGElement>(null);
  const cards = useRef(new Map<string, { el: SVGGElement; item: Placed }>());
  const lines = useRef(new Map<string, { el: SVGPathElement; a: Placed; b: Placed }>());
  const map = useRef<MiniMapHandle>(null);
  const tip = useRef<HTMLDivElement>(null);
  const signed = useRef(0); // the zoom the names of the overview were set for
  const spots = useRef(new Map<string, Spot>());
  const camera = useRef<Camera>({ x: 0, y: 0, k: 0.8 });
  const size = useRef({ w: 0, h: 0 });
  const raf = useRef(0);
  const touched = useRef(false); // the person moved the view: a new window size leaves it alone
  const coveredNow = useRef(covered);
  const belowNow = useRef(below);
  const lastView = useRef(-1);
  const way = useRef<Orientation>(layout.orientation);
  const [hover, setHover] = useState('');
  const [area, setArea] = useState<Area | null>(null);
  const [whole, setWhole] = useState(false);
  const [far, setFar] = useState(false);
  const farNow = useRef(false);
  const [ready, setReady] = useState(false);
  const [fonts, setFonts] = useState(0);

  // cards that leave stay until they have faded into the card above them
  const [shown, setShown] = useState<{ layout: Layout; leaving: Placed[] }>({ layout, leaving: [] });
  if (shown.layout !== layout) {
    const gone = [...shown.layout.items.values()].filter((i) => !layout.items.has(i.node.key));
    setShown({ layout, leaving: gone.length > MANY || layout.items.size > CROWD ? [] : gone });
  }

  const bindCard = useCallback((item: Placed, el: SVGGElement | null) => {
    if (el) cards.current.set(item.node.key, { el, item });
    else cards.current.delete(item.node.key);
  }, []);
  const bindLine = useCallback((a: Placed, b: Placed, el: SVGPathElement | null) => {
    if (el) lines.current.set(b.node.key, { el, a, b });
    else lines.current.delete(b.node.key);
  }, []);

  // ---------------------------------------------------------------------------------------- painting
  const paintCamera = useCallback(() => {
    const { x, y, k } = camera.current;
    world.current?.setAttribute('transform', `translate(${x} ${y}) scale(${k})`);
    svg.current?.setAttribute('data-zoom', k < 0.42 ? 'far' : 'near');
    svg.current?.classList.toggle('has-signs', k < SIGNS);
    if (k < SIGNS && signed.current !== k) {
      signed.current = k;
      svg.current?.style.setProperty('--sign', `${1 / k}px`);
      thinSigns(svg.current, k);
    }
    const { w, h } = size.current;
    map.current?.look(-x / k, -y / k, w / k, h / k);
    const isFar = farNow.current ? k < NEAR : k < FAR;
    if (isFar !== farNow.current) {
      farNow.current = isFar;
      setFar(isFar);
    }
    const back = svg.current?.querySelector('#oc-dots');
    const step = 26 * (k < 0.35 ? 4 : k < 0.7 ? 2 : 1);
    back?.setAttribute('patternTransform', `translate(${x} ${y}) scale(${(k * step) / 26})`);
  }, []);

  const paint = useCallback(() => {
    for (const [key, { el, item }] of cards.current) {
      const s = spots.current.get(key);
      if (!s) continue;
      const scale = 0.86 + 0.14 * s.o;
      const [dx, dy] = [(item.w * (1 - scale)) / 2, (item.h * (1 - scale)) / 2];
      el.setAttribute('transform', `translate(${s.x + dx} ${s.y + dy})${scale < 1 ? ` scale(${scale})` : ''}`);
      el.style.opacity = s.o >= 1 ? '' : String(s.o);
    }
    for (const [key, { el, a, b }] of lines.current) {
      const to = spots.current.get(key);
      const from = spots.current.get(parentKey(key));
      if (!from || !to) continue;
      const { w, h, hang, column, rail } = b;
      el.setAttribute(
        'd',
        linkPath({ x: from.x, y: from.y, w: a.w, h: a.h }, { x: to.x, y: to.y, w, h, hang, column, rail }, way.current),
      );
      el.style.opacity = String(Math.min(from.o, to.o));
    }
    paintCamera();
  }, [paintCamera]);

  /** Which part has to be drawn, for charts with very many cards. */
  const follow = useCallback((...views: Camera[]) => {
    const { w, h } = size.current;
    if (!w) return;
    // from far away nothing needs a place yet: only what will be seen close by counts
    const close = views.filter((c) => c.k >= FAR);
    if (!close.length) return;
    const boxes = close.map((c) => ({ x0: -c.x / c.k, y0: -c.y / c.k, x1: (w - c.x) / c.k, y1: (h - c.y) / c.k }));
    const need = {
      x0: Math.min(...boxes.map((b) => b.x0)),
      y0: Math.min(...boxes.map((b) => b.y0)),
      x1: Math.max(...boxes.map((b) => b.x1)),
      y1: Math.max(...boxes.map((b) => b.y1)),
    };
    const next = (now: Area | null): Area => {
      const wide = now ? now.x1 - now.x0 : 0;
      const enough =
        now &&
        need.x0 >= now.x0 &&
        need.y0 >= now.y0 &&
        need.x1 <= now.x1 &&
        need.y1 <= now.y1 &&
        wide < (need.x1 - need.x0) * 4;
      if (enough) return now;
      const [mx, my] = [(need.x1 - need.x0) * 0.4, (need.y1 - need.y0) * 0.4];
      return { x0: need.x0 - mx, y0: need.y0 - my, x1: need.x1 + mx, y1: need.y1 + my };
    };
    startTransition(() => setArea(next)); // moving goes first, the cards at the edge follow
  }, []);

  /**
   * Two movements that can run together: the cards, and the view. A new one replaces only its own kind, so zooming while cards
   * move never leaves them half way.
   */
  const cardMove = useRef<CardMove | null>(null);
  const viewMove = useRef<ViewMove | null>(null);
  const start = useCallback(() => {
    if (raf.current) return;
    const frame = (now: number) => {
      raf.current = 0;
      const c = cardMove.current;
      if (c) {
        c.t0 ||= now;
        const past = now - c.t0;
        const over = past >= TIME + c.longest;
        for (const [key, s] of c.to) {
          const a = c.from.get(key)!;
          const t = over ? 1 : ease(limit((past - (s.wait ?? 0)) / TIME, 0, 1));
          spots.current.set(key, {
            x: between(a.x, s.x, t),
            y: between(a.y, s.y, t),
            o: between(a.o, s.o, fade(t, s.o)),
          });
        }
        if (over) {
          cardMove.current = null;
          c.done();
        }
      }
      const v = viewMove.current;
      if (v) {
        v.t0 ||= now;
        const t = ease(limit((now - v.t0) / v.time, 0, 1));
        const { from: a, to: b } = v;
        camera.current = { x: between(a.x, b.x, t), y: between(a.y, b.y, t), k: between(a.k, b.k, t) };
        if (t >= 1) viewMove.current = null;
      }
      if (c) paint();
      else paintCamera();
      if (cardMove.current || viewMove.current) raf.current = requestAnimationFrame(frame);
    };
    raf.current = requestAnimationFrame(frame);
  }, [paint, paintCamera]);

  const moveCards = useCallback(
    (to: CardMove['to'], done: () => void) => {
      if (calm() || document.hidden || to.size > CROWD) {
        cardMove.current = null;
        to.forEach((s, k) => spots.current.set(k, { x: s.x, y: s.y, o: s.o }));
        paint();
        return done();
      }
      const longest = Math.max(0, ...[...to.values()].map((s) => s.wait ?? 0));
      const from = new Map([...to.keys()].map((k) => [k, { ...spots.current.get(k)! }]));
      cardMove.current = { from, to, longest, t0: 0, done };
      start();
    },
    [paint, start],
  );
  const moveView = useCallback(
    (to: Camera, time = TIME) => {
      if (calm() || document.hidden || !time) {
        viewMove.current = null;
        camera.current = to;
        return paintCamera();
      }
      viewMove.current = { from: { ...camera.current }, to, time, t0: 0 };
      start();
    },
    [paintCamera, start],
  );
  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    },
    [],
  );

  // ---------------------------------------------------------------------------------------- the view
  const aim = useCallback(
    (kind: View['kind'], key?: string): Camera | null => {
      const { w, h } = size.current;
      if (!w || !h) return null;
      const pad = Math.min(48, w * 0.06);
      const room = Math.max(160, w - coveredNow.current) - 2 * pad;
      const tall = h * (1 - belowNow.current) - 2 * pad;
      const down = layout.orientation === 'down';
      const placeAt = (item: { x: number; y: number; w: number; h: number }, k: number): Camera =>
        down
          ? { k, x: pad + room / 2 - (item.x + item.w / 2) * k, y: pad - item.y * k }
          : { k, x: pad - item.x * k, y: pad + tall / 2 - (item.y + item.h / 2) * k };
      const first = layout.items.values().next().value!;
      const all = Math.min(room / layout.width, tall / layout.height);
      if (kind !== 'reveal') {
        if (kind === 'open' && all < READABLE && layout.items.size <= CROWD) {
          const k = limit(room / layout.width, READABLE, 0.95);
          return placeAt(first, k);
        }
        const k = limit(all, MIN, 1.1);
        return {
          k,
          x: pad + (room - layout.width * k) / 2,
          y: pad + Math.max(0, (tall - layout.height * k) / (down ? 3 : 2)),
        };
      }
      const item = layout.items.get(key ?? '');
      if (!item) return null;
      const box = { x0: item.x, y0: item.y, x1: item.x + item.w, y1: item.y + item.h };
      for (const [k2, i] of layout.items) {
        if (item !== first && !k2.startsWith(`${key}/`)) continue;
        box.x0 = Math.min(box.x0, i.x);
        box.y0 = Math.min(box.y0, i.y);
        box.x1 = Math.max(box.x1, i.x + i.w);
        box.y1 = Math.max(box.y1, i.y + i.h);
      }
      const now = camera.current.k;
      const fits = Math.min(room / (box.x1 - box.x0), tall / (box.y1 - box.y0));
      let k = now < CLOSE ? limit(fits, CLOSE, 0.85) : now;
      if (fits < k) k = Math.max(CLOSE, fits);
      if (fits < k) return placeAt(item, k); // more than one screen: its head at the edge, the rest is a move away
      // no movement when all of it is in view already
      const at = (lo: number, hi: number, cur: number, space: number) => {
        const [a, b] = [lo * k + cur, hi * k + cur];
        return a >= pad - 1 && b <= pad + space + 1 ? cur : cur + pad + space / 2 - (a + b) / 2;
      };
      // keep the card under the pointer where it is while the zoom changes
      const mx = (item.x + item.w / 2) * now + camera.current.x;
      const my = (item.y + item.h / 2) * now + camera.current.y;
      const [cx, cy] =
        k === now
          ? [camera.current.x, camera.current.y]
          : [mx - (item.x + item.w / 2) * k, my - (item.y + item.h / 2) * k];
      return { k, x: at(box.x0, box.x1, cx, room), y: at(box.y0, box.y1, cy, tall) };
    },
    [layout],
  );

  /** The chart cannot be lost: a part of it stays on the screen. */
  const hold = useCallback(
    (c: Camera): Camera => {
      const { w, h } = size.current;
      const [wide, high] = [layout.width * c.k, layout.height * c.k];
      const [mx, my] = [Math.min(HOLD, w / 3), Math.min(HOLD, h / 3)];
      return { k: c.k, x: limit(c.x, mx - wide, w - coveredNow.current - mx), y: limit(c.y, my - high, h - my) };
    },
    [layout],
  );

  useEffect(() => {
    coveredNow.current = covered;
    belowNow.current = below;
  }, [covered, below]);

  // new cards, new places, a new view: one movement
  useLayoutEffect(() => {
    if (!ready) return;
    way.current = layout.orientation;
    coveredNow.current = covered;
    belowNow.current = below;
    const crowd = layout.items.size > CROWD;
    if (crowd) world.current?.animate?.([{ opacity: 0 }, { opacity: 1 }], calm() ? 0 : 260);
    const opening = spots.current.size === 0;
    const to = new Map<string, Spot & { wait?: number }>();
    for (const [key, i] of layout.items) {
      if (!spots.current.has(key)) {
        const up = above(key, spots.current);
        const target = above(key, layout.items);
        spots.current.set(
          key,
          up && target
            ? { x: up.x + (target.w - i.w) / 2, y: up.y + (target.h - i.h) / 2, o: 0 }
            : { x: i.x, y: i.y + 18, o: 0 },
        );
      }
      to.set(key, {
        x: i.x,
        y: i.y,
        o: 1,
        wait: opening ? key.split('/').length * 110 + (key === 'org' ? -110 : 0) : 0,
      });
    }
    for (const i of shown.leaving) {
      const target = above(i.node.key, layout.items);
      const now = spots.current.get(i.node.key);
      if (now)
        to.set(i.node.key, {
          x: target ? target.x + (target.w - i.w) / 2 : now.x,
          y: target ? target.y + (target.h - i.h) / 2 : now.y,
          o: 0,
        });
    }
    for (const key of [...spots.current.keys()]) if (!to.has(key)) spots.current.delete(key);
    const asked = lastView.current !== view.n;
    lastView.current = view.n;
    if (asked) touched.current = false;
    const cam = asked || opening ? aim(opening ? 'open' : view.kind, view.key) : null;
    if (opening && cam) camera.current = { ...cam };
    follow(camera.current, cam ?? camera.current);
    paint(); // the first frame: nothing jumps
    moveCards(to, () => setShown((s) => (s.leaving.length ? { ...s, leaving: [] } : s)));
    if (cam && !opening) moveView(cam);
    // `covered` and `below` are read here and must not start a movement of its own
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, view, ready]);

  // cards that come into the drawing while nothing moves
  useLayoutEffect(() => {
    signed.current = 0;
    paint();
  });

  // ---------------------------------------------------------------------------------------- size and fonts
  const fitAgain = useRef<() => void>(() => undefined);
  useEffect(() => {
    fitAgain.current = () => {
      if (touched.current) return follow(camera.current);
      const cam = aim(view.kind, view.key);
      if (cam) {
        follow(cam);
        moveView(cam, 0);
      }
    };
  }, [aim, follow, moveView, view]);
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const obs = new ResizeObserver(([entry]) => {
      const { width: w, height: h } = entry.contentRect;
      if (!w || !h) return;
      const first = !size.current.w;
      const same = size.current.w === w && size.current.h === h;
      size.current = { w, h };
      if (first) setReady(true);
      else if (!same) fitAgain.current();
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  useEffect(() => {
    let live = true;
    void document.fonts?.ready.then(() => {
      if (!live) return;
      forgetWidths();
      setFonts(1);
    });
    return () => {
      live = false;
    };
  }, []);

  // ---------------------------------------------------------------------------------------- moving by hand
  const zoomAt = useCallback(
    (factor: number, px: number, py: number, time = 0) => {
      const c = camera.current;
      const k = limit(c.k * factor, MIN, MAX);
      const next = hold({ k, x: px - ((px - c.x) / c.k) * k, y: py - ((py - c.y) / c.k) * k });
      touched.current = true;
      follow(next);
      if (time) moveView(next, time);
      else {
        viewMove.current = null;
        camera.current = next;
        paintCamera();
      }
    },
    [follow, hold, moveView, paintCamera],
  );
  const pan = useCallback(
    (dx: number, dy: number) => {
      const c = camera.current;
      viewMove.current = null;
      camera.current = hold({ ...c, x: c.x + dx, y: c.y + dy });
      touched.current = true;
      follow(camera.current);
      paintCamera();
    },
    [follow, hold, paintCamera],
  );
  /** Bring a place of the chart to the middle (from the small map). */
  const goPlace = useCallback(
    (x: number, y: number) => {
      const { w, h } = size.current;
      const { k } = camera.current;
      viewMove.current = null;
      camera.current = hold({ k, x: (w - coveredNow.current) / 2 - x * k, y: h / 2 - y * k });
      touched.current = true;
      follow(camera.current);
      paintCamera();
    },
    [follow, hold, paintCamera],
  );
  /** The card at a point of the screen, also where only its shape is drawn. */
  const cardAt = (e: React.MouseEvent | React.PointerEvent): string | undefined => {
    const el = (e.target as Element).closest<SVGGElement>('[data-key]');
    if (el) return el.dataset.key;
    if (!shapes) return undefined;
    const box = svg.current!.getBoundingClientRect();
    const { x, y, k } = camera.current;
    const [px, py] = [(e.clientX - box.left - x) / k, (e.clientY - box.top - y) / k];
    for (const [key, i] of layout.items) if (px >= i.x && px <= i.x + i.w && py >= i.y && py <= i.y + i.h) return key;
    return undefined;
  };

  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 18 : 1;
      if (e.ctrlKey || e.metaKey) {
        const box = el.getBoundingClientRect();
        zoomAt(Math.exp(-limit(e.deltaY * unit, -60, 60) * 0.009), e.clientX - box.left, e.clientY - box.top);
      } else if (e.shiftKey && !e.deltaX) pan(-e.deltaY * unit, 0);
      else pan(-e.deltaX * unit, -e.deltaY * unit);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [pan, zoomAt]);

  const fit = useCallback(() => {
    const cam = aim('fit');
    if (!cam) return;
    touched.current = false;
    follow(camera.current, cam);
    moveView(cam, 420);
  }, [aim, follow, moveView]);

  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(0);
  const down = (e: React.PointerEvent) => {
    if (e.button > 0) return;
    if (!fingers.current.size) moved.current = 0;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  /** From far away the card under the pointer says its name. */
  const name = (e: React.PointerEvent | null) => {
    const el = tip.current;
    if (!el) return;
    const key = e && e.pointerType === 'mouse' && !e.buttons && shapes ? cardAt(e) : undefined;
    const node = key ? layout.items.get(key)?.node : undefined;
    el.hidden = !node;
    if (!e || !node) return;
    if (el.dataset.of !== key) {
      el.dataset.of = key;
      el.querySelector('b')!.textContent = node.name;
      el.querySelector('span')!.textContent = [
        LEVEL_NAME[node.level][0],
        node.level === 'unit' ? '' : shownCode(node.code),
        node.level === 'process' ? node.processes[0].delivery : contents(node),
      ]
        .filter(Boolean)
        .join(' · ');
    }
    const box = svg.current!.getBoundingClientRect();
    const [x, y] = [e.clientX - box.left, e.clientY - box.top];
    el.style.transform = `translate(${Math.min(x + 14, box.width - 290)}px, ${Math.min(y + 16, box.height - 62)}px)`;
  };
  const move = (e: React.PointerEvent) => {
    const was = fingers.current.get(e.pointerId);
    name(e);
    if (!was) return;
    const at = { x: e.clientX, y: e.clientY };
    if (fingers.current.size === 1) {
      moved.current += Math.abs(at.x - was.x) + Math.abs(at.y - was.y);
      if (moved.current > 5) {
        if (!svg.current!.hasPointerCapture(e.pointerId)) {
          svg.current!.setPointerCapture(e.pointerId);
          svg.current!.classList.add('is-grabbed');
        }
        pan(at.x - was.x, at.y - was.y);
      }
    } else if (fingers.current.size === 2) {
      const other = [...fingers.current].find(([id]) => id !== e.pointerId)![1];
      const box = svg.current!.getBoundingClientRect();
      const before = Math.hypot(was.x - other.x, was.y - other.y) || 1;
      const after = Math.hypot(at.x - other.x, at.y - other.y) || 1;
      moved.current = 99;
      pan((at.x - was.x) / 2, (at.y - was.y) / 2);
      zoomAt(after / before, (at.x + other.x) / 2 - box.left, (at.y + other.y) / 2 - box.top);
    }
    fingers.current.set(e.pointerId, at);
  };
  const up = (e: React.PointerEvent) => {
    fingers.current.delete(e.pointerId);
    svg.current?.classList.remove('is-grabbed');
  };
  const click = (e: React.MouseEvent) => {
    name(null);
    if (moved.current > 5) return; // the end of a move
    const key = cardAt(e);
    if (!key) return onLeave();
    if ((e.target as Element).closest('[data-toggle]')) onToggle(key);
    else onPick(key);
  };

  const keys = (e: React.KeyboardEvent) => {
    const { items } = layout;
    const first = items.keys().next().value ?? '';
    const now = items.get(selected);
    const siblings = now ? [...items.values()].filter((i) => i.parent === now.parent) : [];
    const beside = (d: number) => siblings[siblings.indexOf(now!) + d]?.node.key;
    const child = now?.open ? now.node.children[0]?.key : undefined;
    const inGrid = now && now.columns > 1;
    const lastRow = inGrid && siblings.indexOf(now) + now.columns >= siblings.length;
    const goes: Record<string, () => string | undefined | void> = {
      ArrowDown: () =>
        inGrid
          ? (beside(now.columns) ?? (lastRow ? siblings[siblings.length - 1].node.key : undefined))
          : ((layout.orientation === 'down' && !now?.hang ? child : beside(1)) ?? beside(1) ?? child),
      ArrowUp: () =>
        inGrid
          ? (beside(-now.columns) ?? now.parent)
          : layout.orientation === 'down' && !now?.hang
            ? now?.parent
            : (beside(-1) ?? now?.parent),
      ArrowRight: () =>
        inGrid
          ? beside(1)
          : layout.orientation === 'down' && !now?.hang
            ? beside(1)
            : now && !now.open && now.node.children.length
              ? onToggle(selected)
              : child,
      ArrowLeft: () =>
        inGrid
          ? now.column
            ? beside(-1)
            : now.parent
          : layout.orientation === 'down' && !now?.hang
            ? beside(-1)
            : now?.parent,
      Home: () => first,
      Enter: () => (now?.node.children.length ? onToggle(selected) : undefined),
      ' ': () => (now?.node.children.length ? onToggle(selected) : undefined),
    };
    if (e.key === '+' || e.key === '=') zoomAt(1.25, size.current.w / 2, size.current.h / 2, 180);
    else if (e.key === '-') zoomAt(0.8, size.current.w / 2, size.current.h / 2, 180);
    else if (e.key === '0') fit();
    else if (e.key === 'Escape') onLeave();
    else if (goes[e.key]) {
      const next = now ? goes[e.key]() : first;
      if (next && items.has(next)) onPick(next);
    } else return;
    e.preventDefault();
  };

  // ---------------------------------------------------------------------------------------- picture
  useImperativeHandle(
    handle,
    () => ({
      zoom: (factor) => zoomAt(factor, (size.current.w - coveredNow.current) / 2, size.current.h / 2, 220),
      fit,
      picture: (title, note) => {
        cardMove.current = null;
        for (const [key, i] of layout.items) spots.current.set(key, { x: i.x, y: i.y, o: 1 });
        flushSync(() => {
          setWhole(true);
          setShown({ layout, leaving: [] });
        });
        paint();
        const source = svg.current!;
        const near = source.getAttribute('data-zoom');
        source.setAttribute('data-zoom', 'near');
        const text = drawing(source, layout, title, note);
        source.setAttribute('data-zoom', near ?? 'near');
        setWhole(false);
        return text;
      },
    }),
    [fit, layout, paint, zoomAt],
  );

  // ---------------------------------------------------------------------------------------- what is drawn
  const path = useMemo(() => {
    const out = new Set<string>();
    for (let k = hover || selected; k; k = parentKey(k)) out.add(k);
    return out;
  }, [hover, selected]);

  /** the lower levels first: they come out from behind the card they belong to */
  const sorted = useMemo(
    () =>
      [...shown.leaving, ...shown.layout.items.values()]
        .reverse()
        .sort((a, b) => depthOf(b.node.level) - depthOf(a.node.level)),
    [shown],
  );
  const shapes = far && !whole && sorted.length > MANY;
  const drawn = useMemo(() => {
    if (shapes) {
      const large = sorted.filter((i) => depthOf(i.node.level) <= depthOf('function'));
      return { rows: large.length <= MANY ? large : large.filter((i) => i.node.level !== 'function'), links: [] };
    }
    if (whole || sorted.length <= MANY || !area) return { rows: sorted, links: sorted };
    const inside = (x0: number, y0: number, x1: number, y1: number) =>
      x1 >= area.x0 && x0 <= area.x1 && y1 >= area.y0 && y0 <= area.y1;
    return {
      rows: sorted.filter((i) => inside(i.x, i.y, i.x + i.w, i.y + i.h)),
      links: sorted.filter((i) => {
        const a = shown.layout.items.get(i.parent);
        return (
          a &&
          inside(Math.min(a.x, i.x), Math.min(a.y, i.y), Math.max(a.x + a.w, i.x + i.w), Math.max(a.y + a.h, i.y + i.h))
        );
      }),
    };
  }, [sorted, shown, whole, area, shapes]);
  const crowd = layout.items.size > MANY;
  const pickedItem = shapes ? layout.items.get(selected) : undefined;

  const root = shown.layout.items.keys().next().value ?? '';
  const base = root === 'org' ? 0 : root.split('/').length;
  return (
    <>
      <svg
        ref={svg}
        className="oc"
        role="tree"
        tabIndex={0}
        aria-label={label}
        aria-activedescendant={selected ? cardId(selected) : undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onClick={click}
        onKeyDown={keys}
        onPointerOver={(e) =>
          e.pointerType === 'mouse' &&
          setHover((e.target as Element).closest<SVGGElement>('[data-key]')?.dataset.key ?? '')
        }
        onPointerLeave={() => {
          setHover('');
          name(null);
        }}
      >
        <defs>
          <linearGradient id="oc-org" x1="0" y1="0" x2="1" y2="1">
            <stop className="oc-stop-org-a" offset="0" />
            <stop className="oc-stop-org-b" offset="1" />
          </linearGradient>
          <linearGradient id="oc-unit" x1="0" y1="0" x2="1" y2="1">
            <stop className="oc-stop-unit-a" offset="0" />
            <stop className="oc-stop-unit-b" offset="1" />
          </linearGradient>
          <clipPath id="oc-clip-org">
            <rect width={SIZE.org[0]} height={SIZE.org[1]} rx={18} />
          </clipPath>
          <clipPath id="oc-clip-unit">
            <rect width={SIZE.unit[0]} height={SIZE.unit[1]} rx={16} />
          </clipPath>
          <pattern id="oc-dots" width={26} height={26} patternUnits="userSpaceOnUse">
            <circle className="oc-dots" cx={13} cy={13} r={1.1} />
          </pattern>
        </defs>
        <rect className="oc-back" width="100%" height="100%" fill="url(#oc-dots)" />
        <g ref={world} data-fonts={fonts}>
          <g className="oc-lines" aria-hidden="true">
            {drawn.links.map((i) => {
              const a = shown.layout.items.get(i.parent) ?? shown.leaving.find((l) => l.node.key === i.parent);
              return a ? <Line key={i.node.key} a={a} b={i} on={path.has(i.node.key)} bind={bindLine} /> : null;
            })}
            {shapes && <Shapes layout={shown.layout} tint={tint} />}
          </g>
          {drawn.rows.map((i) => (
            <OrgCard
              key={i.node.key}
              item={i}
              orientation={shown.layout.orientation}
              selected={selected === i.node.key}
              onPath={path.has(i.node.key)}
              share={total ? i.node.processes.length / total : 0}
              depth={i.node.key === 'org' ? 1 : i.node.key.split('/').length - base + 2}
              tint={tint}
              far={shapes}
              bind={bindCard}
            />
          ))}
          {shapes && (
            <g className="oc-signs" aria-hidden="true">
              {drawn.rows.map((i) =>
                i.node.level === 'unit' ? (
                  <text key={i.node.key} className="oc-sign oc-sign--unit" x={i.x} y={i.y} dy="-0.45em">
                    {i.node.name}
                  </text>
                ) : i.node.level === 'function' ? (
                  <text
                    key={i.node.key}
                    className="oc-sign"
                    data-at={`${i.x + i.w} ${i.y}`}
                    x={i.x + i.w}
                    y={i.y + i.h / 2}
                    dx="0.35em"
                    dy="0.35em"
                  >
                    {shownCode(i.node.code)}
                  </text>
                ) : null,
              )}
            </g>
          )}
          {pickedItem && (
            <rect
              className="oc-found"
              x={pickedItem.x - 14}
              y={pickedItem.y - 14}
              width={pickedItem.w + 28}
              height={pickedItem.h + 28}
              rx={26}
            />
          )}
        </g>
      </svg>
      {crowd && <MiniMap ref={map} layout={layout} onGo={goPlace} />}
      <div ref={tip} className="org-tip" role="presentation" hidden>
        <b />
        <span />
      </div>
    </>
  );
});
export default OrgChart;

/** The line from a card to the card above it. */
const Line = memo(function Line({
  a,
  b,
  on,
  bind,
}: {
  a: Placed;
  b: Placed;
  on: boolean;
  bind: (a: Placed, b: Placed, el: SVGPathElement | null) => void;
}) {
  return (
    <path
      ref={(el) => {
        bind(a, b, el);
      }}
      className={`oc-line ${on ? 'is-path' : ''}`}
    />
  );
});

/**
 * A large chart from far away: all small cards of one colour are one path. Thousands of cards cost the browser as much as ten.
 */
const Shapes = memo(function Shapes({ layout, tint }: { layout: Layout; tint: Tint }) {
  const { paths, links } = useMemo(() => {
    const paths: Record<string, string> = {};
    let links = '';
    for (const i of layout.items.values()) {
      const { level, processes } = i.node;
      const a = layout.items.get(i.parent);
      if (a && level !== 'process') links += linkPath(a, i, layout.orientation);
      if (level !== 'sub' && level !== 'process' && level !== 'function') continue;
      const p = processes[0];
      const kind =
        level !== 'process'
          ? level
          : tint === 'model'
            ? progressOf(p)
            : p.delivery === 'Offshore'
              ? 'off'
              : p.delivery
                ? 'on'
                : 'none';
      paths[kind] = `${paths[kind] ?? ''}M${i.x} ${i.y}h${i.w}v${i.h}h${-i.w}z`;
    }
    return { paths, links };
  }, [layout, tint]);
  return (
    <>
      <path className="oc-line oc-line--far" d={links} />
      {Object.entries(paths).map(([kind, d]) => (
        <path key={kind} className={`oc-shape oc-shape--${kind}`} d={d} />
      ))}
    </>
  );
});

// ------------------------------------------------------------------------------------------------ export
const WRITTEN = [
  'fill',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'opacity',
  'font-size',
  'font-weight',
  'letter-spacing',
  'text-anchor',
  'stop-color',
  'display',
];

/** The chart as a file of its own: the colours of the theme are written into every shape. */
function drawing(source: SVGSVGElement, layout: Layout, title: string, note: string): string {
  const copy = source.cloneNode(true) as SVGSVGElement;
  const from = [...source.querySelectorAll('*')];
  // the same kind of shape in the same kind of card looks the same: its style is read once
  const known = new Map<string, [string, string][] | null>();
  const styleOf = (el: Element) => {
    const card = el.closest('[data-key]');
    const id = [
      el.tagName,
      el.getAttribute('class'),
      el.getAttribute('font-size'),
      el.parentElement?.getAttribute('class'),
      el.parentElement?.getAttribute('font-size'),
      card?.getAttribute('class'),
      el.id,
    ].join('|');
    let style = known.get(id);
    if (style === undefined) {
      const css = getComputedStyle(el);
      style =
        css.display === 'none' || el.closest('.oc-knob.is-open')
          ? null
          : WRITTEN.flatMap((name): [string, string][] => {
              const v = css.getPropertyValue(name);
              return v && v !== 'normal' && (v !== 'none' || name === 'fill') ? [[name, v.replace(/"/g, "'")]] : [];
            });
      known.set(id, style);
    }
    return style;
  };
  [...copy.querySelectorAll('*')].forEach((el, i) => {
    const style = styleOf(from[i]);
    if (!style) return el.setAttribute('data-out', '1');
    for (const [name, v] of style) el.setAttribute(name, v);
    if (el.tagName === 'text' || el.tagName === 'tspan') el.setAttribute('font-family', FONT.replace(/"/g, "'"));
    for (const a of [
      'class',
      'style',
      'id',
      'role',
      'data-key',
      'aria-label',
      'aria-level',
      'aria-selected',
      'aria-expanded',
    ])
      if (a !== 'id' || !/^oc-(org|unit|clip-org|clip-unit)$/.test(el.id)) el.removeAttribute(a);
  });
  copy.querySelectorAll('[data-out], pattern').forEach((el) => el.remove());
  copy.querySelectorAll('rect[width="100%"]').forEach((el) => el.remove());
  const page = getComputedStyle(source);
  const [pad, head] = [48, 74];
  const [w, h] = [
    Math.max(layout.width + 2 * pad, 620, note.length * 7 + 2 * pad, title.length * 14 + 2 * pad),
    layout.height + 2 * pad + head,
  ];
  const g = copy.querySelector(':scope > g')!;
  g.setAttribute('transform', `translate(${(w - layout.width) / 2} ${pad + head})`);
  for (const a of ['class', 'role', 'tabindex', 'aria-label', 'aria-activedescendant', 'data-zoom', 'style'])
    copy.removeAttribute(a);
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', String(Math.ceil(w)));
  copy.setAttribute('height', String(Math.ceil(h)));
  copy.setAttribute('viewBox', `0 0 ${Math.ceil(w)} ${Math.ceil(h)}`);
  const make = (tag: string, attrs: Record<string, string | number>, text = '') => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
    el.textContent = text;
    return el;
  };
  const font = FONT.replace(/"/g, "'");
  const ink = page.getPropertyValue('--text').trim();
  g.before(
    make('rect', { width: '100%', height: '100%', fill: page.getPropertyValue('--bg').trim() }),
    make('text', { x: pad, y: 52, fill: ink, 'font-size': 24, 'font-weight': 700, 'font-family': font }, title),
    make(
      'text',
      { x: pad, y: 76, fill: page.getPropertyValue('--muted').trim(), 'font-size': 13, 'font-family': font },
      note,
    ),
  );
  return new XMLSerializer().serializeToString(copy);
}
