import { useEffect, useRef, useState } from 'react';
import { FAF_COLORS, hexValue } from '../model/model';
import type { ColorRef } from '../model/types';
import { HexInput, useEditor } from './common';
import type { PickerRequest } from './common';
import { Pencil } from './icons';

// The 19 FAF player colours in a 4 x 5 grid, the 20th button a custom code.
// Picking a colour shows its code in the hex field; the custom button moves
// the focus there.
export function ColorPicker(props: { req: PickerRequest; onClose: () => void }) {
  const { req } = props;
  const ref = useRef<HTMLDivElement>(null);
  const current = req.value && req.value.hex ? req.value.hex.toUpperCase() : '';
  const preset = FAF_COLORS.some((c) => c.hex === current);
  const [custom, setCustom] = useState(!!current && !preset);
  const [hex, setHex] = useState(current || '#FFFFFF');

  useEffect(() => {
    function outside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        // a code typed but not yet confirmed still counts
        const a = document.activeElement as HTMLElement | null;
        if (a && ref.current.contains(a)) a.blur();
        props.onClose();
      }
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') props.onClose();
    }
    const t = window.setTimeout(() => document.addEventListener('mousedown', outside), 0);
    document.addEventListener('keydown', key);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', key);
    };
  }, [props]);

  const left = Math.min(window.innerWidth - 210, Math.max(4, req.anchor.right - 200));
  const top = req.anchor.bottom + 210 > window.innerHeight ? Math.max(4, req.anchor.top - 214 - (req.links && req.links.length ? 34 : 0)) : req.anchor.bottom + 4;

  function pick(v: ColorRef | null) {
    req.onPick(v);
    props.onClose();
  }

  return (
    <div className="picker" ref={ref} style={{ left, top }} data-testid="color-picker">
      <div className="grid">
        {FAF_COLORS.map((c) => (
          <button key={c.hex} className={'cell' + (current === c.hex && !custom ? ' on' : '')} style={{ background: c.hex }} title={c.name + ' ' + c.hex}
            onClick={() => { setHex(c.hex); pick({ hex: c.hex }); }} />
        ))}
        <button className={'cell custom' + (custom ? ' on' : '')} title="Custom colour" onClick={() => setCustom(true)}><Pencil size={18} /></button>
      </div>
      {custom && (
        <div className="hexrow">
          <HexInput value={hex} autoFocus testId="picker-hex" onCommit={(v) => { setHex(v); req.onPick({ hex: hexValue(v) }); }} />
        </div>
      )}
      {(req.links && req.links.length > 0) || req.allowNone ? (
        <div className="links">
          {req.allowNone && <button className={!req.value ? 'on' : ''} onClick={() => pick(null)}>None</button>}
          {(req.links || []).map((l) => (
            <button key={l.id} className={req.value && req.value.field === l.id ? 'on' : ''} title={'Use each team\'s ' + l.label}
              onClick={() => pick({ field: l.id })}>{l.label}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// A colour value shown as swatch and code (or the colour field it follows).
export function ColorControl(props: {
  value: ColorRef | null; shown: string | null; links?: { id: string; label: string }[]; allowNone?: boolean;
  onChange: (v: ColorRef | null) => void; testId?: string;
}) {
  const { picker } = useEditor();
  const label = props.value && props.value.field
    ? (props.links || []).find((l) => l.id === props.value!.field)?.label || 'Color'
    : props.value && props.value.hex ? props.value.hex.toUpperCase() : 'None';
  return (
    <span className="swatch-in" data-testid={props.testId}
      onClick={(e) => picker({ anchor: (e.currentTarget as HTMLElement).getBoundingClientRect(), value: props.value, links: props.links, allowNone: props.allowNone, onPick: props.onChange })}>
      <span className="sw" style={{ background: props.shown || 'repeating-linear-gradient(45deg,#555 0 4px,#333 4px 8px)' }} />
      <span className="hex">{label}</span>
    </span>
  );
}
