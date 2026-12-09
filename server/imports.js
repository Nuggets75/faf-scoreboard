// Tournament data from Challonge and the FAF tournament site, in one shape:
//   { source, name, url, type, rounds,
//     teams: [{ id, name, seed, players: [names] }],
//     matches: [{ id, stage, round, label, team1, team2, score1, score2, bo, winner, state }] }
// state: 'done' | 'live' | 'open' (both teams known, not played) | 'pending'
// stage: 'swiss' | 'upper' | 'lower' | 'final' | 'third' | 'group' | 'other'
import https from 'node:https';
import http from 'node:http';

const FAF_TOURNAMENTS = 'https://tournaments.faforever.com';

function getJSON(url, headers, timeoutMs) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('http:') ? http : https;
    const req = lib.get(url, { headers: Object.assign({ Accept: 'application/json', 'User-Agent': 'faf-scoreboard' }, headers || {}) }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => {
        data += c;
        if (data.length > 20 * 1024 * 1024) req.destroy(new Error('Response too large'));
      });
      res.on('end', () => {
        if (res.statusCode === 401) return reject(new Error('The API key was rejected (401). Check the key.'));
        if (res.statusCode === 404) return reject(new Error('Tournament not found (404). Check the link, and that the tournament is public.'));
        if (res.statusCode >= 400) return reject(new Error('The site answered with error ' + res.statusCode + '.'));
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error('The site did not return tournament data.'));
        }
      });
    });
    req.on('error', (e) => reject(new Error('Could not reach the site: ' + e.message)));
    req.setTimeout(timeoutMs || 15000, () => req.destroy(new Error('The request timed out.')));
  });
}

// "2-1" is a series score; "1-0,0-1,1-0" one entry per game.
export function seriesScore(csv) {
  if (!csv) return [null, null];
  const groups = String(csv).split(',').map((g) => g.trim()).filter(Boolean);
  if (groups.length === 1) {
    const m = groups[0].match(/^(-?\d+)-(-?\d+)$/);
    return m ? [parseInt(m[1], 10), parseInt(m[2], 10)] : [null, null];
  }
  let a = 0;
  let b = 0;
  for (const g of groups) {
    const m = g.match(/^(-?\d+)-(-?\d+)$/);
    if (!m) continue;
    const x = parseInt(m[1], 10);
    const y = parseInt(m[2], 10);
    if (x > y) a++;
    else if (y > x) b++;
  }
  return [a, b];
}

// ------------------------------------------------------------ Challonge

