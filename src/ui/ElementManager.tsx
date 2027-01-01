import { useRef, useState } from 'react';
import { addAsset, addFont, addImageElement, deleteFont, reorderLayers, setHidden } from '../model/actions';
import { elementLabel, elementTitle, ids, layoutElements, list, uid } from '../model/model';
import { exportPng } from '../render/renderer';
import type { Env } from '../render/renderer';
import { familyFromFile, parseGoogleEmbed } from '../render/fonts';
import type { FontEntry, Op } from '../model/types';
import { useEditor, Window } from './common';
import { Eye, Grip, ImageIcon, Trash, UploadArrow } from './icons';

// Reordering by dragging a row: while dragging, the gap nearest the pointer
// anywhere over the list is the drop place (one line between two rows, or
// above the first, or below the last). No need to hit a row exactly.
function useReorder(order: string[], commit: (order: string[]) => void, onClick: (id: string, shift: boolean) => void) {
  const listRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ id: string; y: number; pointer: number; shift: boolean } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [gap, setGap] = useState<number | null>(null);

  // the gap index (0 = above the first row) nearest to a pointer height
  function gapAt(clientY: number): number {
    const rows = listRef.current ? Array.from(listRef.current.querySelectorAll<HTMLElement>('[data-row]')) : [];
    let g = 0;
    for (const r of rows) {
      const b = r.getBoundingClientRect();
      if (clientY > b.top + b.height / 2) g++;
    }
    return g;
  }

  function rowProps(id: string) {
    return {
      'data-row': id,
      onPointerDown: (ev: React.PointerEvent) => {
        if (ev.button !== 0 || (ev.target as HTMLElement).closest('button')) return;
        press.current = { id, y: ev.clientY, pointer: ev.pointerId, shift: ev.shiftKey };
        (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
      },
      onPointerMove: (ev: React.PointerEvent) => {
        const p = press.current;
        if (!p) return;
        if (!dragging && Math.abs(ev.clientY - p.y) < 4) return;
        if (!dragging) setDragging(p.id);
        setGap(gapAt(ev.clientY));
        // near the edge of a scrolled list: scroll along
        const box = listRef.current;
        if (box) {
          const b = box.getBoundingClientRect();
          if (ev.clientY < b.top + 24) box.scrollTop -= 10;
          else if (ev.clientY > b.bottom - 24) box.scrollTop += 10;
        }
      },
      onPointerUp: () => {
        const p = press.current;
        press.current = null;
        if (!p) return;
        if (!dragging) {
          onClick(p.id, p.shift);
          return;
        }
        if (gap !== null) {
          const from = order.indexOf(p.id);
          const rest = order.filter((x) => x !== p.id);
          // a gap below the dragged row counts one fewer once it is lifted out
          const at = gap > from ? gap - 1 : gap;
          rest.splice(at, 0, p.id);
          if (rest.join() !== order.join()) commit(rest);
        }
        setDragging(null);
        setGap(null);
      },
      onPointerCancel: () => {
        press.current = null;
        setDragging(null);
        setGap(null);
      },
    };
  }

  // the line showing where the row lands
  function lineTop(): number | null {
    if (gap === null || !listRef.current) return null;
    const rows = Array.from(listRef.current.querySelectorAll<HTMLElement>('[data-row]'));
    if (!rows.length) return null;
    const base = listRef.current.getBoundingClientRect().top - listRef.current.scrollTop;
    if (gap >= rows.length) {
      const b = rows[rows.length - 1].getBoundingClientRect();
      return b.bottom - base + 3;
    }
    return rows[gap].getBoundingClientRect().top - base - 4;
  }

  return { listRef, rowProps, dragging, lineTop };
}

