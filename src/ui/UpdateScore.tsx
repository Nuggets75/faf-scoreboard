import { useEffect, useRef, useState } from 'react';
import { addAsset, addSet, deleteSet, renameSet, setAText, setValue } from '../model/actions';
import { colorValue, fieldLabel, fieldTip, isRouted, layoutElements, list, orderedSets, param, resolveColor, teamLabel, WHITE } from '../model/model';
import type { Element, FieldDef, ScoreSet, ScoreValue, State } from '../model/types';
import { drawVariant } from '../render/renderer';
import type { Env } from '../render/renderer';
import { ColorControl } from './ColorPicker';
import { nextZ, NumberInput, useEditor, useFolded } from './common';
import { Caret, Download, Pencil, Plus, Trash, UploadArrow } from './icons';
import { ImportDialog } from './ImportDialog';

export function UpdateScore(props: { env: Env }) {
  const ctx = useEditor();
  const { s, apply } = ctx;
  const atexts = list(s.fields).filter((f) => f.type === 'atext');
  const sets = orderedSets(s);
  const [importing, setImporting] = useState(false);

  return (
    <div className="col col-right" data-testid="update-score">
      <div className="title">Update Score</div>
      <div className="hr" />
      {atexts.map((f) => (
        <div className={'ascore-row' + (ctx.eraser && ctx.hoverField === f.id ? ' red' : '')} key={f.id}>
          <span className="k" title={fieldTip(f)}>{fieldLabel(f)}</span>
          <input className="in right" value={s.atext[f.id] || ''} placeholder={fieldLabel(f)} maxLength={200} data-testid={'atext-' + f.n}
            onChange={(e) => apply(setAText(f.id, e.target.value))} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        </div>
      ))}
      {atexts.length > 0 && <div className="hr hr-thin" style={{ marginTop: 8 }} />}
      <div className="subtitle">
        <button className="btn square side-btn left" onClick={() => setImporting(true)} title="Import from Challonge or FAF tournaments" data-testid="import">
          <Download />
        </button>
        Score sets
        <button className="btn square side-btn" title="Add a score set" data-testid="add-set"
          onClick={() => apply(addSet(s).ops)}><Plus /></button>
      </div>
      {sets.map((set) => <SetBox key={set.id} set={set} env={props.env} />)}
      {!sets.length && (
        <div className="note" style={{ padding: '6px 18px', textAlign: 'center' }}>
          A score set holds one team's values: name, score, colour... Route it to a team to show it.
        </div>
      )}
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
    </div>
  );
}

function SetBox(props: { set: ScoreSet; env: Env }) {
  const ctx = useEditor();
  const { s, apply } = ctx;
  const { set } = props;
  const [isFolded, setFolded] = useFolded(ctx.project.id);
  const open = !isFolded(set.id);
  const setOpen = (o: boolean) => setFolded(set.id, !o);
  const [editing, setEditing] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const fields = list(s.fields).filter((f) => f.type !== 'atext');
  const routedTo = list(s.teams).filter((t) => s.routing[t.id] === set.id);

  function commitName() {
    if (editing === null) return;
    const name = editing.trim();
    if (!name || name === set.name) {
      setEditing(null);
      setErr('');
      return;
    }
    if (list(s.sets).some((x) => x.id !== set.id && x.name.toLowerCase() === name.toLowerCase())) {
      setErr('That name is taken.');
      return;
    }
    apply(renameSet(set.id, name));
    setEditing(null);
    setErr('');
  }

  return (
    <div className={'set' + (isRouted(s, set.id) ? ' routed' : '')} data-testid="set">
      <div className="set-head">
        <button className="icon-btn" onClick={() => setOpen(!open)} title={open ? 'Fold' : 'Unfold'}>
          <Caret size={11} style={{ transform: open ? 'none' : 'rotate(-90deg)' }} />
        </button>
        {editing !== null ? (
          <input className="in set-name" autoFocus value={editing} maxLength={40} data-testid="set-name"
            onChange={(e) => setEditing(e.target.value)} onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitName();
              if (e.key === 'Escape') { setEditing(null); setErr(''); }
            }} />
        ) : (
          <span className="name" onDoubleClick={() => setEditing(set.name)} title={set.name}>{set.name}</span>
        )}
        {routedTo.length > 0 && editing === null && <span className="tag">{routedTo.map(teamLabel).join(', ')}</span>}
        <button className="icon-btn" title="Rename" onClick={() => setEditing(set.name)} data-testid="rename-set"><Pencil size={15} /></button>
        <button className="icon-btn" title="Delete this score set" data-testid="delete-set"
          onClick={() => ctx.confirm(<>Delete {set.name}?<br />Its values are lost.</>, () => apply(deleteSet(s, set.id)))}>
          <Trash size={17} />
        </button>
      </div>
      {err && <div className="err" style={{ padding: '0 10px' }}>{err}</div>}
      {open && fields.map((f) => <ValueRow key={f.id} set={set} f={f} env={props.env} />)}
      {open && !fields.length && <div className="note" style={{ padding: '2px 10px' }}>No team fields yet.</div>}
    </div>
  );
}

