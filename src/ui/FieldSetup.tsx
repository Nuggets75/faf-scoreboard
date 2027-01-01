import { useState } from 'react';
import { addField, addTeam, deleteField, deleteTeam, placeField, renameField } from '../model/actions';
import { fieldConsequences, fieldLabel, fieldTip, list, placedInLayout, plural, teamLabel, TYPE_LABEL } from '../model/model';
import type { FieldDef, FieldType, Team } from '../model/types';
import { useEditor, Window } from './common';
import { Arrow, Caret, Eraser, Pencil, Plus, Trash } from './icons';

export function FieldSetup() {
  const ctx = useEditor();
  const { s, apply, layoutId, eraser, setEraser, hoverField, setHoverField } = ctx;
  const fields = list(s.fields);
  const teams = list(s.teams);
  const atexts = fields.filter((f) => f.type === 'atext');
  const teamFields = fields.filter((f) => f.type !== 'atext');
  const layout = s.layouts.byId[layoutId];

  function askDelete(f: FieldDef) {
    const c = fieldConsequences(s, f.id);
    const data = f.type === 'atext'
      ? (c.sets ? ' and its text will be lost permanently.' : '.')
      : ' and its score data from ' + plural(c.sets, 'team', 'teams') + ' will be lost permanently.';
    ctx.confirm(
      <>Deleting {fieldLabel(f)} will delete {plural(c.elements, 'element', 'elements')} from {plural(c.layouts, 'layout', 'layouts')}{data}</>,
      () => {
        apply(deleteField(s, f.id));
        setHoverField(null);
      },
    );
  }

  function place(f: FieldDef, team?: Team) {
    const r = placeField(s, layoutId, f.id, team ? team.id : undefined);
    apply(r.ops);
    ctx.select(r.id);
  }

  // A field's name is the same for every team: it is renamed on the AText
  // button or on the first team's button only.
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  function commitRename() {
    if (!renaming) return;
    const f = s.fields.byId[renaming.id];
    const name = renaming.name.trim();
    setRenaming(null);
    if (!f || name === fieldLabel(f)) return;
    if (name && fields.some((x) => x.id !== f.id && fieldLabel(x).toLowerCase() === name.toLowerCase())) {
      ctx.toast('Another field is called ' + name + ' already', true);
      return;
    }
    apply(renameField(f.id, name));
  }

  function fieldButton(f: FieldDef, team?: Team) {
    const placeable = f.type !== 'color';
    const placed = placeable && placedInLayout(layout, f.id, team ? team.id : undefined);
    const red = eraser && hoverField === f.id;
    const renamable = !eraser && (f.type === 'atext' || (!!team && !!teams.length && team.id === teams[0].id));
    const key = f.id + (team ? team.id : '');
    const testId = 'field-' + (team ? 't' + team.n + '-' : '') + TYPE_LABEL[f.type].toLowerCase() + f.n;
    if (renaming && renaming.id === f.id && renamable) {
      return (
        <input key={key} className="in left field-name-in" autoFocus value={renaming.name} maxLength={40} data-testid="field-name"
          placeholder={TYPE_LABEL[f.type] + ' ' + f.n} title="Empty: its own name again" onFocus={(e) => e.target.select()}
          onChange={(e) => setRenaming({ id: f.id, name: e.target.value })} onBlur={commitRename}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitRename();
            if (e.key === 'Escape') setRenaming(null);
          }} />
      );
    }
    const what = placeable ? 'Click: add ' + (team ? teamLabel(team) + ' - ' : '') + fieldLabel(f) + ' to the scoreboard' : 'A colour for tinting text and images';
    return (
      <span key={key} className="field-cell">
        <button className={'btn field-btn' + (red ? ' danger-hover' : '') + (renamable ? ' renamable' : '')} data-testid={testId}
          title={fieldTip(f) + '\n' + (eraser ? 'Click: delete it' : what)}
          style={!placeable ? { cursor: eraser ? 'crosshair' : 'default' } : undefined}
          onMouseEnter={() => eraser && setHoverField(f.id)}
          onMouseLeave={() => eraser && setHoverField(null)}
          onClick={() => {
            if (eraser) askDelete(f);
            else if (placeable) place(f, team);
          }}>
          <span className="fname">{fieldLabel(f)}</span>
          {placeable && <Arrow size={18} />}
          {placed && <span className="dot" title="On the scoreboard in this layout" />}
        </button>
        {renamable && (
          <button className="icon-btn rename" title={'Rename ' + fieldLabel(f) + (team ? ' (for every team)' : '')} data-testid={'rename-' + testId}
            onClick={() => setRenaming({ id: f.id, name: fieldLabel(f) })}><Pencil size={13} /></button>
        )}
      </span>
    );
  }

  const [cscoreDialog, setCscoreDialog] = useState<{ x: number; y: number } | null>(null);
  const [folded, setFolded] = useState<Record<string, boolean>>({});

  function add(type: FieldType, ev?: React.MouseEvent) {
    if (type === 'cscore') {
      // the dialog opens right next to the button that asked for it
      const r = (ev && (ev.currentTarget as HTMLElement).getBoundingClientRect()) || { right: 260, top: 200 };
      setCscoreDialog({ x: Math.min(window.innerWidth - 250, r.right + 10), y: Math.max(10, Math.min(window.innerHeight - 220, r.top - 40)) });
      return;
    }
    apply(addField(s, type));
  }

  return (
    <div className={'col fs' + (eraser ? ' eraser-on' : '')} data-testid="field-setup">
      <div className="fs-fixed">
        <div className="title">Field Setup</div>
        <div className="hr" />
        <div className="fs-row">
          <button className="btn" style={{ width: 96 }} onClick={() => apply(addField(s, 'atext'))} data-testid="add-atext"
            title="A text that does not belong to a team: the stage, the round...">AText <Plus /></button>
          <button className={'btn square' + (eraser ? ' eraser-active' : '')} disabled={!fields.length} title="Delete fields"
            data-testid="eraser" onClick={() => { setEraser(!eraser); setHoverField(null); }}><Eraser /></button>
        </div>
        <div className="hr hr-thin" />
        <div className="subtitle">Add to teams</div>
        <div className="btn-grid">
          {(['text', 'score', 'time', 'cscore', 'image', 'color'] as FieldType[]).map((t) => (
            <button key={t} className="btn" disabled={!teams.length} onClick={(ev) => add(t, ev)} data-testid={'add-' + t}
              title={teams.length ? 'Add a ' + TYPE_LABEL[t] + ' field to every team' : 'Add a team first'}>
              {TYPE_LABEL[t]} <Plus />
            </button>
          ))}
        </div>
        <div className="hr hr-thin" style={{ marginTop: 6 }} />
      </div>
      <div className="fs-scroll" data-testid="fs-scroll">
        {atexts.length > 0 && (
          <>
            <div className="btn-grid" style={{ paddingTop: 10, paddingBottom: 10 }}>{atexts.map((f) => fieldButton(f))}</div>
            <div className="hr hr-thin" />
          </>
        )}
        <div className="subtitle">
          Teams
          <button className="btn square side-btn" onClick={() => apply(addTeam(s))} title="Add a team" data-testid="add-team"><Plus /></button>
        </div>
        {teams.map((t) => {
          const count = Object.values(s.layouts.byId).reduce((a, l) => a + Object.values(l.elements).filter((e) => e.teamId === t.id).length, 0);
          const open = !folded[t.id];
          return (
            <div className={'team-box' + (open ? '' : ' folded')} key={t.id} data-testid={'team-' + t.n}>
              <div className="head">
                <button className="icon-btn fold" onClick={() => setFolded({ ...folded, [t.id]: open })} title={open ? 'Fold' : 'Unfold'}
                  data-testid={'fold-team-' + t.n}>
                  <Caret size={11} style={{ transform: open ? 'none' : 'rotate(-90deg)' }} />
                </button>
                {teamLabel(t)}
                <button className="icon-btn trash" title={'Delete ' + teamLabel(t)} data-testid={'delete-team-' + t.n}
                  onClick={() => ctx.confirm(
                    <>Deleting {teamLabel(t)} will delete its {plural(count, 'element', 'elements')} from every layout. The fields and score sets stay; the teams after it move up a number.</>,
                    () => apply(deleteTeam(s, t.id)),
                  )}><Trash size={20} /></button>
              </div>
              {open && (
                <div className="btn-grid">
                  {teamFields.map((f) => fieldButton(f, t))}
                </div>
              )}
            </div>
          );
        })}
        {!teams.length && teamFields.length > 0 && (
          <div className="note" style={{ padding: '4px 22px' }}>The team fields are kept: add a team to use them again.</div>
        )}
      </div>
      {cscoreDialog && <CreateCScore x={cscoreDialog.x} y={cscoreDialog.y} onClose={() => setCscoreDialog(null)} />}
    </div>
  );
}

