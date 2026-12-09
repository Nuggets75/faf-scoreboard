import { useEffect, useRef, useState } from 'react';
import { route } from '../model/actions';
import { list, orderedSets, teamLabel } from '../model/model';
import type { State, Team } from '../model/types';
import { nextZ, useEditor } from './common';
import { Caret } from './icons';

// The team numbers a score set is routed to.
function routedTo(s: State, setId: string): number[] {
  return list(s.teams).filter((t) => s.routing[t.id] === setId).map((t) => t.n);
}

// Which score set fills which team's fields. The same in every layout. A set
// fills one team at a time: picking a set another team shows swaps the two.
export function Routing() {
  const { s } = useEditor();
  const teams = list(s.teams);
  return (
    <div className="panel routing" data-testid="routing">
      <div className="title">Routing</div>
      <div className="hr" />
      <div className="route-list">
        {teams.map((t) => <RouteRow key={t.id} team={t} />)}
        {!teams.length && <div className="note" style={{ padding: '6px 14px 10px', textAlign: 'center' }}>Add a team in the field setup.</div>}
      </div>
    </div>
  );
}

function RouteRow(props: { team: Team }) {
  const { s, apply } = useEditor();
  const t = props.team;
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<{ left: number; top: number; width: number; z: number } | null>(null);
  const cur = s.routing[t.id] && s.sets.byId[s.routing[t.id]] ? s.sets.byId[s.routing[t.id]] : null;

  useEffect(() => {
    if (!open) return;
    function outside(e: MouseEvent) {
      const target = e.target as Node;
      if (menu.current && !menu.current.contains(target) && btn.current && !btn.current.contains(target)) setOpen(null);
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
    const sets = orderedSets(s).length + 1;
    const height = Math.min(320, sets * 30 + 8);
    const top = r.bottom + height + 4 > window.innerHeight ? r.top - height - 2 : r.bottom + 2;
    setOpen({ left: r.left, top, width: r.width, z: nextZ() + 200000 });
  }

  function pick(setId: string | null) {
    apply(route(s, t.id, setId));
    setOpen(null);
  }

  return (
    <div className="route-row">
      <span className="k">{teamLabel(t)}</span>
      <button ref={btn} className="route-pick" onClick={toggle} data-testid={'route-' + t.n}
        title={'The score set shown in ' + teamLabel(t) + "'s fields"}>
        <Caret className="caret" />
        <span className="v">{cur ? cur.name : 'None'}</span>
      </button>
      {open && (
        <div className="route-menu" ref={menu} style={{ left: open.left, top: open.top, minWidth: open.width, zIndex: open.z }}
          data-testid={'route-menu-' + t.n}>
          <button className={'opt' + (!cur ? ' on' : '')} onClick={() => pick(null)}><span className="tn" />None</button>
          {orderedSets(s).map((set) => {
            const nums = routedTo(s, set.id);
            return (
              <button key={set.id} className={'opt' + (cur && cur.id === set.id ? ' on' : '')} onClick={() => pick(set.id)}
                title={nums.length ? 'Shown in Team ' + nums.join(', Team ') : 'Not shown in any team'}>
                <span className="tn">{nums.join(' ')}</span>{set.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
