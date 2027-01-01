import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { deleteElements, moveElement, setParam, setValue, setViewport } from '../model/actions';
import { cscoreValue, elementLabel, elementTitle, layoutElements, plural, routedSet, teamLabel } from '../model/model';
import type { Element, Op } from '../model/types';
import { cscorePartAt, drawLayout, elementBox, measureContext } from '../render/renderer';
import type { Box, Env } from '../render/renderer';
import { NumberInput, useEditor } from './common';
import { ResetView } from './icons';

const SNAP_PX = 6;   // screen pixels
const ZOOM_MIN = 0.3;
const ZOOM_MAX = 4;
const KEEP = 0.05;   // this much of the scoreboard always stays on screen
type Bg = 'black' | 'white' | 'checkers';
interface View { z: number; x: number; y: number }

interface Drag {
  kind: 'move' | 'resize';
  id: string;
  startX: number;
  startY: number;
  ex: number;
  ey: number;
  box: Box;
  handle?: string;
  moved: boolean;
  wasSelected: boolean;
  // the other selected elements moving with it, where they started
  others: { id: string; x: number; y: number }[];
}

function isImageLike(s: ReturnType<typeof useEditor>['s'], e: Element): boolean {
  if (e.kind === 'image') return true;
  const f = e.fieldId ? s.fields.byId[e.fieldId] : null;
  return !!f && f.type === 'image';
}

