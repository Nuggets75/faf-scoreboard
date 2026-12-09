import { useMemo, useState } from 'react';
import { applyOps } from '../../shared/ops.js';
import { addField, addSet, addTeam, renameSet, route, setAText, setValue } from '../model/actions';
import { fieldLabel, list, plural, uniqueName } from '../model/model';
import type { FieldDef, FieldType, Op, State } from '../model/types';
import { Select, useEditor, Window } from './common';

interface ImportTeam { id: string; name: string; seed: number; players: string[] }
interface ImportMatch {
  id: string; stage: string; round: number; label: string; team1: string | null; team2: string | null;
  score1: number | null; score2: number | null; bo: number | null; winner: string | null; state: string;
}
interface ImportData {
  source: string; name: string; url: string; type: string; rounds: number; teams: ImportTeam[]; matches: ImportMatch[];
  players?: { id: string; name: string }[];
}

const KEY_STORE = 'fafsb-challonge-key';
const NEW = '__new__';

type RowKey = 'names' | 'score' | 'bestof' | 'swiss' | 'tname' | 'round';
interface Row { on: boolean; target: string }

function readKey(): string {
  try {
    return localStorage.getItem(KEY_STORE) || '';
  } catch (e) {
    return '';
  }
}

// Reads a tournament from Challonge or the FAF tournament site, creates the
// fields chosen from what was found, and fills one score set per team.
export function ImportDialog(props: { onClose: () => void }) {
  const ctx = useEditor();
  const [source, setSource] = useState<'faf' | 'challonge'>('faf');
  const [url, setUrl] = useState('');
  const [apiKey, setApiKey] = useState(readKey);
  const [data, setData] = useState<ImportData | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function load() {
    setBusy(true);
    setErr('');
    try {
      if (source === 'challonge') {
        try {
          if (apiKey) localStorage.setItem(KEY_STORE, apiKey);
        } catch (e) {
          // not kept, fine
        }
      }
      const res = await fetch('/api/import/' + source, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, apiKey: source === 'challonge' ? apiKey : undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Import failed (' + res.status + ')');
      if (!(body.teams && body.teams.length) && !(body.players && body.players.length)) throw new Error('The tournament has no teams or players yet.');
      setData(body);
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }

  const x = Math.max(10, Math.round((window.innerWidth - 640) / 2));
  return (
    <Window title="Import tournament" x={x} y={40} width={640} onClose={props.onClose} modal className="import" testId="import-dialog">
      {!data ? (
        <div className="form-col">
          <div className="tabs">
            <button className={'btn' + (source === 'faf' ? ' on' : '')} onClick={() => setSource('faf')} data-testid="src-faf">FAF tournaments</button>
            <button className={'btn' + (source === 'challonge' ? ' on' : '')} onClick={() => setSource('challonge')} data-testid="src-challonge">Challonge</button>
          </div>
          <input className="in full left" autoFocus value={url} data-testid="import-url"
            placeholder={source === 'faf' ? 'https://tournaments.faforever.com/t/...' : 'https://challonge.com/...'}
            onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && url.trim()) load(); }} />
          {source === 'challonge' && (
            <>
              <input className="in full left" type="password" value={apiKey} placeholder="Challonge API key" data-testid="import-key"
                onChange={(e) => setApiKey(e.target.value.trim())} />
              <div className="note">Challonge needs an API key: challonge.com, Settings, Developer API. It is kept in this browser only.</div>
            </>
          )}
          {err && <div className="err" data-testid="import-error">{err}</div>}
          <button className="btn center" disabled={busy || !url.trim()} onClick={load} data-testid="import-load">{busy ? 'LOADING...' : 'LOAD'}</button>
        </div>
      ) : (
        <Mapping data={data} onDone={(msg) => { ctx.toast(msg); props.onClose(); }} onBack={() => setData(null)} />
      )}
    </Window>
  );
}

function wins(m: ImportMatch, teamId: string): number {
  const v = m.team1 === teamId ? m.score1 : m.team2 === teamId ? m.score2 : null;
  return typeof v === 'number' && v > 0 ? v : 0;
}

function matchBo(m: ImportMatch): number | null {
  if (m.bo && m.bo > 1) return m.bo;
  const top = Math.max(m.score1 || 0, m.score2 || 0);
  return top > 1 ? top * 2 - 1 : null;
}

// A field's size, asked for like when a CScore is created by hand.
interface Size { elements: number; variants: number }

function SizeInputs(props: { size: Size; onChange: (s: Size) => void; testId: string }) {
  const num = (v: string, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number(v.replace(/\D/g, '')) || lo));
  return (
    <div className="vmaps" data-testid={props.testId}>
      <label className="vmap">Elements ("rounds")
        <input className="in small" value={props.size.elements} onChange={(e) => props.onChange({ ...props.size, elements: num(e.target.value, 1, 30) })} />
      </label>
      <label className="vmap">Variants ("outcomes")
        <input className="in small" value={props.size.variants} onChange={(e) => props.onChange({ ...props.size, variants: num(e.target.value, 2, 12) })} />
      </label>
    </div>
  );
}

