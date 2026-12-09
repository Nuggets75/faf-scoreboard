import { useState } from 'react';
import { deleteLayout, duplicateLayout, newLayout, renameLayout } from '../model/actions';
import { list } from '../model/model';
import { useEditor, Window } from './common';
import { Copy, Pencil, Plus, Suitcase, Trash } from './icons';
import { ProjectList } from './Projects';

// The layout tabs under the viewport. Switching shows another layout here
// only: the stream keeps the pushed one until the next push.
export function LayoutTabs() {
  const ctx = useEditor();
  const { s, layoutId, setLayoutId } = ctx;
  const [manage, setManage] = useState(false);
  return (
    <div className="layout-bar">
      <button className={'layout-manager-btn' + (manage ? ' on' : '')} title="Manage layouts and projects" onClick={() => setManage(!manage)} data-testid="manage-layouts">
        <Suitcase size={22} />
      </button>
      {list(s.layouts).map((l) => (
        <button key={l.id} className={'layout-tab' + (l.id === layoutId ? ' on' : '')} onClick={() => setLayoutId(l.id)} data-testid="layout-tab">
          {l.name}
        </button>
      ))}
      {manage && <ManageLayouts onClose={() => setManage(false)} />}
    </div>
  );
}

function ManageLayouts(props: { onClose: () => void }) {
  const ctx = useEditor();
  const { s, apply, layoutId, setLayoutId } = ctx;
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [err, setErr] = useState('');
  const layouts = list(s.layouts);

  function commit() {
    if (!editing) return;
    const name = editing.name.trim();
    const cur = s.layouts.byId[editing.id];
    if (!cur || !name || name === cur.name) {
      setEditing(null);
      setErr('');
      return;
    }
    if (layouts.some((l) => l.id !== editing.id && l.name.toLowerCase() === name.toLowerCase())) {
      setErr('That name is taken.');
      return;
    }
    apply(renameLayout(editing.id, name));
    setEditing(null);
    setErr('');
  }

  return (
    <Window title="Manage Layouts" x={Math.max(10, Math.round(window.innerWidth / 2 - 330))} y={Math.max(40, window.innerHeight - 560)} width={330}
      onClose={props.onClose} className="manage center-title" testId="manage-window">
      <div className="manage-sub">Projects</div>
      <ProjectList />
      <div className="manage-sub">Layouts of this project</div>
      <div className="layout-list">
        {layouts.map((l) => (
          <div key={l.id} className={'layout-line' + (l.id === layoutId ? ' on' : '')} data-testid="layout-line">
            {editing && editing.id === l.id ? (
              <input className="in" autoFocus value={editing.name} maxLength={40} data-testid="layout-name"
                onChange={(e) => setEditing({ id: l.id, name: e.target.value })} onBlur={commit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commit();
                  if (e.key === 'Escape') { setEditing(null); setErr(''); }
                }} />
            ) : (
              <span className="name" onClick={() => setLayoutId(l.id)} onDoubleClick={() => setEditing({ id: l.id, name: l.name })}>{l.name}</span>
            )}
            <button className="icon-btn" title="Duplicate" data-testid="dup-layout"
              onClick={() => {
                const r = duplicateLayout(s, l.id);
                apply(r.ops);
                setLayoutId(r.id);
              }}><Copy size={16} /></button>
            <button className="icon-btn" title="Rename" onClick={() => setEditing({ id: l.id, name: l.name })} data-testid="rename-layout"><Pencil size={16} /></button>
            <button className="icon-btn" title={layouts.length > 1 ? 'Delete' : 'The last layout cannot be deleted'} disabled={layouts.length <= 1} data-testid="delete-layout"
              onClick={() => ctx.confirm(<>Delete {l.name}?<br />Its placed elements and their settings are lost. Fields and score sets stay.</>, () => {
                const rest = layouts.filter((x) => x.id !== l.id);
                apply(deleteLayout(s, l.id));
                if (l.id === layoutId && rest.length) setLayoutId(rest[0].id);
              })}><Trash size={17} /></button>
          </div>
        ))}
      </div>
      {err && <div className="err">{err}</div>}
      <button className="btn center new-layout" data-testid="new-layout"
        onClick={() => {
          const r = newLayout(s);
          apply(r.ops);
          setLayoutId(r.id);
        }}>NEW <Plus /></button>
    </Window>
  );
}
