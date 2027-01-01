import { useRef } from 'react';
import { addAsset, deleteElement, moveElement, setHidden, setParam, syncDown, syncUp, unsync } from '../model/actions';
import {
  CSCORE_OFFSET, elementLabel, elementTitle, fieldLabel, list, param, PLAIN, resolveColor, syncableParams, teamLabel, TYPE_LABEL, VARIANT_SHAPES,
} from '../model/model';
import type { ColorRef, Element, FieldDef, FontStyle, ParamKey, Params, State } from '../model/types';
import { fontChoices } from '../render/fonts';
import { ColorControl } from './ColorPicker';
import { NumberInput, PARAM_NAMES, Select, SyncButton, useEditor, Window } from './common';
import type { ColorLink } from './common';
import { AlignIcon, Caret, Eye, Trash, UploadArrow } from './icons';

const SHAPE_NAMES: Record<string, string> = {
  ring: 'ring', '#FFFFFF': 'white', '#D92B2B': 'red', '#F6D229': 'yellow', '#40BF40': 'green', '#436EEE': 'blue',
  '#9161FF': 'purple', '#FF873E': 'orange', '#FF88FF': 'pink', '#66FFCC': 'aqua', '#616D7E': 'grey', '#B76518': 'brown',
};

// The colour fields an element's colour can follow. A team's element reads
// its own team's; a free image has no team, so it picks a team's field.
export function colorLinks(s: State, e: Element): ColorLink[] {
  const colors = list(s.fields).filter((x) => x.type === 'color');
  if (e.teamId) return colors.map((x) => ({ key: x.id, label: fieldLabel(x), ref: { field: x.id } }));
  if (e.kind !== 'image') return [];
  const out: ColorLink[] = [];
  for (const t of list(s.teams)) {
    for (const x of colors) out.push({ key: t.id + ':' + x.id, label: teamLabel(t) + ' - ' + fieldLabel(x), ref: { field: x.id, team: t.id } });
  }
  return out;
}

