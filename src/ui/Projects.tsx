import { useEffect, useState } from 'react';
import { createProject, listProjects } from '../sync/project';
import type { ProjectInfo } from '../sync/project';
import { useEditor, Window } from './common';
import { Pencil, Plus, Trash } from './icons';

function when(t: number): string {
  if (!t) return '';
  const d = new Date(t);
  return d.toLocaleDateString(undefined, { day: '2-digit', month: '2-digit', year: 'numeric' });
}

// The projects on the streaming PC: open, rename, delete, start a new one.
// Only shown on that PC.
export function ProjectsButton() {
  const { project } = useEditor();
  const [open, setOpen] = useState(false);
  if (!project.host) return null;
  return (
    <>
      <button className="tool tool-btn" onClick={() => setOpen(!open)} data-testid="projects">Projects</button>
      {open && <ProjectsWindow onClose={() => setOpen(false)} />}
    </>
  );
}

function ProjectsWindow(props: { onClose: () => void }) {
  const ctx = useEditor();
  const [list, setList] = useState<ProjectInfo[]>([]);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  async function reload() {
    setList((await listProjects()) || []);
  }
  useEffect(() => {
    reload();
  }, []);

  async function rename() {
    if (!editing) return;
    const name = editing.name.trim();
    setEditing(null);
    if (!name) return;
    await fetch('/api/p/' + editing.id + '/name', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
    reload();
  }

  async function remove(p: ProjectInfo) {
    await fetch('/api/p/' + p.id, { method: 'DELETE' });
    if (p.id === ctx.project.id) location.href = '/';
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
    <Window title="Projects" x={300} y={70} width={380} onClose={props.onClose} className="manage" testId="projects-window">
      <div className="layout-list">
        {list.map((p) => (
          <div key={p.id} className={'layout-line' + (p.id === ctx.project.id ? ' on' : '')} data-testid="project-line">
            {editing && editing.id === p.id ? (
              <input className="in" autoFocus value={editing.name} maxLength={60} data-testid="project-name"
                onChange={(e) => setEditing({ id: p.id, name: e.target.value })} onBlur={rename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') rename();
                  if (e.key === 'Escape') setEditing(null);
                }} />
            ) : (
              <a className="name" href={'/p/' + p.id} title="Open">{p.name}</a>
            )}
            <span className="when">{when(p.lastUsed)}</span>
            <button className="icon-btn" title="Rename" onClick={() => setEditing({ id: p.id, name: p.name })} data-testid="rename-project"><Pencil size={16} /></button>
            <button className="icon-btn" title="Delete" data-testid="delete-project"
              onClick={() => ctx.confirm(<>Delete the project {p.name}?<br />Its layouts, score sets and uploaded files are deleted, and its OBS link stops working.</>, () => remove(p))}>
              <Trash size={17} />
            </button>
          </div>
        ))}
      </div>
      <button className="btn center new-layout" onClick={create} data-testid="new-project">NEW PROJECT <Plus /></button>
    </Window>
  );
}
