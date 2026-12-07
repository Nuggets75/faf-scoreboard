import { route } from '../model/actions';
import { list, orderedSets, teamLabel } from '../model/model';
import { Select, useEditor } from './common';

// Which score set fills which team's fields. The same in every layout.
export function Routing() {
  const { s, apply } = useEditor();
  const teams = list(s.teams);
  const sets = orderedSets(s);
  return (
    <div className="panel routing" data-testid="routing">
      <div className="title">Routing</div>
      <div className="hr" />
      {teams.map((t) => {
        const cur = s.routing[t.id] && s.sets.byId[s.routing[t.id]] ? s.routing[t.id] : '';
        return (
          <div className="route-row" key={t.id}>
            <span className="k">{teamLabel(t)}</span>
            <Select value={cur} testId={'route-' + t.n} title={'The score set shown in ' + teamLabel(t) + "'s fields"}
              options={[{ value: '', label: 'None' }].concat(sets.map((x) => ({ value: x.id, label: x.name })))}
              onChange={(v) => apply(route(t.id, v || null))} />
          </div>
        );
      })}
      {!teams.length && <div className="note" style={{ padding: '6px 14px 10px', textAlign: 'center' }}>Add a team in the field setup.</div>}
      <div style={{ height: 6 }} />
    </div>
  );
}
