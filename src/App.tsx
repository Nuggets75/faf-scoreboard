import { useEffect, useState, useSyncExternalStore } from 'react';
import { createProject, linkInfo, listProjects, login, openProject, Project, recentProjects } from './sync/project';
import { AdminPage } from './ui/Admin';
import { Editor } from './ui/Editor';

type Page =
  | { kind: 'loading' }
  | { kind: 'error'; msg: string }
  | { kind: 'missing' }
  | { kind: 'visitor' }
  | { kind: 'password'; id: string }
  | { kind: 'editor'; project: Project };

// "/p/<id>" opens that project. "/" on the PC running the app opens the
// project used last there (a new one if there is none); on a server it starts
// a new project; on another PC reaching someone's app it only explains that
// the editor link is needed, so nobody ends up in an empty project by mistake.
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
    if (location.pathname === '/admin') return;
    const m = location.pathname.match(/^\/p\/([A-Za-z0-9]{16,40})\/?$/);
    if (m) {
      open(m[1]);
      return;
    }
    (async () => {
      try {
        const info = await linkInfo();
        if (info.desktop && !info.host) {
          setPage({ kind: 'visitor' });
          return;
        }
        const list = info.host ? await listProjects() : null;
        const id = list && list.length ? list[0].id : await createProject();
        history.replaceState(null, '', '/p/' + id);
        await open(id);
      } catch (e) {
        setPage({ kind: 'error', msg: (e as Error).message || 'FAF Scoreboard is not reachable.' });
      }
    })();
  }, []);

  if (location.pathname === '/admin') return <AdminPage />;
  if (page.kind === 'loading') return <div className="gate"><div className="note">Loading...</div></div>;
  if (page.kind === 'error') return <div className="gate"><div className="note">{page.msg}</div></div>;
  if (page.kind === 'visitor') {
    const recent = recentProjects();
    return (
      <div className="gate">
        <div className="panel" data-testid="visitor">
          <div className="title">FAF Scoreboard</div>
          <div className="msg">To edit a scoreboard, open the editor link you were sent. It ends in /p/ and the project's code.</div>
          {recent.length > 0 && (
            <div className="recent">
              <div className="msg">Opened in this browser before:</div>
              {recent.slice(0, 8).map((r) => <a key={r.id} className="btn" href={'/p/' + r.id}>{r.name || 'Project'}</a>)}
            </div>
          )}
        </div>
      </div>
    );
  }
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