function ValueRow(props: { set: ScoreSet; f: FieldDef; env: Env }) {
  const ctx = useEditor();
  const { s, apply, project } = ctx;
  const { set, f } = props;
  const v = set.values[f.id];
  const red = ctx.eraser && ctx.hoverField === f.id;
  const fileRef = useRef<HTMLInputElement>(null);
  const [isFolded, setFolded] = useFolded(project.id);
  const open = !isFolded(set.id + ':' + f.id);
  const put = (x: ScoreValue) => apply(setValue(set.id, f.id, x));
  const testId = 'val-' + f.type + f.n;

  if (f.type === 'cscore') {
    const n = f.elements || 1;
    const count = f.variants || 2;
    const arr = Array.isArray(v) ? v : [];
    const values: number[] = [];
    for (let k = 0; k < n; k++) {
      const x = Math.floor(Number(arr[k]) || 0);
      values.push(x >= 0 && x < count ? x : 0);
    }
    const look = variantLook(s, ctx.layoutId, f, set);
    return (
      <div className={'cs-box' + (red ? ' red' : '')} data-testid={testId}>
        <div className="cs-head" onClick={() => setFolded(set.id + ':' + f.id, open)} title={fieldTip(f)}>
          <Caret size={11} style={{ transform: open ? 'none' : 'rotate(-90deg)' }} /> <span className="cs-name">{fieldLabel(f)}</span>
          <span className="tag">0 to {count - 1}</span>
        </div>
        {open && values.map((cur, i) => (
          <div className="cs-line" key={i}>
            <span>{i + 1}</span>
            <VariantPick value={cur} count={count} look={look} env={props.env} testId={testId + '-' + (i + 1)}
              onChange={(x) => {
                const next = values.slice();
                next[i] = x;
                put(next);
              }} />
          </div>
        ))}
      </div>
    );
  }

  let control: React.ReactNode;
  if (f.type === 'score') {
    const num = typeof v === 'number' ? v : 0;
    control = (
      <span className="stepper">
        <button onClick={() => put(num - 1)} title="One less">-</button>
        <NumberInput value={num} min={-99999} max={99999} className="full" onCommit={put} />
        <button onClick={() => put(num + 1)} title="One more">+</button>
      </span>
    );
  } else if (f.type === 'color') {
    // white until a colour is picked
    const hex = colorValue(v);
    control = (
      <ColorControl value={{ hex }} shown={hex} pickerKey={set.id + ':' + f.id} testId={'color-' + f.n}
        onChange={(c) => put(c && c.hex ? c.hex : WHITE)} />
    );
  } else if (f.type === 'image') {
    const asset = typeof v === 'string' ? s.assets[v] : null;
    control = (
      <span className="file-in">
        <span className="fname" title={asset ? asset.name : ''}>{asset ? asset.name : 'No image'}</span>
        {asset && <button title="Remove the image" onClick={() => put(null)}>x</button>}
        <button title="Upload an image" onClick={() => fileRef.current?.click()}><UploadArrow /></button>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml" style={{ display: 'none' }}
          onChange={async (ev) => {
            const file = ev.target.files && ev.target.files[0];
            ev.target.value = '';
            if (!file) return;
            try {
              const a = await project.upload(file, 'image');
              apply(addAsset(a).concat(setValue(set.id, f.id, a.id)));
            } catch (err) {
              ctx.toast((err as Error).message || 'Upload failed', true);
            }
          }} />
      </span>
    );
  } else {
    // text and time
    control = (
      <input className="in right" value={typeof v === 'string' ? v : ''} maxLength={200}
        placeholder={f.type === 'time' ? '0:00' : fieldLabel(f)}
        onChange={(e) => put(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
    );
  }
  return (
    <div className={'val-row' + (red ? ' red' : '')} data-testid={testId}>
      <span className="k" title={fieldTip(f)}>{fieldLabel(f)}</span>
      <span className="v">{control}</span>
    </div>
  );

}

interface VariantLook { variants: (string | null)[]; tint: string | null }

// What a CScore's variants look like: the images of the field's first
// instance in this layout (the same score can be shown by several, with
// other images), of the team this set is shown in if it is placed for it,
// and that team's tint.
function variantLook(s: State, layoutId: string, field: FieldDef, scoreSet: ScoreSet): VariantLook {
  const l = s.layouts.byId[layoutId];
  const team = list(s.teams).find((t) => s.routing[t.id] === scoreSet.id);
  let first: Element | null = null;
  if (l) {
    const mine = layoutElements(l).filter((e) => e.fieldId === field.id);
    const pick = (es: Element[]) => es.slice().sort((a, b) => (a.inst || 0) - (b.inst || 0))[0] || null;
    first = pick(mine.filter((e) => !!team && e.teamId === team.id)) || pick(mine);
  }
  if (!first) return { variants: [], tint: null };
  return {
    variants: param(s, l, first, 'variants') || [],
    tint: resolveColor(s, param(s, l, first, 'tint'), team ? team.id : first.teamId, null),
  };
}

const PREVIEW = 20;

// One variant's picture, fitted into a line's height.
function VariantPreview(props: { variant: number; look: VariantLook; env: Env }) {
  const { s } = useEditor();
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const px = Math.round(PREVIEW * dpr);
    if (c.width !== px) c.width = px;
    if (c.height !== px) c.height = px;
    drawVariant(c, s, props.look.variants[props.variant] || null, props.variant, props.look.tint, props.env, dpr);
  });
  return <canvas ref={ref} className="vprev" style={{ width: PREVIEW, height: PREVIEW }} />;
}

