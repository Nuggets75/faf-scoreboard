import { useRef, useState } from 'react';
import { addAsset, addFont, addImageElement, deleteFont, reorderFonts, reorderLayers } from '../model/actions';
import { elementLabel, ids, layoutElements, list, uid } from '../model/model';
import { exportPng } from '../render/renderer';
import type { Env } from '../render/renderer';
import { familyFromFile, parseGoogleEmbed } from '../render/fonts';
import type { FontEntry, Op } from '../model/types';
import { useEditor, Window } from './common';
import { Grip, ImageIcon, Trash, UploadArrow } from './icons';

// Drag and drop reordering for a list: drop on the top or bottom half of a row,
// or on the strip below the last one.
function useReorder(order: string[], commit: (order: string[]) => void) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string | null; after: boolean } | null>(null);
  function drop() {
    if (!dragging || !over) return;
    const rest = order.filter((x) => x !== dragging);
    let at = over.id === null ? rest.length : rest.indexOf(over.id) + (over.after ? 1 : 0);
    if (at < 0) at = rest.length;
    rest.splice(at, 0, dragging);
    if (rest.join() !== order.join()) commit(rest);
  }
  function rowProps(id: string) {
    return {
      draggable: true,
      onDragStart: (ev: React.DragEvent) => {
        ev.dataTransfer.effectAllowed = 'move';
        ev.dataTransfer.setData('text/plain', id);
        setDragging(id);
      },
      onDragOver: (ev: React.DragEvent) => {
        if (!dragging) return;
        ev.preventDefault();
        const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
        setOver({ id, after: ev.clientY > r.top + r.height / 2 });
      },
      onDrop: (ev: React.DragEvent) => {
        ev.preventDefault();
        drop();
        setDragging(null);
        setOver(null);
      },
      onDragEnd: () => {
        setDragging(null);
        setOver(null);
      },
    };
  }
  function cls(id: string): string {
    if (dragging === id) return ' dragging';
    if (!over || over.id !== id || !dragging) return '';
    return over.after ? ' drag-over-bottom' : ' drag-over-top';
  }
  const endProps = {
    onDragOver: (ev: React.DragEvent) => {
      if (!dragging) return;
      ev.preventDefault();
      setOver({ id: null, after: true });
    },
    onDrop: (ev: React.DragEvent) => {
      ev.preventDefault();
      drop();
      setDragging(null);
      setOver(null);
    },
  };
  const endCls = 'drop-end' + (dragging && over && over.id === null ? ' drag-over-top' : '');
  return { rowProps, cls, endProps, endCls, active: !!dragging };
}

export function ElementManager(props: { env: Env }) {
  const ctx = useEditor();
  const { s, apply, layoutId, project } = ctx;
  const layout = s.layouts.byId[layoutId];
  const elements = layout ? layoutElements(layout) : [];
  const imageRef = useRef<HTMLInputElement>(null);
  const [fontDialog, setFontDialog] = useState(false);
  const layers = useReorder(elements.map((e) => e.id), (order) => apply(reorderLayers(layoutId, order)));
  const fonts = list(s.fonts);
  const fontOrder = useReorder(ids(s.fonts), (order) => apply(reorderFonts(order)));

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
      <div className="layers">
        {elements.map((e) => {
          const red = ctx.eraser && !!ctx.hoverField && e.fieldId === ctx.hoverField;
          return (
            <div key={e.id} {...layers.rowProps(e.id)}
              className={'layer' + layers.cls(e.id) + (red ? ' red' : '') + (ctx.selected === e.id ? ' sel' : '')}
              onClick={() => { ctx.select(e.id); ctx.openDetails(e.id); }} data-testid="layer">
              <span className="grip"><Grip /></span>
              <span className="name">{elementLabel(s, e)}</span>
            </div>
          );
        })}
        {elements.length > 0 && <div className={layers.endCls} {...layers.endProps} />}
        {!elements.length && <div className="note" style={{ textAlign: 'center', padding: '6px 14px' }}>Nothing placed in this layout yet.</div>}
      </div>
      {fonts.length > 0 && (
        <div className="fonts-list">
          <div className="subtitle small-sub">Fonts</div>
          {fonts.map((f) => {
            const used = Object.values(s.layouts.byId).some((l) => Object.values(l.elements).some((e) => e.p.font === f.family))
              || Object.values(s.sync).some((p) => p.font === f.family);
            return (
              <div key={f.id} {...fontOrder.rowProps(f.id)} className={'layer' + fontOrder.cls(f.id)} data-testid="font-row">
                <span className="grip"><Grip /></span>
                <span className="name" style={{ fontFamily: '"' + f.family + '", ' + 'var(--ui-font)' }}>{f.family}</span>
                <span className="kind">{f.kind === 'google' ? 'Google' : 'File'}</span>
                <button className="icon-btn" title={'Remove ' + f.family}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    ctx.confirm(<>Remove the font {f.family}?{used ? <><br />Text using it falls back to the default font.</> : null}</>,
                      () => apply(deleteFont(s, f.id)), 'REMOVE');
                  }}><Trash size={16} /></button>
              </div>
            );
          })}
          <div className={fontOrder.endCls} {...fontOrder.endProps} />
        </div>
      )}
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
