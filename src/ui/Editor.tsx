import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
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

interface Open { id: string; slot: number; x: number; y: number }
interface Toast { id: number; msg: string; bad: boolean }

function layoutKey(id: string): string {
  return 'fafsb-layout-' + id;
}

function readLayout(projectId: string): string {
  try {
    return localStorage.getItem(layoutKey(projectId)) || '';
  } catch (e) {
    return '';
  }
}

// Where the n-th details panel opens: in rows of two under the viewport.
function slotPosition(slot: number): { x: number; y: number } {
  const vp = document.querySelector('[data-testid="viewport"]');
  const r = vp ? vp.getBoundingClientRect() : { left: 290, bottom: 200 };
  const x = Math.max(258, r.left) + (slot % 2) * 372;
  const y = Math.min(window.innerHeight - 260, r.bottom + 24 + Math.floor(slot / 2) * 236);
  return { x: Math.min(x, window.innerWidth - 370), y: Math.max(40, y) };
}

export function Editor(props: { project: Project }) {
  const { project } = props;
  const version = useSyncExternalStore(project.subscribe, project.getVersion);
  const s = project.state;
  const [tick, setTick] = useState(0);
  const [wanted, setWanted] = useState(() => readLayout(project.id));
  const layoutId = s.layouts.byId[wanted] ? wanted : ids(s.layouts)[0];
  const [details, setDetails] = useState<Open[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [eraser, setEraser] = useState(false);
  const [hoverField, setHoverField] = useState<string | null>(null);
  const [confirmBox, setConfirmBox] = useState<{ message: ReactNode; onYes: () => void; yes: string } | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [picker, setPicker] = useState<PickerRequest | null>(null);
  const [dialog, setDialog] = useState<ReactNode | null>(null);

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

  function setLayoutId(id: string) {
    setWanted(id);
    setSelected(null);
    try {
      localStorage.setItem(layoutKey(project.id), id);
    } catch (e) {
      // not kept, fine
    }
  }

  function openDetails(id: string) {
    setDetails((list) => {
      const here = list.find((d) => d.id === id);
      if (here) return list.filter((d) => d.id !== id).concat([here]);
      // the first free place
      const taken = list.map((d) => d.slot);
      let slot = 0;
      while (taken.indexOf(slot) >= 0) slot++;
      const pos = slotPosition(slot);
      return list.concat([{ id, slot, x: pos.x, y: pos.y }]);
    });
  }

  function closeDetails(id: string) {
    setDetails((list) => list.filter((d) => d.id !== id));
  }

  function front(id: string) {
    setDetails((list) => (list.length && list[list.length - 1].id !== id && list.some((d) => d.id === id)
      ? list.filter((d) => d.id !== id).concat(list.filter((d) => d.id === id))
      : list));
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
    eraser,
    setEraser,
    hoverField,
    setHoverField,
    confirm: (message, onYes, yes) => setConfirmBox({ message, onYes, yes: yes || 'DELETE' }),
    toast,
    picker: setPicker,
    dialog: setDialog,
  };

  const layout = s.layouts.byId[layoutId];
  const offline = !project.connected;

  return (
    <EditorContext.Provider value={ctx}>
      <div className="app">
        <FieldSetup />
        <div className="mid-col">
          {offline && <div className="offline" data-testid="offline">No connection to FAF Scoreboard: your changes are kept and sent when it is back.</div>}
          <Viewport env={env} version={version + tick} />
          <LayoutTabs />
        </div>
        <div className="tools-col">
          <Routing />
          <ElementManager env={env} />
          <div className="grow" />
          <PublishBox />
        </div>
        <UpdateScore />
      </div>
      {layout && details.filter((d) => layout.elements[d.id]).map((d) => (
        <div key={d.id} onMouseDownCapture={() => front(d.id)}>
          <DetailsPanel elementId={d.id} x={d.x} y={d.y}
            onMove={(x, y) => setDetails((list) => list.map((o) => (o.id === d.id ? { ...o, x, y } : o)))}
            onClose={() => closeDetails(d.id)} />
        </div>
      ))}
      {picker && <ColorPicker req={picker} onClose={() => setPicker(null)} />}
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