// Elements and variants are fixed once the field exists: fewer of either
// later would leave score data without a place.
function CreateCScore(props: { x: number; y: number; onClose: () => void }) {
  const { s, apply } = useEditor();
  const [elements, setElements] = useState('');
  const [variants, setVariants] = useState('');
  const [err, setErr] = useState('');
  function create() {
    const e = parseInt(elements, 10);
    const v = parseInt(variants, 10);
    if (!(e >= 1 && e <= 30)) return setErr('Elements: 1 to 30.');
    if (!(v >= 2 && v <= 12)) return setErr('Variants: 2 to 12.');
    apply(addField(s, 'cscore', { elements: e, variants: v }));
    props.onClose();
  }
  return (
    <Window title="Create CScore" x={props.x} y={props.y} width={238} onClose={props.onClose} modal className="center-text" testId="create-cscore">
      <div className="form-row"><span title="For example 2 for a best of three, 5 for five Swiss rounds">Elements ("rounds"):</span>
        <input className="in" autoFocus value={elements} data-testid="cs-elements" onChange={(ev) => setElements(ev.target.value.replace(/\D/g, '').slice(0, 2))} /></div>
      <div className="form-row"><span title="For example 2 (empty, win) or 4 (unplayed, win, loss, draw)">Variants ("outcomes"):</span>
        <input className="in" value={variants} data-testid="cs-variants" onChange={(ev) => setVariants(ev.target.value.replace(/\D/g, '').slice(0, 2))}
          onKeyDown={(ev) => { if (ev.key === 'Enter') create(); }} /></div>
      <div className="note">Both are fixed once the field is created.</div>
      {err && <div className="err">{err}</div>}
      <button className="btn center" style={{ margin: '8px auto 0', display: 'flex' }} onClick={create} data-testid="cs-create">CREATE</button>
    </Window>
  );
}