export function ElementManager(props: { env: Env }) {
  const ctx = useEditor();
  const { s, apply, layoutId, project } = ctx;
  const layout = s.layouts.byId[layoutId];
  const elements = layout ? layoutElements(layout) : [];
  const imageRef = useRef<HTMLInputElement>(null);
  const [fontDialog, setFontDialog] = useState(false);
  // a click opens an element's details; shift click adds it to the selection
  // (or takes it out) without opening them, to move several at once
  const layers = useReorder(elements.map((e) => e.id), (order) => apply(reorderLayers(layoutId, order)),
    (id, shift) => (shift ? ctx.toggleSelect(id) : ctx.toggleElement(id)));
  const fonts = list(s.fonts);
  const line = layers.dragging ? layers.lineTop() : null;

  async function uploadImage(file: File) {
    try {
      const asset = await project.upload(file, 'image');
      const now = project.state;
      const r = addImageElement(now, layoutId, asset);
      apply(addAsset(asset).concat(r.ops));
      ctx.select(r.id);
    } catch (err) {
      ctx.toast((err as Error).message || 'Upload failed', true);
    }
  }

  async function savePng() {
    const blob = await exportPng(s, layoutId, props.env);
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (layout ? layout.name : 'scoreboard').replace(/[^A-Za-z0-9 _-]/g, '') + '.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  return (
    <div className="panel em" data-testid="element-manager">
      <div className="title">Element Manager</div>
      <div className="hr" />
      <div className={'layers' + (layers.dragging ? ' reordering' : '')} ref={layers.listRef} data-testid="layers">
        {elements.map((e) => {
          const red = ctx.eraser && !!ctx.hoverField && e.fieldId === ctx.hoverField;
          return (
            <div key={e.id} {...layers.rowProps(e.id)}
              className={'layer' + (layers.dragging === e.id ? ' dragging' : '') + (red ? ' red' : '') + (ctx.selection.indexOf(e.id) >= 0 ? ' sel' : '')
                + (e.hidden ? ' hidden-el' : '')}
              data-testid="layer" title={elementTitle(s, e) + (e.hidden ? ' - hidden' : '')}>
              <span className="grip"><Grip size={18} /></span>
              <span className="name">{elementLabel(s, e)}</span>
              <button className="icon-btn eye" title={e.hidden ? 'Hidden: click to show it again' : 'Hide it (in the editor and, once pushed, on the stream)'}
                data-testid="layer-eye" onClick={() => apply(setHidden(layoutId, [e.id], !e.hidden))}><Eye off={e.hidden} /></button>
            </div>
          );
        })}
        {line !== null && <div className="drop-line" style={{ top: line }} data-testid="drop-line" />}
        {!elements.length && <div className="note" style={{ textAlign: 'center', padding: '6px 14px' }}>Nothing placed in this layout yet.</div>}
        {fonts.length > 0 && (
          <div className="fonts-list">
            <div className="subtitle small-sub">Fonts</div>
            {fonts.map((f) => {
              const used = Object.values(s.layouts.byId).some((l) => Object.values(l.elements).some((e) => e.p.font === f.family)
                || Object.values(l.sync || {}).some((p) => p.font === f.family))
                || Object.values(s.sync).some((p) => p.font === f.family);
              return (
                <div key={f.id} className="font-row" data-testid="font-row">
                  <span className="name" style={{ fontFamily: '"' + f.family + '", ' + 'var(--ui-font)' }}>{f.family}</span>
                  <span className="kind">{f.kind === 'google' ? 'Google' : 'File'}</span>
                  <button className="icon-btn" title={'Remove ' + f.family}
                    onClick={() => {
                      ctx.confirm(<>Remove the font {f.family}?{used ? <><br />Text using it falls back to the default font.</> : null}</>,
                        () => apply(deleteFont(s, f.id)), 'REMOVE');
                    }}><Trash size={16} /></button>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className="big-icons">
        <button className="big-icon" title="Upload an image to the scoreboard" onClick={() => imageRef.current?.click()} data-testid="upload-image">
          <ImageIcon size={30} /><UploadArrow size={13} />
        </button>
        <button className="big-icon" title="Add a font: a font file or a Google Fonts embed code" onClick={() => setFontDialog(true)} data-testid="add-font">
          <span style={{ fontSize: 21, lineHeight: '24px' }}>Font</span><UploadArrow size={13} />
        </button>
        <button className="big-icon" title="Save the scoreboard as a PNG image (transparent background)" onClick={savePng} data-testid="export-png">
          <UploadArrow size={13} style={{ transform: 'rotate(180deg)' }} /><ImageIcon size={30} />
        </button>
      </div>
      <input ref={imageRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml" style={{ display: 'none' }}
        onChange={(ev) => {
          const file = ev.target.files && ev.target.files[0];
          ev.target.value = '';
          if (file) uploadImage(file);
        }} />
      {fontDialog && <FontDialog onClose={() => setFontDialog(false)} />}
    </div>
  );
}

function FontDialog(props: { onClose: () => void }) {
  const ctx = useEditor();
  const { project, apply } = ctx;
  const fileRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
    setBusy(true);
    setErr('');
    try {
      const asset = await project.upload(file, 'font');
      const now = project.state;
      const family = familyFromFile(file.name, list(now.fonts).map((f) => f.family));
      apply(addAsset(asset).concat(addFont(now, { id: uid(8), kind: 'upload', family, assetId: asset.id })));
      ctx.toast('Font added: ' + family);
      props.onClose();
    } catch (e) {
      setErr((e as Error).message || 'Upload failed');
    }
    setBusy(false);
  }

  function addGoogle() {
    const g = parseGoogleEmbed(code);
    if (!g) {
      setErr('No Google Fonts link found. Paste the <link> code or the fonts.googleapis.com address.');
      return;
    }
    const now = project.state;
    const taken = list(now.fonts).map((f) => f.family);
    const entries: FontEntry[] = g.families.filter((family) => taken.indexOf(family) < 0)
      .map((family) => ({ id: uid(8), kind: 'google', family, href: g.href }));
    if (!entries.length) {
      setErr('Already added.');
      return;
    }
    const ops: Op[] = entries.map((f) => ({ p: ['fonts', 'byId', f.id], v: f }));
    ops.push({ p: ['fonts', 'order'], v: ids(now.fonts).concat(entries.map((f) => f.id)) });
    apply(ops);
    ctx.toast('Added: ' + g.families.join(', '));
    props.onClose();
  }

  return (
    <Window title="Add font" x={Math.max(10, window.innerWidth - 980)} y={300} width={420} onClose={props.onClose} modal testId="font-dialog">
      <div className="form-col">
        <button className="btn" disabled={busy} onClick={() => fileRef.current?.click()} data-testid="font-file">
          Upload a font file <UploadArrow />
        </button>
        <div className="note">.ttf, .otf, .woff or .woff2</div>
        <div className="or">or</div>
        <textarea className="in code" rows={3} spellCheck={false} placeholder="Paste a Google Fonts embed code" value={code}
          onChange={(e) => setCode(e.target.value)} data-testid="google-code" />
        <button className="btn" onClick={addGoogle} disabled={!code.trim()} data-testid="google-add">Add Google font</button>
        {err && <div className="err">{err}</div>}
      </div>
      <input ref={fileRef} type="file" accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2" style={{ display: 'none' }}
        onChange={(ev) => {
          const file = ev.target.files && ev.target.files[0];
          ev.target.value = '';
          if (file) upload(file);
        }} />
    </Window>
  );
}