// A round's outcome: picked by its picture from a list, or typed as its
// number. Either changes both.
function VariantPick(props: { value: number; count: number; look: VariantLook; env: Env; onChange: (v: number) => void; testId: string }) {
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<{ left: number; top: number; z: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    function outside(e: MouseEvent) {
      const t = e.target as Node;
      if (menu.current && !menu.current.contains(t) && btn.current && !btn.current.contains(t)) setOpen(null);
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(null);
    }
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  function toggle() {
    if (open) {
      setOpen(null);
      return;
    }
    const r = btn.current!.getBoundingClientRect();
    const height = Math.min(360, props.count * 30 + 8);
    const top = r.bottom + height + 4 > window.innerHeight ? r.top - height - 2 : r.bottom + 2;
    setOpen({ left: r.left, top, z: nextZ() + 200000 });
  }

  return (
    <span className="vpick" data-testid={props.testId}>
      <button ref={btn} className="vpick-btn" onClick={toggle} title="Pick the outcome by its picture" data-testid={props.testId + '-pick'}>
        <VariantPreview variant={props.value} look={props.look} env={props.env} />
        <Caret size={10} />
      </button>
      <NumberInput value={props.value} min={0} max={props.count - 1} className="vnum" testId={props.testId + '-num'} onCommit={props.onChange} />
      {open && (
        <div className="cs-menu" ref={menu} style={{ left: open.left, top: open.top, zIndex: open.z }} data-testid={props.testId + '-menu'}>
          {Array.from({ length: props.count }, (_, k) => (
            <button key={k} className={'opt' + (k === props.value ? ' on' : '')}
              onClick={() => {
                setOpen(null);
                if (k !== props.value) props.onChange(k);
              }}>
              <VariantPreview variant={k} look={props.look} env={props.env} />
              <span className="n">{k}</span>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
