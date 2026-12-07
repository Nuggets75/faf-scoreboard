import { useEffect, useState, useSyncExternalStore } from 'react';
import { createProject, listProjects, login, openProject, Project } from './sync/project';
import { Editor } from './ui/Editor';

type Page =
  | { kind: 'loading' }
  | { kind: 'error'; msg: string }
  | { kind: 'missing' }
  | { kind: 'password'; id: string }
  | { kind: 'editor'; project: Project };

// "/" opens the project used last on this PC (a new one if there is none);
// "/p/<id>" opens that project.
export function App() {
  const [page, setPage] = useState<Page>({ kind: 'loading' });

  async function open(id: string) {
    const r = await openProject(id);
    if (r === 'missing') setPage({ kind: 'missing' });
    else if (r === 'password') setPage({ kind: 'password', id });
    else {
      r.connect();
      setPage({ kind: 'editor', project: r });
    }
  }

  useEffect(() => {
    const m = location.pathname.match(/^\/p\/([A-Za-z0-9]{16,40})\/?$/);
    if (m) {
      open(m[1]);
      return;
    }
    (async () => {
      try {
        const list = await listProjects();
        const id = list && list.length ? list[0].id : await createProject();
        history.replaceState(null, '', '/p/' + id);
        await open(id);
      } catch (e) {
        setPage({ kind: 'error', msg: (e as Error).message || 'FAF Scoreboard is not reachable.' });
      }
    })();
  }, []);

  if (page.kind === 'loading') return <div className="gate"><div className="note">Loading...</div></div>;
  if (page.kind === 'error') return <div className="gate"><div className="note">{page.msg}</div></div>;
  if (page.kind === 'missing') {
    return (
      <div className="gate">
        <div className="panel" data-testid="missing">
          <div className="title">Not found</div>
          <div className="msg">This project does not exist (any more) on the PC running FAF Scoreboard.</div>
          <a className="btn center" href="/">OPEN FAF SCOREBOARD</a>
        </div>
      </div>
    );
  }
  if (page.kind === 'password') return <PasswordGate id={page.id} onDone={() => open(page.id)} />;
  return <Session project={page.project} onLocked={() => setPage({ kind: 'password', id: page.project.id })} />;
}

function Session(props: { project: Project; onLocked: () => void }) {
  const { project } = props;
  useSyncExternalStore(project.subscribe, project.getVersion);
  useEffect(() => {
    if (project.needsPassword) {
      project.close();
      props.onLocked();
    }
  });
  useEffect(() => () => project.close(), [project]);
  // the project shows once the first snapshot arrived
  if (!project.state.layouts) {
    return <div className="gate"><div className="note">{project.error || 'Connecting...'}</div></div>;
  }
  return <Editor project={project} />;
}

function PasswordGate(props: { id: string; onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (!pw || busy) return;
    setBusy(true);
    const token = await login(props.id, pw);
    setBusy(false);
    if (token === null) {
      setErr('Wrong password');
      return;
    }
    props.onDone();
  }
  return (
    <div className="gate">
      <div className="panel" data-testid="password-gate">
        <div className="title">Scoreboard</div>
        <div className="msg">This project has a password.</div>
        <input className="in full" type="password" autoFocus value={pw} placeholder="Password" data-testid="gate-password"
          onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submit(); }} />
        {err && <div className="err">{err}</div>}
        <button className="btn center" onClick={submit} disabled={busy} data-testid="gate-enter">ENTER</button>
      </div>
    </div>
  );
}