function Mapping(props: { data: ImportData; onDone: (msg: string) => void; onBack: () => void }) {
  const { s, apply } = useEditor();
  const players = props.data.players || [];
  // a field of single players, no teams yet: the players can be the teams
  const [asTeams, setAsTeams] = useState(props.data.teams.length === 0 && players.length > 0);
  const data: ImportData = asTeams
    ? { ...props.data, teams: players.map((p, i) => ({ id: p.id, name: p.name, seed: i + 1, players: [p.name] })) }
    : props.data;
  const teamName: Record<string, string> = {};
  for (const t of data.teams) teamName[t.id] = t.name;

  const playable = data.matches.filter((m) => m.team1 && m.team2);
  const rank: Record<string, number> = { live: 0, open: 1, pending: 2, done: 3 };
  const matchList = playable.slice().sort((a, b) => (rank[a.state] - rank[b.state]) || 0);
  const firstMatch = matchList.find((m) => m.state === 'live' || m.state === 'open');
  const [matchId, setMatchId] = useState(firstMatch ? firstMatch.id : '');
  const match = playable.find((m) => m.id === matchId) || null;

  const bos = useMemo(() => {
    const seen: number[] = [];
    for (const m of data.matches) {
      const b = matchBo(m);
      if (b && seen.indexOf(b) < 0) seen.push(b);
    }
    return seen.sort((a, b) => a - b);
  }, [data]);
  const [bo, setBo] = useState<number>(() => (match && matchBo(match)) || bos[bos.length - 1] || 3);
  const swissMatches = data.matches.filter((m) => m.stage === 'swiss');
  const rounds = data.rounds || swissMatches.reduce((a, m) => Math.max(a, m.round), 0);
  const [bestSize, setBestSize] = useState<Size>({ elements: Math.ceil(bo / 2), variants: 2 });
  const [swissSize, setSwissSize] = useState<Size>({ elements: Math.max(1, rounds), variants: 4 });
  // players of a team, each into a field of its own (Player 1, Player 2...)
  const maxPlayers = asTeams ? 0 : data.teams.reduce((a, t) => Math.max(a, t.players.length), 0);
  const playerRowsWanted = data.teams.some((t) => t.players.length > 1 || (t.players.length === 1 && t.players[0] !== t.name)) ? maxPlayers : 0;
  const [playerRows, setPlayerRows] = useState<Row[]>(() => Array.from({ length: playerRowsWanted }, () => ({ on: false, target: NEW })));
  const hasScores = data.matches.some((m) => m.score1 !== null || m.score2 !== null);

  const byType = (types: FieldType[]) => list(s.fields).filter((f) => types.indexOf(f.type) >= 0);
  const firstOf = (types: FieldType[]) => {
    const f = byType(types)[0];
    return f ? f.id : NEW;
  };

  const [rows, setRows] = useState<Record<RowKey, Row>>(() => ({
    names: { on: true, target: firstOf(['text']) },
    score: { on: hasScores, target: firstOf(['score']) },
    bestof: { on: false, target: NEW },
    swiss: { on: swissMatches.length > 0, target: NEW },
    tname: { on: true, target: firstOf(['atext']) },
    round: { on: true, target: NEW },
  }));
  const [variants, setVariants] = useState({ unplayed: 0, win: 1, loss: 2, draw: 3 });
  const [scope, setScope] = useState<'all' | 'match'>(data.teams.length > 16 ? 'match' : 'all');
  const [doRoute, setDoRoute] = useState(true);

  function setRow(k: RowKey, v: Partial<Row>) {
    setRows({ ...rows, [k]: { ...rows[k], ...v } });
  }

  function targets(types: FieldType[], newLabel: string) {
    return [{ value: NEW, label: newLabel }].concat(byType(types).map((f) => ({
      value: f.id,
      label: fieldLabel(f) + (f.type === 'cscore' ? ' (' + f.elements + ' x ' + f.variants + ')' : ''),
    })));
  }

  function pick(k: RowKey, label: React.ReactNode, types: FieldType[], newLabel: string, extra?: React.ReactNode) {
    return (
      <div className="pick" data-testid={'pick-' + k}>
        <input type="checkbox" checked={rows[k].on} onChange={(e) => setRow(k, { on: e.target.checked })} />
        <span>{label}{extra}</span>
        <Select value={rows[k].target} options={targets(types, newLabel)} onChange={(v) => setRow(k, { target: v })} />
      </div>
    );
  }

  function matchText(m: ImportMatch): string {
    const sc = m.score1 !== null || m.score2 !== null ? ' (' + (m.score1 || 0) + ' - ' + (m.score2 || 0) + ')' : '';
    const st = m.state === 'live' ? ', live' : m.state === 'done' ? ', played' : '';
    return m.label + ': ' + teamName[m.team1 || ''] + ' vs ' + teamName[m.team2 || ''] + sc + st;
  }

  function run() {
    let w: State = s;
    const all: Op[] = [];
    const go = (ops: Op[]) => {
      all.push(...ops);
      w = applyOps(w, ops) as State;
    };
    // the fields: an existing one, or a new one
    const field = (k: RowKey, type: FieldType, extra?: { elements: number; variants: number }): FieldDef | null => {
      if (!rows[k].on) return null;
      if (rows[k].target !== NEW && w.fields.byId[rows[k].target]) return w.fields.byId[rows[k].target];
      const ops = addField(w, type, extra);
      go(ops);
      return w.fields.byId[ops[0].p[2]];
    };
    const fNames = field('names', 'text');
    const fPlayers: (FieldDef | null)[] = playerRows.slice(0, playerRowsWanted).map((r) => {
      if (!r.on) return null;
      if (r.target !== NEW && w.fields.byId[r.target]) return w.fields.byId[r.target];
      const ops = addField(w, 'text');
      go(ops);
      return w.fields.byId[ops[0].p[2]];
    });
    const fScore = hasScores ? field('score', 'score') : null;
    const fBest = field('bestof', 'cscore', bestSize);
    const fSwiss = swissMatches.length ? field('swiss', 'cscore', swissSize) : null;
    const fName = field('tname', 'atext');
    const fRound = match ? field('round', 'atext') : null;

    if (fName) go(setAText(fName.id, data.name));
    if (fRound && match) go(setAText(fRound.id, match.label));

    // one score set per team, by name: a second import updates the same sets
    const scoped = scope === 'match' && match ? data.teams.filter((t) => t.id === match.team1 || t.id === match.team2) : data.teams;
    const setOf: Record<string, string> = {};
    let created = 0;
    let updated = 0;
    for (const t of scoped) {
      let set = list(w.sets).find((x) => x.name.toLowerCase() === t.name.toLowerCase());
      if (set) updated++;
      else {
        const r = addSet(w);
        go(r.ops);
        go(renameSet(r.id, uniqueName(t.name || 'Team', list(w.sets).map((x) => x.name))));
        set = w.sets.byId[r.id];
        created++;
      }
      setOf[t.id] = set.id;
      if (fNames) go(setValue(set.id, fNames.id, t.name));
      fPlayers.forEach((f, i) => {
        if (f) go(setValue(set.id, f.id, t.players[i] || ''));
      });
      const inMatch = match && (match.team1 === t.id || match.team2 === t.id);
      const won = inMatch && match ? wins(match, t.id) : 0;
      // a numeric score, or wins as filled elements of a counter
      const asCounter = (f: FieldDef, n: number) => {
        const arr: number[] = [];
        for (let i = 0; i < (f.elements || 1); i++) arr.push(i < n ? Math.min(1, (f.variants || 2) - 1) : 0);
        return arr;
      };
      if (fScore && inMatch) go(setValue(set.id, fScore.id, fScore.type === 'cscore' ? asCounter(fScore, won) : won));
      if (fBest && inMatch) go(setValue(set.id, fBest.id, asCounter(fBest, won)));
      if (fSwiss) {
        const mine = swissMatches.filter((m) => (m.team1 === t.id || m.team2 === t.id) && m.state === 'done').sort((a, b) => a.round - b.round);
        const top = (fSwiss.variants || 4) - 1;
        const arr: number[] = [];
        for (let i = 0; i < (fSwiss.elements || 1); i++) {
          const m = mine[i];
          let v = variants.unplayed;
          if (m) {
            if (m.winner === t.id) v = variants.win;
            else if (m.winner) v = variants.loss;
            else {
              const own = wins(m, t.id);
              const them = m.team1 === t.id ? m.score2 || 0 : m.score1 || 0;
              v = own > them ? variants.win : own < them ? variants.loss : variants.draw;
            }
          }
          arr.push(Math.max(0, Math.min(top, v)));
        }
        go(setValue(set.id, fSwiss.id, arr));
      }
    }

    if (doRoute && match && match.team1 && match.team2 && setOf[match.team1] && setOf[match.team2]) {
      while (list(w.teams).length < 2) go(addTeam(w));
      const teams = list(w.teams);
      go(route(w, teams[0].id, setOf[match.team1]));
      go(route(w, teams[1].id, setOf[match.team2]));
    }
    if (all.length) apply(all);
    props.onDone('Imported: ' + created + ' score set' + (created === 1 ? '' : 's') + ' created' + (updated ? ', ' + updated + ' updated' : ''));
  }

  const variantInput = (k: keyof typeof variants, label: string) => (
    <label className="vmap">{label}
      <input className="in small" value={variants[k]} onChange={(e) => setVariants({ ...variants, [k]: Math.max(0, Math.min(11, Number(e.target.value.replace(/\D/g, '')) || 0)) })} />
    </label>
  );

  return (
    <div className="form-col" data-testid="import-mapping">
      <div className="imp-head">
        <span className="grow"><b>{data.name}</b><br /><span className="note">{plural(data.teams.length, 'team', 'teams')}, {plural(data.matches.length, 'match', 'matches')}{rounds ? ', ' + plural(rounds, 'swiss round', 'swiss rounds') : ''}</span></span>
        <button className="btn" onClick={props.onBack}>BACK</button>
      </div>

      {players.length > 0 && props.data.teams.length === 0 && (
        <div className="pick" data-testid="import-players-as-teams">
          <input type="checkbox" checked={asTeams} onChange={(e) => setAsTeams(e.target.checked)} />
          <span>No teams yet: import the {players.length} players as teams (1v1)</span>
          <span />
        </div>
      )}

      <h4>Match</h4>
      <Select className="match-select wide-select" value={matchId} testId="import-match"
        options={[{ value: '', label: 'No match: names and records only' }].concat(matchList.map((m) => ({ value: m.id, label: matchText(m) })))}
        onChange={(v) => {
          setMatchId(v);
          const m = playable.find((x) => x.id === v);
          const b = m && matchBo(m);
          if (b) {
            setBo(b);
            setBestSize({ ...bestSize, elements: Math.ceil(b / 2) });
          }
        }} />

      <h4>Fields</h4>
      <div className="note">Use a field you have, or create a new one for every team.</div>
      {pick('names', 'Team names', ['text'], 'New Text field')}
      {playerRows.slice(0, playerRowsWanted).map((r, i) => (
        <div className="pick" key={'p' + i} data-testid={'pick-player-' + (i + 1)}>
          <input type="checkbox" checked={r.on} onChange={(e) => setPlayerRows(playerRows.map((x, k) => (k === i ? { ...x, on: e.target.checked } : x)))} />
          <span>Player {i + 1} name</span>
          <Select value={r.target} options={targets(['text'], 'New Text field')}
            onChange={(v) => setPlayerRows(playerRows.map((x, k) => (k === i ? { ...x, target: v } : x)))} />
        </div>
      ))}
      {hasScores && pick('score', 'Match score', ['score', 'cscore'], 'New Score field', <span className="note"> (a counter shows wins)</span>)}
      {pick('bestof', <>Best of <select className="inline-select" value={bo}
        onChange={(e) => {
          const b = Number(e.target.value);
          setBo(b);
          setBestSize({ ...bestSize, elements: Math.ceil(b / 2) });
        }}>
        {(bos.length ? bos : [3, 5, 7]).map((b) => <option key={b} value={b}>{b}</option>)}
      </select></>, ['cscore'], 'New CScore field')}
      {rows.bestof.on && rows.bestof.target === NEW && <SizeInputs size={bestSize} onChange={setBestSize} testId="best-size" />}
      {swissMatches.length > 0 && pick('swiss', 'Swiss record', ['cscore'], 'New CScore field')}
      {swissMatches.length > 0 && rows.swiss.on && rows.swiss.target === NEW && <SizeInputs size={swissSize} onChange={setSwissSize} testId="swiss-size" />}
      {swissMatches.length > 0 && rows.swiss.on && (
        <div className="vmaps">Variants: {variantInput('unplayed', 'Unplayed')}{variantInput('win', 'Win')}{variantInput('loss', 'Loss')}{variantInput('draw', 'Draw')}</div>
      )}
      {pick('tname', 'Tournament name', ['atext'], 'New AText field')}
      {match && pick('round', 'Round of the match', ['atext'], 'New AText field')}

      <h4>Score sets</h4>
      <div className="pick">
        <span />
        <span>One score set per team, named after it. Sets with that name already are updated.</span>
        <Select value={scope} onChange={(v) => setScope(v as 'all' | 'match')}
          options={[{ value: 'all', label: 'All ' + data.teams.length + ' teams' }].concat(match ? [{ value: 'match', label: 'The 2 match teams' }] : [])} />
      </div>
      {match && (
        <div className="pick">
          <input type="checkbox" checked={doRoute} onChange={(e) => setDoRoute(e.target.checked)} data-testid="import-route" />
          <span>Route {teamName[match.team1 || '']} to Team 1 and {teamName[match.team2 || '']} to Team 2</span>
          <span />
        </div>
      )}
      <button className="btn center" onClick={run} data-testid="import-run">IMPORT</button>
    </div>
  );
}
