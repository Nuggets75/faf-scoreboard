import { useEffect, useState } from 'react';

interface Row {
  id: string;
  name: string;
  created: number;
  lastUsed: number;
  hasPassword: boolean;
  size: number;
  files: number;
  editors: number;
  obs: number;
}

const TOKEN_KEY = 'fafsb-admin';

function day(t: number): string {
  return t ? new Date(t).toLocaleDateString(undefined, { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
}

function bytes(n: number): string {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}

// The server's owner: every project on the server, to delete the ones
// nobody needs any more. Needs ADMIN_PASSWORD set on the server.
export function AdminPage() {
  const [token, setToken] = useState(() => {
    try {
      return sessionStorage.getItem(TOKEN_KEY) || '';
    } catch (e) {
      return '';
    }
  });
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState('');
  const [pw, setPw] = useState('');
  const [asking, setAsking] = useState<string | null>(null);

  async function load(t: string) {
    const res = await fetch('/api/admin/projects', { headers: { 'X-Admin-Token': t } });
    const body = await res.json().catch(() => ({}));
    if (res.status === 401) {
      setToken('');
      return;
    }
    if (!res.ok) {
      setErr(body.error || 'Not available');
      return;
    }
    setRows(body.projects);
  }

  useEffect(() => {
    if (token) load(token);
  }, [token]);

  async function login() {
    setErr('');
    const res = await fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(body.error || 'Wrong password');
      return;
    }
    try {
      sessionStorage.setItem(TOKEN_KEY, body.token);
    } catch (e) {
      // this tab only, fine
    }
    setPw('');
    setToken(body.token);
  }

  async function remove(id: string) {
    setAsking(null);
    const res = await fetch('/api/admin/projects/' + id, { method: 'DELETE', headers: { 'X-Admin-Token': token } });
    if (!res.ok && res.status !== 404) setErr('Not deleted');
    load(token);
  }

  if (!token) {
    return (
      <div className="gate">
        <div className="panel" data-testid="admin-login">
          <div className="title">Server owner</div>
          <div className="msg">Every project on this server, to delete the ones nobody needs.</div>
          <input className="in full" type="password" autoFocus value={pw} placeholder="ADMIN_PASSWORD" data-testid="admin-password"
            onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') login(); }} />
          {err && <div className="err">{err}</div>}
          <button className="btn center" onClick={login} disabled={!pw} data-testid="admin-enter">ENTER</button>
        </div>
      </div>
    );
  }

  const total = rows ? rows.reduce((a, r) => a + r.size, 0) : 0;
  return (
    <div className="admin" data-testid="admin">
      <div className="title">Projects on this server</div>
      <div className="note admin-sum">
        {rows ? rows.length + ' projects, ' + bytes(total) + '. Deleting one deletes its layouts, score sets and files; its links stop working.' : 'Loading...'}
      </div>
      {err && <div className="err">{err}</div>}
      {rows && (
        <table className="admin-table">
          <thead>
            <tr><th>Name</th><th>Created</th><th>Last used</th><th>Size</th><th>Files</th><th>Password</th><th>Open now</th><th /></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} data-testid="admin-row">
                <td className="name"><a href={'/p/' + r.id} title="Open it (with its password, if it has one)">{r.name}</a></td>
                <td>{day(r.created)}</td>
                <td>{day(r.lastUsed)}</td>
                <td>{bytes(r.size)}</td>
                <td>{r.files}</td>
                <td>{r.hasPassword ? 'yes' : 'no'}</td>
                <td>{r.editors || r.obs ? r.editors + ' editor' + (r.editors === 1 ? '' : 's') + ', ' + r.obs + ' OBS' : ''}</td>
                <td className="act">
                  {asking === r.id ? (
                    <>
                      <button className="btn danger-hover" onClick={() => remove(r.id)} data-testid="admin-yes">DELETE</button>
                      <button className="btn" onClick={() => setAsking(null)}>CANCEL</button>
                    </>
                  ) : (
                    <button className="btn" onClick={() => setAsking(r.id)} data-testid="admin-delete">Delete</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
