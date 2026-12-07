import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Project } from '../sync/project';
import type { ColorRef, Op, ParamKey, State } from '../model/types';
import { Caret, Close, SyncIcon } from './icons';
import { cleanHexInput, hexValue } from '../model/model';

export interface PickerRequest {
  anchor: DOMRect;
  value: ColorRef | null;
  links?: { id: string; label: string }[];   // colour fields this colour may follow
  allowNone?: boolean;
  onPick: (v: ColorRef | null) => void;
}

export interface Ctx {
  project: Project;
  s: State;
  apply: (ops: Op[]) => void;
  layoutId: string;
  setLayoutId: (id: string) => void;
  openDetails: (elementId: string) => void;
  closeDetails: (elementId: string) => void;
  selected: string | null;
  select: (id: string | null) => void;
  eraser: boolean;
  setEraser: (on: boolean) => void;
  hoverField: string | null;
  setHoverField: (id: string | null) => void;
  confirm: (message: ReactNode, onYes: () => void, yes?: string) => void;
  toast: (msg: string, bad?: boolean) => void;
  picker: (req: PickerRequest) => void;
  dialog: (d: ReactNode | null) => void;
}

export const EditorContext = createContext<Ctx | null>(null);

export function useEditor(): Ctx {
  const c = useContext(EditorContext);
  if (!c) throw new Error('outside the editor');
  return c;
}

// ------------------------------------------------------------ windows

// A floating panel, dragged by its title bar.
export function Window(props: {
  title: ReactNode; x: number; y: number; onMove?: (x: number, y: number) => void; onClose?: () => void;
  children: ReactNode; width?: number; modal?: boolean; head?: ReactNode; className?: string; testId?: string;
}) {
  const [pos, setPos] = useState({ x: props.x, y: props.y });
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  useEffect(() => setPos({ x: props.x, y: props.y }), [props.x, props.y]);
  function down(e: React.PointerEvent) {
    if ((e.target as HTMLElement).closest('button, input, select')) return;
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function move(e: React.PointerEvent) {
    if (!drag.current) return;
    setPos({ x: Math.max(0, e.clientX - drag.current.dx), y: Math.max(0, e.clientY - drag.current.dy) });
  }
  function up() {
    if (drag.current && props.onMove) props.onMove(pos.x, pos.y);
    drag.current = null;
  }
  return (
    <div className={'window' + (props.modal ? ' modal' : '') + (props.className ? ' ' + props.className : '')}
      style={{ left: pos.x, top: pos.y, width: props.width }} data-testid={props.testId}>
      <div className="win-head" onPointerDown={down} onPointerMove={move} onPointerUp={up}>
        <span className="grow">{props.title}</span>
        {props.head}
        {props.onClose && <button className="icon-btn win-close" onClick={props.onClose} title="Close"><Close /></button>}
      </div>
      <div className="win-body">{props.children}</div>
    </div>
  );
}

// ------------------------------------------------------------ sync button

// Lit while the param follows the field's shared value. Unlit: the top half
// pushes this element's value to every synced element (and links it), the
// bottom half takes their value. Lit: a click unlinks it.
export function SyncButton(props: { synced: boolean; locked?: boolean; onUp: () => void; onDown: () => void; onUnsync: () => void; name: string }) {
  if (props.locked) {
    return <span className="sync locked" title={'Set when the field was created; the same for every team'}><SyncIcon /></span>;
  }
  if (props.synced) {
    return (
      <button className="sync" title={props.name + ' is synced with the other instances of this field. Click to unlink it.'} onClick={props.onUnsync}>
        <SyncIcon />
      </button>
    );
  }
  return (
    <span className="sync off">
      <SyncIcon />
      <button className="half top" style={{ background: 'none', border: 0, cursor: 'pointer' }}
        title={'Upstream: give this ' + props.name.toLowerCase() + ' to every synced instance of this field, and link it'} onClick={props.onUp} />
      <button className="half bottom" style={{ background: 'none', border: 0, cursor: 'pointer' }}
        title={'Downstream: take the ' + props.name.toLowerCase() + ' of the synced instances, and link it'} onClick={props.onDown} />
    </span>
  );
}

// ------------------------------------------------------------ inputs

// A number box that commits on Enter or when it loses focus.
export function NumberInput(props: { value: number; onCommit: (v: number) => void; min?: number; max?: number; className?: string; testId?: string }) {
  const [text, setText] = useState(String(props.value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(String(props.value));
  }, [props.value]);
  function commit() {
    const n = Number(text.replace(',', '.'));
    if (text.trim() === '' || !isFinite(n)) {
      setText(String(props.value));
      return;
    }
    let v = Math.round(n);
    if (props.min !== undefined) v = Math.max(props.min, v);
    if (props.max !== undefined) v = Math.min(props.max, v);
    setText(String(v));
    if (v !== props.value) props.onCommit(v);
  }
  return (
    <input className={'in ' + (props.className || 'small')} value={text} data-testid={props.testId}
      onFocus={() => { focused.current = true; }}
      onBlur={() => { focused.current = false; commit(); }}
      onChange={(e) => setText(e.target.value.replace(/[^0-9.,-]/g, ''))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const step = (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
          const v = Math.round(Number(text) || 0) + step;
          setText(String(v));
          props.onCommit(v);
        }
      }} />
  );
}

// A text box that commits as you type (the change goes out in the next batch).
export function TextInput(props: { value: string; onChange: (v: string) => void; className?: string; placeholder?: string; testId?: string; maxLength?: number }) {
  return (
    <input className={'in ' + (props.className || '')} value={props.value} placeholder={props.placeholder} data-testid={props.testId}
      maxLength={props.maxLength || 200}
      onChange={(e) => props.onChange(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
  );
}

// The hex code field: '#' is always there, 0-9 and A-F only, capitals, six at
// most; a pasted '#' is dropped. Commits a valid colour: six digits, three
// doubled, anything else white.
export function HexInput(props: { value: string; onCommit: (hex: string) => void; autoFocus?: boolean; testId?: string }) {
  const [text, setText] = useState(props.value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(props.value);
  }, [props.value]);
  function commit() {
    const v = hexValue(text);
    setText(v);
    props.onCommit(v);
  }
  return (
    <input value={text} autoFocus={props.autoFocus} data-testid={props.testId} spellCheck={false}
      onFocus={() => { focused.current = true; }}
      onBlur={() => { focused.current = false; commit(); }}
      onChange={(e) => setText(cleanHexInput(e.target.value))}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
  );
}

export function Select(props: { value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; className?: string; testId?: string; title?: string }) {
  return (
    <span className={'select ' + (props.className || '')} title={props.title}>
      <Caret className="caret" />
      <select value={props.value} onChange={(e) => props.onChange(e.target.value)} data-testid={props.testId}>
        {props.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </span>
  );
}

export const PARAM_NAMES: Record<ParamKey, string> = {
  align: 'Alignment', font: 'Font', size: 'Font size', style: 'Font style', color: 'Text color',
  box: 'Box size', tint: 'Tint', offset: 'Offset', variants: 'Element variants',
};
