import { useEffect, useState } from 'react';
import { createProject, forgetProject, linkInfo, listProjects, recentProjects, tokenKey } from '../sync/project';
import type { LinkInfo, ProjectInfo } from '../sync/project';
import { useEditor } from './common';
import { Pencil, Plus, Trash } from './icons';

function when(t: number): string {
  if (!t) return '';
  const d = new Date(t);
  return d.toLocaleDateString(undefined, { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function token(id: string): string {
  try {
    return localStorage.getItem(tokenKey(id)) || '';
  } catch (e) {
    return '';
  }
}

// The project overview inside the layout manager. On the PC running the app:
// every project on it. Anywhere else: the projects opened in this browser.
export function ProjectList() {
  const ctx = useEditor();
  const { project } = ctx;
  const [info, setInfo] = useState<LinkInfo | null>(null);
  const [items, setItems] = useState<ProjectInfo[]>([]);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  async function reload() {
    const i = await linkInfo();
    setInfo(i);
    const all = i.host ? await listProjects() : null;
    setItems(all || recentProjects());
  }
  useEffect(() => {
    reload();
  }, [project.name]); // eslint-disable-line react-hooks/exhaustive-deps

  // a PC reaching someone else's app cannot delete that PC's projects
  const canDelete = !!info && (info.host || !info.desktop);

  async function rename() {
    if (!editing) return;
    const name = editing.name.trim();
    const id = editing.id;
    setEditing(null);
    if (!name) return;
    const ok = id === project.id ? await project.rename(name)
      : (await fetch('/api/p/' + id + '/name', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Editor-Token': token(id) }, body: JSON.stringify({ name }),
      })).ok;
    if (!ok) ctx.toast('Not renamed', true);
    reload();
  }

  async function remove(p: ProjectInfo) {
    const res = await fetch('/api/p/' + p.id, { method: 'DELETE', headers: { 'X-Editor-Token': token(p.id) } });
    if (!res.ok && res.status !== 404) {
      ctx.toast('Not deleted', true);
      return;
    }
    forgetProject(p.id);
    if (p.id === project.id) location.href = '/';
    else reload();
  }

  async function create() {
    try {
      location.href = '/p/' + (await createProject());
    } catch (e) {
      ctx.toast((e as Error).message, true);
    }
  }

  return (
    <div className="project-list" data-testid="project-list">
      <div className="layout-list">
        {items.map((p) => {
          const name = p.id === project.id && project.name ? project.name : p.name;
          return (
            <div key={p.id} className={'layout-line' + (p.id === project.id ? ' on' : '')} data-testid="project-line">
              {editing && editing.id === p.id ? (
                <input className="in" autoFocus value={editing.name} maxLength={60} data-testid="project-name"
                  onChange={(e) => setEditing({ id: p.id, name: e.target.value })} onBlur={rename}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') rename();
                    if (e.key === 'Escape') setEditing(null);
                  }} />
              ) : (
                <a className="name" href={'/p/' + p.id} title="Open">{name || 'Project'}</a>
              )}
              <span className="when">{when(p.lastUsed)}</span>
              <button className="icon-btn" title="Rename" onClick={() => setEditing({ id: p.id, name: name || '' })} data-testid="rename-project"><Pencil size={16} /></button>
              {canDelete && (
                <button className="icon-btn" title="Delete" data-testid="delete-project"
                  onClick={() => ctx.confirm(<>Delete the project {name}?<br />Its layouts, score sets and uploaded files are deleted, and its OBS link stops working.</>, () => remove(p))}>
                  <Trash size={17} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <button className="btn center new-layout" onClick={create} data-testid="new-project">NEW PROJECT <Plus /></button>
    </div>
  );
}