// The settings of one placed element. Several can be open at once; clicking
// one makes its element the selected one.
export function DetailsPanel(props: {
  elementId: string; x: number; y: number; raise: number; onMove: (x: number, y: number) => void; onClose: () => void;
}) {
  const ctx = useEditor();
  const { s, apply, layoutId, project } = ctx;
  const layout = s.layouts.byId[layoutId];
  const e = layout ? layout.elements[props.elementId] : undefined;
  const fileRef = useRef<HTMLInputElement>(null);
  const variantSlot = useRef(0);
  if (!e || !layout) return null;
  const el: Element = e;
  const l = layout;
  const f: FieldDef | null = el.fieldId ? s.fields.byId[el.fieldId] || null : null;
  const kind = el.kind === 'image' ? 'image-free' : f ? f.type : 'image-free';
  const syncable = syncableParams(kind);

  function set<K extends ParamKey>(key: K, value: Params[K]) {
    apply(setParam(s, layoutId, el, key, value));
  }

  function syncCell(key: ParamKey) {
    if (syncable.indexOf(key) < 0) return <span />;
    return (
      <SyncButton name={PARAM_NAMES[key]} synced={!!el.sync[key]}
        onUp={() => apply(syncUp(s, layoutId, el, key))}
        onDown={() => apply(syncDown(s, layoutId, el, key))}
        onUnsync={() => apply(unsync(s, layoutId, el, key))} />
    );
  }

  function row(label: string, key: ParamKey | null, control: React.ReactNode, testId?: string) {
    return (
      <div className="row" data-testid={testId}>
        <span className="label">{label}</span>
        {key ? syncCell(key) : <span />}
        <span className="ctl">{control}</span>
      </div>
    );
  }

  const links = colorLinks(s, el);

  function askDelete() {
    ctx.confirm(
      <>Delete {elementLabel(s, el)} from this layout?<br />Its settings are lost; the field and its score data stay.</>,
      () => {
        apply(deleteElement(s, layoutId, el.id));
        props.onClose();
        if (ctx.selected === el.id) ctx.select(null);
      },
    );
  }

  async function uploadVariant(file: File) {
    try {
      const asset = await project.upload(file, 'image');
      const cur = (param(s, l, el, 'variants') || []).slice();
      while (cur.length < (f && f.variants ? f.variants : 1)) cur.push(null);
      cur[variantSlot.current] = asset.id;
      // read the state again: the upload took a moment
      const now = project.state;
      const fresh = now.layouts.byId[layoutId] && now.layouts.byId[layoutId].elements[el.id];
      if (!fresh) return;
      apply(addAsset(asset).concat(setParam(now, layoutId, fresh, 'variants', cur)));
    } catch (err) {
      ctx.toast((err as Error).message || 'Upload failed', true);
    }
  }

  const rows: React.ReactNode[] = [];
  rows.push(row('Position', null, (
    <>
      x:<NumberInput value={el.x} min={-10000} max={10000} testId="pos-x" onCommit={(v) => apply(moveElement(layoutId, el.id, v, el.y))} />
      y:<NumberInput value={el.y} min={-10000} max={10000} testId="pos-y" onCommit={(v) => apply(moveElement(layoutId, el.id, el.x, v))} />
    </>
  ), 'row-position'));

  if (f && (f.type === 'atext' || f.type === 'text' || f.type === 'score' || f.type === 'time')) {
    const align = param(s, l, el, 'align') || 'left';
    const font = param(s, l, el, 'font') || 'Arial';
    const style: FontStyle = param(s, l, el, 'style') || PLAIN;
    const color = param(s, l, el, 'color') || { hex: '#FFFFFF' };
    const fonts = fontChoices(s);
    if (fonts.indexOf(font) < 0) fonts.unshift(font);
    rows.push(row('Alignment', 'align', (
      <span className="seg" data-testid="align">
        {(['left', 'center', 'right'] as const).map((a) => (
          <button key={a} className={align === a ? 'on' : ''} title={a.charAt(0).toUpperCase() + a.slice(1)} onClick={() => set('align', a)}>
            <AlignIcon align={a} />
          </button>
        ))}
      </span>
    )));
    rows.push(row('Font', 'font', (
      <Select value={font} options={fonts.map((x) => ({ value: x, label: x }))} onChange={(v) => set('font', v)} className="font-select" testId="font" />
    )));
    rows.push(row('Font size', 'size', (
      <><NumberInput value={param(s, l, el, 'size') || 40} min={1} max={1000} testId="font-size" onCommit={(v) => set('size', v)} />px</>
    )));
    rows.push(row('Font style', 'style', (
      <span className="seg style-seg" data-testid="font-style">
        {([['b', 'B', 'Bold'], ['i', 'I', 'Italic'], ['u', 'U', 'Underline'], ['s', 'S', 'Strike-through']] as const).map(([k, t, name]) => (
          <button key={k} className={(style[k] ? 'on ' : '') + 'st-' + k} title={name}
            onClick={() => set('style', { ...style, [k]: !style[k] })}>{t}</button>
        ))}
      </span>
    )));
    rows.push(row('Text color', 'color', (
      <ColorControl value={color} links={links} testId="text-color" pickerKey={el.id + ':color'}
        shown={resolveColor(s, color, el.teamId, '#FFFFFF')}
        onChange={(v) => set('color', v || { hex: '#FFFFFF' })} />
    )));
  } else if (f && f.type === 'cscore') {
    const off = param(s, l, el, 'offset') || CSCORE_OFFSET;
    const variants = param(s, l, el, 'variants') || [];
    const tint = param(s, l, el, 'tint') || null;
    const n = f.variants || 1;
    // the element count is fixed and the same everywhere: shown as synced, not clickable
    rows.push(
      <div className="row" key="elements">
        <span className="label">Elements</span>
        <SyncButton name="Elements" synced locked onUp={() => undefined} onDown={() => undefined} onUnsync={() => undefined} />
        <span className="ctl"><span className="locked-val" title="Set when the field was created">{f.elements}</span></span>
      </div>
    );
    rows.push(row('Offset', 'offset', (
      <>
        x:<NumberInput value={off.x} min={-2000} max={2000} testId="offset-x" onCommit={(v) => set('offset', { x: v, y: off.y })} />
        y:<NumberInput value={off.y} min={-2000} max={2000} testId="offset-y" onCommit={(v) => set('offset', { x: off.x, y: v })} />
      </>
    )));
    rows.push(row('Tint', 'tint', (
      <ColorControl value={tint} links={links} allowNone testId="tint" pickerKey={el.id + ':tint'}
        shown={resolveColor(s, tint, el.teamId, null)} onChange={(v: ColorRef | null) => set('tint', v)} />
    )));
    rows.push(
      <div className="row" key="variants-head">
        <span className="label"><Caret size={10} /> Element variants ({n})</span>
        {syncCell('variants')}
        <span />
      </div>,
    );
    for (let i = 0; i < n; i++) {
      const assetId = variants[i] || null;
      const asset = assetId ? s.assets[assetId] : null;
      rows.push(
        <div className="variant-row" key={'v' + i} data-testid={'variant-' + i}>
          <button className="icon-btn clear" disabled={!asset} title="Clear this variant"
            onClick={() => {
              const cur = variants.slice();
              while (cur.length < n) cur.push(null);
              cur[i] = null;
              set('variants', cur);
            }}>{asset ? 'x' : ''}</button>
          <span className="vn">{i}{i === 0 ? ' (default)' : ''}</span>
          <span className="vf" title={asset ? asset.name : 'No image yet: the default shape'}>
            {asset ? asset.name : <span className="muted">{SHAPE_NAMES[VARIANT_SHAPES[i] || ''] || 'white'}</span>}
          </span>
          <button className="up" title="Upload an image for this variant" onClick={() => { variantSlot.current = i; fileRef.current?.click(); }}>
            <UploadArrow />
          </button>
        </div>,
      );
    }
  } else if (f && f.type === 'image') {
    const box = param(s, l, el, 'box') || { w: 50, h: 50 };
    const tint = param(s, l, el, 'tint') || null;
    rows.push(row('Box size', 'box', (
      <>
        x:<NumberInput value={box.w} min={1} max={8000} testId="box-w" onCommit={(v) => set('box', { w: v, h: box.h })} />
        y:<NumberInput value={box.h} min={1} max={8000} testId="box-h" onCommit={(v) => set('box', { w: box.w, h: v })} />
      </>
    )));
    rows.push(row('Tint', 'tint', (
      <ColorControl value={tint} links={links} allowNone testId="tint" pickerKey={el.id + ':tint'}
        shown={resolveColor(s, tint, el.teamId, null)} onChange={(v: ColorRef | null) => set('tint', v)} />
    )));
  } else {
    // an uploaded image: sized with its ratio kept
    const box = param(s, l, el, 'box') || { w: 100, h: 100 };
    const a = el.assetId ? s.assets[el.assetId] : null;
    const ratio = a && a.w && a.h ? a.w / a.h : box.w / Math.max(1, box.h);
    const tint = param(s, l, el, 'tint') || null;
    rows.push(row('Size', null, (
      <>
        x:<NumberInput value={box.w} min={1} max={8000} testId="box-w" onCommit={(v) => set('box', { w: v, h: Math.max(1, Math.round(v / ratio)) })} />
        y:<NumberInput value={box.h} min={1} max={8000} testId="box-h" onCommit={(v) => set('box', { w: Math.max(1, Math.round(v * ratio)), h: v })} />
      </>
    )));
    rows.push(row('Tint', null, (
      <ColorControl value={tint} links={links} allowNone testId="tint" pickerKey={el.id + ':tint'} shown={resolveColor(s, tint, undefined, null)} onChange={(v: ColorRef | null) => set('tint', v)} />
    )));
    if (a) rows.push(<div className="note file-note" key="file" title={a.name}>{a.name}</div>);
  }

  return (
    <Window title={<>
      <span className="tname" title={'Details: ' + elementTitle(s, el)}>Details: {elementLabel(s, el)}</span>
      {f && <span className="ttype">({TYPE_LABEL[f.type].toLowerCase()})</span>}
    </>} x={props.x} y={props.y} onMove={props.onMove} onClose={props.onClose}
      width={f && f.type === 'cscore' ? 360 : 330} maxWidth={720}
      className={'details' + (f && f.type === 'cscore' ? ' cscore' : '') + (ctx.selection.indexOf(el.id) >= 0 ? ' active' : '') + (el.hidden ? ' hidden-el' : '')}
      testId={'details-' + el.id} raise={props.raise} onActivate={() => ctx.select(el.id)}
      head={<>
        <button className="icon-btn" title={el.hidden ? 'Hidden: click to show it again' : 'Hide it (in the editor and, once pushed, on the stream)'}
          onClick={() => apply(setHidden(layoutId, [el.id], !el.hidden))} data-testid="hide-element"><Eye off={el.hidden} /></button>
        <button className="icon-btn" title="Delete this element" onClick={askDelete} data-testid="delete-element"><Trash size={18} /></button>
      </>}>
      <div>{rows.map((r, i) => <div key={i}>{r}</div>)}</div>
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml" style={{ display: 'none' }}
        onChange={(ev) => {
          const file = ev.target.files && ev.target.files[0];
          ev.target.value = '';
          if (file) uploadVariant(file);
        }} />
    </Window>
  );
}