export function challongeId(input) {
  let id = String(input || '').trim();
  const m = id.match(/challonge\.com\/(?:[a-z]{2}\/)?([^/?#]+(?:\/[^/?#]+)?)/i);
  const sub = id.match(/^https?:\/\/([a-z0-9-]+)\.challonge\.com\/([^/?#]+)/i);
  if (sub && sub[1].toLowerCase() !== 'www') return sub[1] + '-' + sub[2];
  if (m) id = m[1];
  id = id.replace(/^\/+|\/+$/g, '');
  if (id.indexOf('/') >= 0) {
    const parts = id.split('/');
    id = parts[0] + '-' + parts[1];
  }
  return id;
}

export function normalizeChallonge(raw, url) {
  const t = (raw && raw.tournament) || {};
  const teams = (t.participants || []).map((x) => x.participant || x).map((p) => ({
    id: String(p.id),
    name: String(p.name || p.display_name || ('Seed ' + (p.seed || '?'))).trim(),
    seed: p.seed || 0,
    players: [],
    // group stages give a participant a second id per group
    alt: (p.group_player_ids || []).map(String),
  }));
  const idOf = {};
  for (const team of teams) {
    idOf[team.id] = team.id;
    for (const a of team.alt) idOf[a] = team.id;
  }
  const type = String(t.tournament_type || '').toLowerCase();
  const matches = (t.matches || []).map((x) => x.match || x).map((m) => {
    const [s1, s2] = seriesScore(m.scores_csv);
    const round = m.round || 0;
    let stage = 'other';
    if (m.group_id) stage = 'group';
    else if (type.indexOf('swiss') >= 0) stage = 'swiss';
    else if (type.indexOf('double') >= 0) stage = round < 0 ? 'lower' : 'upper';
    else if (type.indexOf('single') >= 0) stage = 'upper';
    else if (type.indexOf('round robin') >= 0) stage = 'group';
    const state = m.state === 'complete' ? 'done' : (m.state === 'open' ? (m.underway_at ? 'live' : 'open') : 'pending');
    const team1 = m.player1_id ? idOf[String(m.player1_id)] || String(m.player1_id) : null;
    const team2 = m.player2_id ? idOf[String(m.player2_id)] || String(m.player2_id) : null;
    const winner = m.winner_id ? idOf[String(m.winner_id)] || String(m.winner_id) : null;
    return {
      id: String(m.id), stage, round: Math.abs(round), label: '', team1, team2,
      score1: s1, score2: s2, bo: null, winner, state, order: m.suggested_play_order || 0,
    };
  });
  labelMatches(matches);
  for (const team of teams) delete team.alt;
  const swissRounds = matches.filter((m) => m.stage === 'swiss').reduce((a, m) => Math.max(a, m.round), 0);
  return {
    source: 'challonge',
    name: String(t.name || 'Challonge tournament'),
    url: t.full_challonge_url || url || '',
    type: type || 'unknown',
    rounds: swissRounds || (t.swiss_rounds || 0),
    teams,
    matches,
  };
}

export async function importChallonge(input, apiKey) {
  const id = challongeId(input);
  if (!id) throw new Error('Enter a Challonge tournament link or ID.');
  const key = String(apiKey || '').trim();
  if (!key) throw new Error('Challonge only gives its data out with an API key. Enter yours (challonge.com, Settings, Developer API).');
  const url = 'https://api.challonge.com/v1/tournaments/' + encodeURIComponent(id) +
    '.json?include_participants=1&include_matches=1&api_key=' + encodeURIComponent(key);
  const raw = await getJSON(url);
  return normalizeChallonge(raw, input);
}

// ------------------------------------------------------------ FAF tournaments

export function fafId(input) {
  const s = String(input || '').trim();
  const m = s.match(/\/t\/([A-Za-z0-9_-]+)/);
  if (m) return m[1];
  if (/^[A-Za-z0-9_-]+$/.test(s)) return s;
  return '';
}

const FAF_STAGE = { sw: 'swiss', wb: 'upper', qw: 'upper', lb: 'lower', ql: 'lower', gf: 'final', '3p': 'third', dc: 'swiss', ffa: 'other' };

export function normalizeFaf(t, url) {
  const players = {};
  for (const p of t.players || []) players[p.id] = p.name || '';
  const teams = (t.teams || []).map((x) => ({
    id: String(x.id),
    name: String(x.name || '').trim() || (x.playerIds || []).map((id) => players[id]).filter(Boolean).join(', ') || 'Team',
    seed: x.seed || 0,
    players: (x.playerIds || []).map((id) => players[id]).filter(Boolean),
  }));
  const matches = (t.matches || []).filter((m) => m.bracket !== 'ffa').map((m) => {
    const stage = FAF_STAGE[m.bracket] || 'other';
    const state = m.status === 'done' ? 'done' : m.status === 'live' ? 'live' : m.status === 'ready' ? 'open' : (m.status === 'bye' ? 'done' : 'pending');
    const team = (v) => (v && v !== 'BYE' ? String(v) : null);
    return {
      id: String(m.id), stage, round: m.round || 0, label: '', team1: team(m.team1), team2: team(m.team2),
      score1: typeof m.score1 === 'number' ? m.score1 : null, score2: typeof m.score2 === 'number' ? m.score2 : null,
      bo: m.bo || null, winner: team(m.winner), state, order: m.index || 0, decider: m.bracket === 'dc',
    };
  });
  labelMatches(matches);
  const swissRounds = matches.filter((m) => m.stage === 'swiss' && !m.decider).reduce((a, m) => Math.max(a, m.round), 0);
  return {
    source: 'faf',
    name: String(t.name || 'FAF tournament'),
    url: url || '',
    type: String(t.bracketType || 'unknown'),
    rounds: swissRounds || t.rounds || 0,
    teams,
    // before teams are formed (a 1v1 field) the players can be imported as teams
    players: (t.players || []).map((p) => ({ id: String(p.id), name: String(p.name || '').trim() })).filter((p) => p.name),
    matches: matches.map((m) => { delete m.decider; return m; }),
  };
}

export async function importFaf(input) {
  const id = fafId(input);
  if (!id) throw new Error('Enter a tournaments.faforever.com tournament link.');
  const raw = await getJSON(FAF_TOURNAMENTS + '/api/t/' + encodeURIComponent(id));
  return normalizeFaf(raw, FAF_TOURNAMENTS + '/t/' + id);
}

// ------------------------------------------------------------ labels

function labelMatches(matches) {
  const maxRound = {};
  for (const m of matches) maxRound[m.stage] = Math.max(maxRound[m.stage] || 0, m.round);
  for (const m of matches) {
    if (m.stage === 'swiss') m.label = 'Swiss round ' + m.round;
    else if (m.stage === 'group') m.label = 'Group round ' + m.round;
    else if (m.stage === 'final') m.label = 'Grand final';
    else if (m.stage === 'third') m.label = 'Third place';
    else if (m.stage === 'lower') m.label = 'Lower round ' + m.round;
    else if (m.stage === 'upper') {
      // with a lower bracket the upper bracket's last round is not the final
      const pre = maxRound.lower ? 'Upper ' : '';
      const fromEnd = maxRound.upper - m.round;
      const name = fromEnd === 0 ? 'final' : fromEnd === 1 ? 'semifinal' : fromEnd === 2 ? 'quarterfinal' : 'round ' + m.round;
      m.label = pre ? pre + name : name.charAt(0).toUpperCase() + name.slice(1);
    } else m.label = 'Round ' + m.round;
  }
}
