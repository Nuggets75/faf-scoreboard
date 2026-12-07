import { useState } from 'react';
import { addField, addTeam, deleteField, deleteTeam, placeField } from '../model/actions';
import { fieldConsequences, fieldLabel, list, placedInLayout, teamLabel, TYPE_LABEL } from '../model/model';
import type { FieldDef, FieldType, Team } from '../model/types';
import { useEditor, Window } from './common';
import { Arrow, Eraser, Plus, Trash } from './icons';

function plural(n: number, one: string, many: string): string {
  return n + ' ' + (n === 1 ? one : many);
}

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

  function fieldButton(f: FieldDef, team?: Team) {
    const placeable = f.type !== 'color';
    const placed = placeable && placedInLayout(layout, f.id, team ? team.id : undefined);
    const red = eraser && hoverField === f.id;
    return (
      <button key={f.id + (team ? team.id : '')} className={'btn field-btn' + (red ? ' danger-hover' : '')}
        data-testid={'field-' + (team ? 't' + team.n + '-' : '') + TYPE_LABEL[f.type].toLowerCase() + f.n}
        title={eraser ? 'Delete ' + fieldLabel(f) : placeable ? 'Add ' + (team ? teamLabel(team) + ' - ' : '') + fieldLabel(f) + ' to the scoreboard' : 'A colour for tinting text and images'}
        style={!placeable ? { justifyContent: 'center', cursor: eraser ? 'crosshair' : 'default' } : undefined}
        onMouseEnter={() => eraser && setHoverField(f.id)}
        onMouseLeave={() => eraser && setHoverField(null)}
        onClick={() => {
          if (eraser) askDelete(f);
          else if (placeable) place(f, team);
        }}>
        {fieldLabel(f)}
        {placeable && <Arrow size={18} />}
        {placed && <span className="dot" title="On the scoreboard in this layout" />}
      </button>
    );
  }

  const [cscoreDialog, setCscoreDialog] = useState(false);

  function add(type: FieldType) {
    if (type === 'cscore') {
      setCscoreDialog(true);
      return;
    }
    apply(addField(s, type));
  }

  return (
    <div className={'col' + (eraser ? ' eraser-on' : '')} data-testid="field-setup">
      <div className="title">Field Setup</div>
      <div className="hr" />
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 22px' }}>
        <button className="btn" style={{ width: 96 }} onClick={() => apply(addField(s, 'atext'))} data-testid="add-atext"
          title="A text that does not belong to a team: the stage, the round...">AText <Plus /></button>
        <button className={'btn square' + (eraser ? ' eraser-active' : '')} disabled={!fields.length} title="Delete fields"
          data-testid="eraser" onClick={() => { setEraser(!eraser); setHoverField(null); }}><Eraser /></button>
      </div>
      <div className="hr hr-thin" />
      <div className="subtitle">Add to teams</div>
      <div className="btn-grid">
        {(['text', 'score', 'time', 'cscore', 'image', 'color'] as FieldType[]).map((t) => (
          <button key={t} className="btn" disabled={!teams.length} onClick={() => add(t)} data-testid={'add-' + t}
            title={teams.length ? 'Add a ' + TYPE_LABEL[t] + ' field to every team' : 'Add a team first'}>
            {TYPE_LABEL[t]} <Plus />
          </button>
        ))}
      </div>
      {atexts.length > 0 && (
        <>
          <div className="hr hr-thin" style={{ marginTop: 6 }} />
          <div className="btn-grid" style={{ paddingTop: 10, paddingBottom: 10 }}>{atexts.map((f) => fieldButton(f))}</div>
        </>
      )}
      <div className="hr hr-thin" style={{ marginTop: atexts.length ? 0 : 6 }} />
      <div className="subtitle">
        Teams
        <button className="btn square side-btn" onClick={() => apply(addTeam(s))} title="Add a team" data-testid="add-team"><Plus /></button>
      </div>
      {teams.map((t) => {
        const count = Object.values(s.layouts.byId).reduce((a, l) => a + Object.values(l.elements).filter((e) => e.teamId === t.id).length, 0);
        return (
          <div className="team-box" key={t.id} data-testid={'team-' + t.n}>
            <div className="head">
              {teamLabel(t)}
              <button className="icon-btn" title={'Delete ' + teamLabel(t)} data-testid={'delete-team-' + t.n}
                onClick={() => ctx.confirm(
                  <>Deleting {teamLabel(t)} will delete its {plural(count, 'element', 'elements')} from every layout. The fields and score sets stay.</>,
                  () => apply(deleteTeam(s, t.id)),
                )}><Trash size={20} /></button>
            </div>
            <div className="btn-grid">
              {teamFields.map((f) => fieldButton(f, t))}
            </div>
          </div>
        );
      })}
      {!teams.length && teamFields.length > 0 && (
        <div className="note" style={{ padding: '4px 22px' }}>The team fields are kept: add a team to use them again.</div>
      )}
      {cscoreDialog && <CreateCScore onClose={() => setCscoreDialog(false)} />}
    </div>
  );
}

// Elements and variants are fixed once the field exists: fewer of either
// later would leave score data without a place.
function CreateCScore(props: { onClose: () => void }) {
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
    <Window title="Create CScore" x={987} y={249} width={238} onClose={props.onClose} modal className="center-text" testId="create-cscore">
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
