import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { ids } from '../model/model';
import type { Op } from '../model/types';
import { setFontListener, syncFonts } from '../render/fonts';
import type { Env } from '../render/renderer';
import type { Project } from '../sync/project';
import { ColorPicker } from './ColorPicker';
import { EditorContext } from './common';
import type { Ctx, PickerRequest } from './common';
import { DetailsPanel } from './DetailsPanel';
import { ElementManager } from './ElementManager';
import { FieldSetup } from './FieldSetup';
import { LayoutTabs } from './Layouts';
import { PublishBox } from './PublishBox';
import { Routing } from './Routing';
import { UpdateScore } from './UpdateScore';
import { Viewport } from './Viewport';

interface Open { id: string; slot: number; x: number; y: number; raise: number }
interface Toast { id: number; msg: string; bad: boolean }

const FS_DEFAULT = 280;
const FS_MIN = 220;
const FS_MAX = 480;

function stored(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) || fallback;
  } catch (e) {
    return fallback;
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch (e) {
    // not kept, fine
  }
}

// Where the n-th details panel opens: in rows of two under the viewport.
function slotPosition(slot: number): { x: number; y: number } {
  const stage = document.querySelector('[data-testid="stage"]');
  const vp = document.querySelector('[data-testid="viewport"]');
  const sr = stage ? stage.getBoundingClientRect() : { left: 290, top: 60, bottom: 600 };
  const vr = vp ? vp.getBoundingClientRect() : { bottom: 200 };
  const bottom = Math.min(Math.max(vr.bottom, sr.top + 60), sr.bottom - 200);
  const x = sr.left + 40 + (slot % 2) * 372;
  const y = Math.min(window.innerHeight - 260, bottom + 24 + Math.floor(slot / 2) * 236);
  return { x: Math.min(x, window.innerWidth - 370), y: Math.max(40, y) };
}

let raiseCounter = 0;

