import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cleanHexInput, FAF_COLORS, hexValue, sameColorRef } from '../model/model';
import type { ColorRef } from '../model/types';
import { useEditor } from './common';
import type { ColorLink, PickerRequest } from './common';
import { Pencil } from './icons';

// The 19 FAF player colours in a 4 x 5 grid; the 20th button, the pencil,
// moves the cursor to the row's own code field for a custom colour.
export function ColorPicker(props: { req: PickerRequest; onClose: () => void }) {
  const { req, onClose } = props;
  const ref = useRef<HTMLDivElement>(null);
  const current = req.value && req.value.hex ? req.value.hex.toUpperCase() : '';

  useEffect(() => {
    function outside(e: MouseEvent) {
      const t = e.target as Node;
      // the swatch it came from toggles it itself
      if (ref.current && !ref.current.contains(t) && !req.anchorEl.contains(t)) onClose();
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', key);
    };
  }, [req, onClose]);

  // under the swatch, or above it when there is no room below (measured, as
  // the colour field buttons take as many lines as they need)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const a = req.anchorEl.getBoundingClientRect();
    const h = ref.current ? ref.current.offsetHeight : 216;
    const left = Math.min(window.innerWidth - 214, Math.max(4, a.left - 4));
    const top = a.bottom + h + 6 > window.innerHeight ? Math.max(4, a.top - h - 4) : a.bottom + 4;
    setPos({ left, top });
  }, [req]);

  function pick(v: ColorRef | null) {
    req.onPick(v);
    onClose();
  }

  return (
    <div className="picker" ref={ref} style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: 0 }} data-testid="color-picker">
      <div className="grid">
        {FAF_COLORS.map((c) => (
          <button key={c.hex} className={'cell' + (current === c.hex ? ' on' : '')} style={{ background: c.hex }} title={c.name + ' ' + c.hex}
            onClick={() => pick({ hex: c.hex })} />
        ))}
        <button className="cell custom" title="Custom colour: type its code" data-testid="picker-custom"
          onClick={() => {
            onClose();
            req.onCustom();
          }}><Pencil size={18} /></button>
      </div>
      {(req.links && req.links.length > 0) || req.allowNone ? (
        <div className="links">
          {req.allowNone && <button className={!req.value ? 'on' : ''} onClick={() => pick(null)}>None</button>}
          {(req.links || []).map((l) => (
            <button key={l.key} className={sameColorRef(req.value, l.ref) ? 'on' : ''}
              title={l.ref.team ? 'Use ' + l.label : 'Use each team\'s ' + l.label}
              onClick={() => pick(l.ref)}>{l.label}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// A colour: the swatch opens the picker (and closes it again), the code next
// to it can always be typed in. A colour that follows a colour field shows
// that field's name until a code is typed over it.
export function ColorControl(props: {
  value: ColorRef | null; shown: string | null; links?: ColorLink[]; allowNone?: boolean;
  onChange: (v: ColorRef | null) => void; testId?: string; pickerKey: string;
}) {
  const { picker } = useEditor();
  const swatch = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const label = props.value && props.value.field
    ? (props.links || []).find((l) => sameColorRef(l.ref, props.value))?.label || 'Color'
    : props.value && props.value.hex ? props.value.hex.toUpperCase() : (props.allowNone ? 'None' : '#FFFFFF');
  const [text, setText] = useState(label);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setText(label);
  }, [label, editing]);

  function commit() {
    setEditing(false);
    if (text === label) return;
    const hex = hexValue(text);
    setText(hex);
    props.onChange({ hex });
  }

  return (
    <span className="swatch-in" data-testid={props.testId}>
      <button className="sw" ref={swatch} title="Pick a colour" data-testid={props.testId ? props.testId + '-swatch' : undefined}
        style={{ background: props.shown || 'repeating-linear-gradient(45deg,#555 0 4px,#333 4px 8px)' }}
        onClick={() => picker({
          key: props.pickerKey, anchorEl: swatch.current!, value: props.value, links: props.links, allowNone: props.allowNone,
          onPick: props.onChange,
          onCustom: () => {
            setEditing(true);
            setText('#');
            window.setTimeout(() => input.current && input.current.focus(), 0);
          },
        })} />
      <input className={'hex' + (props.value && props.value.field && !editing ? ' linked' : '')} ref={input} value={text} spellCheck={false} data-testid={props.testId ? props.testId + '-hex' : undefined}
        title={props.value && props.value.field ? label : undefined}
        style={props.value && props.value.field && !editing ? { width: Math.min(170, Math.max(92, label.length * 9 + 14)) } : undefined}
        onFocus={(e) => {
          setEditing(true);
          e.target.select();
        }}
        onBlur={commit}
        onChange={(e) => setText(cleanHexInput(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setText(label);
            setEditing(false);
            (e.target as HTMLInputElement).blur();
          }
        }} />
    </span>
  );
}