export function Viewport(props: { env: Env; version: number }) {
  const ctx = useEditor();
  const { s, apply, layoutId } = ctx;
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [stage, setStage] = useState({ w: 800, h: 500 });
  const [bg, setBg] = useState<Bg>(() => {
    try {
      return (localStorage.getItem('fafsb-bg') as Bg) || 'checkers';
    } catch (e) {
      return 'checkers';
    }
  });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [guides, setGuides] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] });
  const [hover, setHover] = useState<string | null>(null);
  // null: the default view, fitted to the space; a zoom or pan makes it the user's
  const [userView, setUserView] = useState<View | null>(null);
  const pan = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null);

  const vw = s.viewport.w;
  const vh = s.viewport.h;
  const fit: View = { z: Math.max(ZOOM_MIN, Math.min(1, (stage.w - 80) / vw, (stage.h - 40) / vh)), x: 40, y: 6 };
  const view = userView ? clampView(userView) : fit;
  const scale = view.z;
  const dpr = window.devicePixelRatio || 1;

  // at least 5 percent of the scoreboard stays in sight
  function clampView(v: View): View {
    const w = vw * v.z;
    const h = vh * v.z;
    return {
      z: v.z,
      x: Math.min(stage.w - w * KEEP, Math.max(-w * (1 - KEEP), v.x)),
      y: Math.min(stage.h - h * KEEP, Math.max(-h * (1 - KEEP), v.y)),
    };
  }
  const layout = s.layouts.byId[layoutId];
  const elements = layout ? layoutElements(layout) : [];   // top first

  // keep the canvas fitted to the space it has
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStage({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setStage({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // the canvas covers the whole stage; the scoreboard is drawn where the view puts it
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const w = Math.max(1, Math.round(stage.w * dpr));
    const h = Math.max(1, Math.round(stage.h * dpr));
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    drawLayout(c, s, layoutId, props.env, scale * dpr, view.x * dpr, view.y * dpr);
  });

  // mouse wheel over the stage zooms around the pointer (not over panels: they sit above it)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    function wheel(ev: WheelEvent) {
      ev.preventDefault();
      const r = el!.getBoundingClientRect();
      const px = ev.clientX - r.left;
      const py = ev.clientY - r.top;
      const cur = view;
      const z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, cur.z * Math.exp(-ev.deltaY * 0.0015)));
      const k = z / cur.z;
      setUserView(clampView({ z, x: px - (px - cur.x) * k, y: py - (py - cur.y) * k }));
    }
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  // right mouse button held over the stage moves the view; a right click
  // without moving, on a CScore round, shows its next variant
  function stageDown(ev: React.PointerEvent) {
    if (ev.button === 2) {
      ev.preventDefault();
      pan.current = { x: ev.clientX, y: ev.clientY, vx: view.x, vy: view.y, moved: false };
      (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
      return;
    }
    // a left click on the empty space around the scoreboard deselects
    if (ev.button === 0 && !(ev.target as HTMLElement).closest('.viewport-hit')) ctx.select(null);
  }
  function stageMove(ev: React.PointerEvent) {
    const p = pan.current;
    if (!p) return;
    if (!p.moved && Math.abs(ev.clientX - p.x) < 4 && Math.abs(ev.clientY - p.y) < 4) return;
    p.moved = true;
    setUserView(clampView({ z: view.z, x: p.vx + ev.clientX - p.x, y: p.vy + ev.clientY - p.y }));
  }
  function stageUp(ev: React.PointerEvent) {
    const p = pan.current;
    pan.current = null;
    if (p && !p.moved && ev.button === 2) cycleVariant(boardPoint(ev), ev.shiftKey ? -1 : 1);
  }

  // The round under the pointer takes the next variant (shift: the one
  // before), in the score set shown in that team, as if typed in its score
  // set: the stream shows it with the next push.
  function cycleVariant(pt: { x: number; y: number }, step: number) {
    for (const e of elements) {
      if (e.hidden) continue;
      const i = cscorePartAt(s, layout, e, props.env, pt.x, pt.y);
      if (i < 0) continue;
      const f = s.fields.byId[e.fieldId || ''];
      const set = routedSet(s, e.teamId);
      const team = e.teamId ? s.teams.byId[e.teamId] : undefined;
      if (!set) {
        ctx.toast('No score set is routed to ' + (team ? teamLabel(team) : 'this team') + ' yet', true);
        return;
      }
      const n = f.variants || 2;
      const values = cscoreValue(s, e, f);
      values[i] = (((values[i] + step) % n) + n) % n;
      apply(setValue(set.id, f.id, values));
      return;
    }
  }

  const boxes = useMemo(() => {
    const g = measureContext();
    const out: Record<string, Box> = {};
    for (const e of elements) out[e.id] = elementBox(g, s, layout, e, props.env);
    return out;
    // the version changes with every state change and every loaded image or font
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, layoutId, props.version]);

  function boardPoint(ev: { clientX: number; clientY: number }) {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: (ev.clientX - r.left - view.x) / scale, y: (ev.clientY - r.top - view.y) / scale };
  }

  function hit(x: number, y: number): Element | null {
    for (const e of elements) {
      if (e.hidden) continue;
      const b = boxes[e.id];
      if (b && x >= b.x - 2 && x <= b.x + b.w + 2 && y >= b.y - 2 && y <= b.y + b.h + 2) return e;
    }
    return null;
  }

  // Alignment lines of the other elements and the scoreboard itself.
  function snapTargets(except: string[]) {
    const xs = [0, vw / 2, vw];
    const ys = [0, vh / 2, vh];
    for (const e of elements) {
      if (except.indexOf(e.id) >= 0 || e.hidden) continue;
      const b = boxes[e.id];
      if (!b) continue;
      xs.push(b.x, b.x + b.w / 2, b.x + b.w, e.x);
      ys.push(b.y, b.y + b.h / 2, b.y + b.h);
    }
    return { xs, ys };
  }

  // The nearest alignment line within reach, as the shift that lands on it.
  function snap(values: number[], targets: number[]): { delta: number; at: number | null } {
    let best = SNAP_PX / scale;
    let delta = 0;
    let at: number | null = null;
    for (const v of values) {
      for (const target of targets) {
        const d = target - v;
        if (Math.abs(d) <= best) {
          best = Math.abs(d);
          delta = d;
          at = target;
        }
      }
    }
    return { delta, at };
  }

  function down(ev: React.PointerEvent) {
    if (ev.button !== 0) return;
    const p = boardPoint(ev);
    const target = (ev.target as HTMLElement).dataset.handle;
    const sel = ctx.selected ? elements.find((e) => e.id === ctx.selected) : null;
    if (target && sel) {
      setDrag({ kind: 'resize', id: sel.id, startX: p.x, startY: p.y, ex: sel.x, ey: sel.y, box: boxes[sel.id], handle: target, moved: false, wasSelected: true, others: [] });
      (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
      return;
    }
    const e = hit(p.x, p.y);
    // shift click: into the selection or out of it, no details
    if (ev.shiftKey) {
      if (e) ctx.toggleSelect(e.id);
      return;
    }
    if (!e) {
      ctx.select(null);
      return;
    }
    const inGroup = ctx.selection.indexOf(e.id) >= 0 && ctx.selection.length > 1;
    const wasSelected = ctx.selection.length === 1 && ctx.selected === e.id;
    // pressing one of several selected elements moves them all
    if (!inGroup) ctx.select(e.id);
    const others = inGroup
      ? ctx.selection.filter((id) => id !== e.id && layout && layout.elements[id]).map((id) => ({ id, x: layout!.elements[id].x, y: layout!.elements[id].y }))
      : [];
    setDrag({ kind: 'move', id: e.id, startX: p.x, startY: p.y, ex: e.x, ey: e.y, box: boxes[e.id], moved: false, wasSelected, others });
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
  }

  function move(ev: React.PointerEvent) {
    const p = boardPoint(ev);
    if (!drag) {
      const e = hit(p.x, p.y);
      setHover(e ? e.id : null);
      return;
    }
    const e = layout && layout.elements[drag.id];
    if (!e) return;
    const dx = p.x - drag.startX;
    const dy = p.y - drag.startY;
    if (!drag.moved && Math.abs(dx) * scale < 3 && Math.abs(dy) * scale < 3) return;
    if (!drag.moved) setDrag({ ...drag, moved: true });
    if (drag.kind === 'move') {
      const b = drag.box;
      const { xs, ys } = snapTargets([e.id].concat(drag.others.map((o) => o.id)));
      const nx = b.x + dx;
      const ny = b.y + dy;
      const sx = ev.altKey ? { delta: 0, at: null } : snap([nx, nx + b.w / 2, nx + b.w, drag.ex + dx], xs);
      const sy = ev.altKey ? { delta: 0, at: null } : snap([ny, ny + b.h / 2, ny + b.h], ys);
      setGuides({ x: sx.at === null ? [] : [sx.at], y: sy.at === null ? [] : [sy.at] });
      const mx = dx + sx.delta;
      const my = dy + sy.delta;
      let ops: Op[] = moveElement(layoutId, e.id, drag.ex + mx, drag.ey + my);
      for (const o of drag.others) ops = ops.concat(moveElement(layoutId, o.id, o.x + mx, o.y + my));
      apply(ops);
    } else {
      resize(e, dx, dy);
    }
  }

  // Corners and edges scale the image box; the ratio stays, so nothing is distorted.
  function resize(e: Element, dx: number, dy: number) {
    const b = drag!.box;
    const h = drag!.handle || 'se';
    const ratio = b.w / Math.max(1, b.h);
    let w = b.w;
    if (h.indexOf('e') >= 0) w = b.w + dx;
    else if (h.indexOf('w') >= 0) w = b.w - dx;
    let hh = w / ratio;
    if (h === 'n' || h === 's') {
      hh = h === 's' ? b.h + dy : b.h - dy;
      w = hh * ratio;
    }
    if (h.length === 2) {
      // a corner follows whichever way the mouse went further
      const hy = h.indexOf('s') >= 0 ? b.h + dy : b.h - dy;
      if (Math.abs(hy - b.h) * ratio > Math.abs(w - b.w)) {
        hh = hy;
        w = hh * ratio;
      }
    }
    w = Math.max(4, Math.round(w));
    hh = Math.max(4, Math.round(w / ratio));
    const x = h.indexOf('w') >= 0 ? b.x + b.w - w : (h === 'n' || h === 's' ? b.x + (b.w - w) / 2 : b.x);
    const y = h.indexOf('n') >= 0 ? b.y + b.h - hh : (h === 'e' || h === 'w' ? b.y + (b.h - hh) / 2 : b.y);
    apply(moveElement(layoutId, e.id, x, y).concat(setParam(s, layoutId, e, 'box', { w, h: hh })));
  }

  // a click (no drag): opens the element's details, or, on the selected element,
  // deselects it and closes them; on one of several selected, selects only it
  function up() {
    if (drag && !drag.moved && drag.kind === 'move') {
      if (drag.wasSelected || drag.others.length) ctx.toggleElement(drag.id);
      else ctx.openDetails(drag.id);
    }
    setDrag(null);
    setGuides({ x: [], y: [] });
  }

  // arrow keys nudge the selected elements, Delete removes them
  useEffect(() => {
    function key(ev: KeyboardEvent) {
      const t = ev.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      const els = layout ? ctx.selection.map((id) => layout.elements[id]).filter(Boolean) : [];
      if (!els.length) return;
      const step = ev.shiftKey ? 10 : 1;
      const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (d[ev.key]) {
        ev.preventDefault();
        let ops: Op[] = [];
        for (const e of els) ops = ops.concat(moveElement(layoutId, e.id, e.x + d[ev.key][0], e.y + d[ev.key][1]));
        apply(ops);
      } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
        ev.preventDefault();
        const what = els.length === 1 ? elementLabel(s, els[0]) : plural(els.length, 'element', 'elements');
        ctx.confirm(<>Delete {what} from this layout? The fields and their score data stay.</>, () => {
          apply(deleteElements(s, layoutId, els.map((e) => e.id)));
          for (const e of els) ctx.closeDetails(e.id);
          ctx.select(null);
        });
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  function setBackground(b: Bg) {
    setBg(b);
    try {
      localStorage.setItem('fafsb-bg', b);
    } catch (e) {
      // not kept, fine
    }
  }

  // resize handles only with one element selected
  const sel = ctx.selection.length === 1 && ctx.selected ? elements.find((e) => e.id === ctx.selected) : null;
  const selBox = sel ? boxes[sel.id] : null;
  const selBoxes = ctx.selection.map((id) => boxes[id]).filter(Boolean);
  const red = ctx.eraser && ctx.hoverField ? elements.filter((e) => e.fieldId === ctx.hoverField) : [];
  const handles = sel && selBox && isImageLike(s, sel)
    ? [['nw', 0, 0], ['n', 0.5, 0], ['ne', 1, 0], ['e', 1, 0.5], ['se', 1, 1], ['s', 0.5, 1], ['sw', 0, 1], ['w', 0, 0.5]] as [string, number, number][]
    : [];
  const cursor: Record<string, string> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' };

  return (
    <>
      <div className="toolbar">
        <div className="tool">
          Dimensions: x=<NumberInput value={vw} min={1} max={7680} className="mid" testId="vp-w" onCommit={(v) => apply(setViewport(v, vh))} />
          px , y=<NumberInput value={vh} min={1} max={4320} className="mid" testId="vp-h" onCommit={(v) => apply(setViewport(vw, v))} /> px
        </div>
        <div className="tool" title="Only behind the editor: the OBS source is always transparent">
          Background:
          <button className={'bg-choice bg-black' + (bg === 'black' ? ' on' : '')} onClick={() => setBackground('black')} title="Black" />
          <button className={'bg-choice bg-white' + (bg === 'white' ? ' on' : '')} onClick={() => setBackground('white')} title="White" />
          <button className={'bg-choice bg-checkers' + (bg === 'checkers' ? ' on' : '')} onClick={() => setBackground('checkers')} title="Checkers" />
        </div>
        <div className="tool view-tool">
          <button className="icon-btn" onClick={() => setUserView(null)} title="Reset the view" data-testid="reset-view"><ResetView /></button>
          <span className="zoom" data-testid="zoom"
            title={'Zoom: mouse wheel over the viewport. Move the view: hold the right mouse button. Right click a CScore round: its next variant (shift: the one before).'}>
            {Math.round(scale * 100)}%
          </span>
        </div>
      </div>
      <div className={'stage' + (pan.current ? ' panning' : '')} ref={stageRef} data-testid="stage"
        onPointerDown={stageDown} onPointerMove={stageMove} onPointerUp={stageUp} onContextMenu={(e) => e.preventDefault()}>
        <div className={'viewport-bg ' + bg} style={{ left: view.x, top: view.y, width: vw * scale, height: vh * scale }} />
        <canvas ref={canvasRef} className="viewport-canvas" style={{ width: stage.w, height: stage.h }} data-testid="viewport-canvas" />
        <div className="viewport-wrap" style={{ left: view.x, top: view.y, width: vw * scale, height: vh * scale }} data-testid="viewport">
          <div className="viewport-hit" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={() => setHover(null)}
            style={{ cursor: drag ? (drag.kind === 'resize' ? cursor[drag.handle || 'se'] : 'grabbing') : hover ? 'grab' : 'default' }}>
            {hover && ctx.selection.indexOf(hover) < 0 && boxes[hover] && !drag && (
              <div className="hover-box" style={boxStyle(boxes[hover], scale)} title={layout ? elementTitle(s, layout.elements[hover]) : ''} />
            )}
            {red.map((e) => boxes[e.id] && <div key={e.id} className="red-box" style={boxStyle(boxes[e.id], scale)} />)}
            {selBoxes.map((b, i) => <div key={i} className="sel-box" style={boxStyle(b, scale)} data-testid="sel-box" />)}
            {selBox && handles.map(([h, fx, fy]) => (
              <div key={h} className="handle" data-handle={h} style={{ left: (selBox.x + selBox.w * fx) * scale, top: (selBox.y + selBox.h * fy) * scale, cursor: cursor[h] }} />
            ))}
            {guides.x.map((x, i) => <div key={'x' + i} className="guide-v" style={{ left: x * scale }} />)}
            {guides.y.map((y, i) => <div key={'y' + i} className="guide-h" style={{ top: y * scale }} />)}
          </div>
        </div>
      </div>
    </>
  );

  function boxStyle(b: Box, k: number): React.CSSProperties {
    return { left: b.x * k - 1, top: b.y * k - 1, width: b.w * k + 2, height: b.h * k + 2 };
  }
}