export function Editor(props: { project: Project }) {
  const { project } = props;
  const version = useSyncExternalStore(project.subscribe, project.getVersion);
  const s = project.state;
  const [tick, setTick] = useState(0);
  const [wanted, setWanted] = useState(() => stored('fafsb-layout-' + project.id, ''));
  const layoutId = s.layouts.byId[wanted] ? wanted : ids(s.layouts)[0];
  const [details, setDetails] = useState<Open[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [eraser, setEraser] = useState(false);
  const [hoverField, setHoverField] = useState<string | null>(null);
  const [confirmBox, setConfirmBox] = useState<{ message: ReactNode; onYes: () => void; yes: string } | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [picker, setPickerState] = useState<PickerRequest | null>(null);
  const [dialog, setDialog] = useState<ReactNode | null>(null);
  const [fsWidth, setFsWidth] = useState(() => Math.max(FS_MIN, Math.min(FS_MAX, Number(stored('fafsb-fs-width', String(FS_DEFAULT))) || FS_DEFAULT)));
  const [fsCollapsed, setFsCollapsed] = useState(() => stored('fafsb-fs-collapsed', '0') === '1');
  const resizing = useRef<{ x: number; w: number } | null>(null);

  // images and fonts arrive after the first draw: draw again when they do
  const env: Env = useMemo(() => ({ assetUrl: (id: string) => project.assetUrl(id), changed: () => setTick((t) => t + 1) }), [project]);
  useEffect(() => setFontListener(() => setTick((t) => t + 1)), []);
  useEffect(() => syncFonts(s, env.assetUrl), [s, env, version]);

  function toast(msg: string, bad?: boolean) {
    const id = Date.now() + Math.random();
    setToasts((list) => list.concat([{ id, msg, bad: !!bad }]));
    window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), bad ? 5000 : 2200);
  }

  useEffect(() => {
    if (project.error) {
      toast(project.error, true);
      project.clearError();
    }
  }, [version]); // eslint-disable-line react-hooks/exhaustive-deps

  // a deleted element (here or by another editor) is not selected any more
  const layout = s.layouts.byId[layoutId];
  useEffect(() => {
    if (selected && !(layout && layout.elements[selected])) setSelected(null);
  }, [selected, layout]);

  function setLayoutId(id: string) {
    setWanted(id);
    setSelected(null);
    store('fafsb-layout-' + project.id, id);
  }

  // Opens (or brings to the top) an element's details panel.
  function openDetails(id: string) {
    raiseCounter += 1;
    const raise = raiseCounter;
    setDetails((list) => {
      const here = list.find((d) => d.id === id);
      if (here) return list.map((d) => (d.id === id ? { ...d, raise } : d));
      // the first free place
      const taken = list.map((d) => d.slot);
      let slot = 0;
      while (taken.indexOf(slot) >= 0) slot++;
      const pos = slotPosition(slot);
      return list.concat([{ id, slot, x: pos.x, y: pos.y, raise }]);
    });
  }

  function closeDetails(id: string) {
    setDetails((list) => list.filter((d) => d.id !== id));
    setSelected((cur) => (cur === id ? null : cur));
  }

  // Clicking the active element again deselects it and closes its panel;
  // an element only selected (just placed) gets its panel first.
  function toggleElement(id: string) {
    if (selected === id && details.some((d) => d.id === id)) {
      closeDetails(id);
      return;
    }
    setSelected(id);
    openDetails(id);
  }

  // Picking the same swatch again closes the picker.
  function setPicker(req: PickerRequest | null) {
    setPickerState((cur) => (req && cur && cur.key === req.key ? null : req));
  }

  // A click anywhere outside the elements and their panels deselects.
  useEffect(() => {
    function down(e: PointerEvent) {
      const t = e.target as HTMLElement;
      if (!t || !t.closest) return;
      if (t.closest('.window, .picker, .backdrop, .layer, .viewport-hit, .stage, .toasts')) return;
      setSelected(null);
    }
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, []);

  // the field setup column: dragged wider or narrower by its right edge
  useEffect(() => {
    function move(e: PointerEvent) {
      if (!resizing.current) return;
      setFsWidth(Math.max(FS_MIN, Math.min(FS_MAX, resizing.current.w + e.clientX - resizing.current.x)));
    }
    function up() {
      if (!resizing.current) return;
      resizing.current = null;
      document.body.classList.remove('col-resizing');
      setFsWidth((w) => {
        store('fafsb-fs-width', String(w));
        return w;
      });
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, []);

  function collapse(on: boolean) {
    setFsCollapsed(on);
    store('fafsb-fs-collapsed', on ? '1' : '0');
  }

  const ctx: Ctx = {
    project,
    s,
    apply: (ops: Op[]) => project.apply(ops),
    layoutId,
    setLayoutId,
    openDetails,
    closeDetails,
    selected,
    select: setSelected,
    toggleElement,
    eraser,
    setEraser,
    hoverField,
    setHoverField,
    confirm: (message, onYes, yes) => setConfirmBox({ message, onYes, yes: yes || 'DELETE' }),
    toast,
    picker: setPicker,
    dialog: setDialog,
  };

  const offline = !project.connected;

  return (
    <EditorContext.Provider value={ctx}>
      <div className="app" style={{ gridTemplateColumns: (fsCollapsed ? 26 : fsWidth) + 'px minmax(420px, 1fr) 318px 336px' }}>
        <div className={'fs-col' + (fsCollapsed ? ' collapsed' : '')}>
          {fsCollapsed ? (
            <button className="fs-bar" onClick={() => collapse(false)} title="Show the field setup" data-testid="fs-expand">
              <span className="fs-tab">&#9654;</span>
              <span className="fs-bar-label">FIELD SETUP</span>
            </button>
          ) : (
            <>
              <FieldSetup />
              <button className="fs-tab fs-collapse" onClick={() => collapse(true)} title="Collapse the field setup" data-testid="fs-collapse">&#9664;</button>
              <div className="fs-resize" title="Drag to resize" data-testid="fs-resize"
                onPointerDown={(e) => {
                  e.preventDefault();
                  resizing.current = { x: e.clientX, w: fsWidth };
                  document.body.classList.add('col-resizing');
                }} />
            </>
          )}
        </div>
        <div className="mid-col">
          {offline && <div className="offline" data-testid="offline">No connection to FAF Scoreboard: your changes are kept and sent when it is back.</div>}
          <Viewport env={env} version={version + tick} />
          <LayoutTabs />
        </div>
        <div className="tools-col">
          <Routing />
          <ElementManager env={env} />
          <PublishBox />
        </div>
        <UpdateScore />
      </div>
      {layout && details.filter((d) => layout.elements[d.id]).map((d) => (
        <DetailsPanel key={d.id} elementId={d.id} x={d.x} y={d.y} raise={d.raise}
          onMove={(x, y) => setDetails((list) => list.map((o) => (o.id === d.id ? { ...o, x, y } : o)))}
          onClose={() => closeDetails(d.id)} />
      ))}
      {picker && <ColorPicker req={picker} onClose={() => setPickerState(null)} />}
      {dialog}
      {confirmBox && <Confirm box={confirmBox} onClose={() => setConfirmBox(null)} />}
      <div className="toasts">
        {toasts.map((t) => <div key={t.id} className={'toast' + (t.bad ? ' bad' : '')} data-testid="toast">{t.msg}</div>)}
      </div>
    </EditorContext.Provider>
  );
}

function Confirm(props: { box: { message: ReactNode; onYes: () => void; yes: string }; onClose: () => void }) {
  const { box, onClose } = props;
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="confirm" data-testid="confirm">
        <div className="q">Are you sure?</div>
        <div className="msg">{box.message}</div>
        {box.yes === 'DELETE' && <div className="msg">Deleted information can <b>not</b> be restored!</div>}
        <div className="btns">
          <button className="btn-big danger" autoFocus data-testid="confirm-yes" onClick={() => { onClose(); box.onYes(); }}>{box.yes}</button>
          <button className="btn-big" onClick={onClose} data-testid="confirm-no">CANCEL</button>
        </div>
      </div>
    </div>
  );
}
