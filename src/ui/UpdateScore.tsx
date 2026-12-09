import { useRef, useState } from 'react';
import { addAsset, addSet, deleteSet, renameSet, setAText, setValue } from '../model/actions';
import { colorValue, fieldLabel, isRouted, list, orderedSets, teamLabel, WHITE } from '../model/model';
import type { FieldDef, ScoreSet, ScoreValue } from '../model/types';
import { ColorControl } from './ColorPicker';
import { NumberInput, useEditor } from './common';
import { Caret, Download, Pencil, Plus, Trash, UploadArrow } from './icons';
import { ImportDialog } from './ImportDialog';

export function UpdateScore() {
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
          <span className="k">{fieldLabel(f)}</span>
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
      {sets.map((set) => <SetBox key={set.id} set={set} />)}
      {!sets.length && (
        <div className="note" style={{ padding: '6px 18px', textAlign: 'center' }}>
          A score set holds one team's values: name, score, colour... Route it to a team to show it.
        </div>
      )}
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
    </div>
  );
}

function SetBox(props: { set: ScoreSet }) {
  const ctx = useEditor();
  const { s, apply } = ctx;
  const { set } = props;
  const [open, setOpen] = useState(true);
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
      {open && fields.map((f) => <ValueRow key={f.id} set={set} f={f} />)}
      {open && !fields.length && <div className="note" style={{ padding: '2px 10px' }}>No team fields yet.</div>}
    </div>
  );
}

function ValueRow(props: { set: ScoreSet; f: FieldDef }) {
  const ctx = useEditor();
  const { s, apply, project } = ctx;
  const { set, f } = props;
  const v = set.values[f.id];
  const red = ctx.eraser && ctx.hoverField === f.id;
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(true);
  const put = (x: ScoreValue) => apply(setValue(set.id, f.id, x));
  const testId = 'val-' + f.type + f.n;

  if (f.type === 'cscore') {
    const n = f.elements || 1;
    const arr = Array.isArray(v) ? v : [];
    return (
      <div className={'cs-box' + (red ? ' red' : '')} data-testid={testId}>
        <div className="cs-head" onClick={() => setOpen(!open)}>
          <Caret size={11} style={{ transform: open ? 'none' : 'rotate(-90deg)' }} /> {fieldLabel(f)}
          <span className="tag">0 to {(f.variants || 2) - 1}</span>
        </div>
        {open && Array.from({ length: n }, (_, i) => (
          <div className="cs-line" key={i}>
            <span>{i + 1}</span>
            <NumberInput value={Number(arr[i]) || 0} min={0} max={(f.variants || 2) - 1} className="full"
              onCommit={(x) => {
                const next: number[] = [];
                for (let k = 0; k < n; k++) next.push(Number(arr[k]) || 0);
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
      <span className="k">{fieldLabel(f)}</span>
      <span className="v">{control}</span>
    </div>
  );
}
