import { useEffect, useState } from 'react';
import { linkBase, linkInfo } from '../sync/project';
import type { LinkInfo } from '../sync/project';
import { useEditor } from './common';
import { Close, Link, Lock, UploadArrow } from './icons';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    // older browsers, or no permission: the hidden text area way
    const t = document.createElement('textarea');
    t.value = text;
    t.style.position = 'fixed';
    t.style.opacity = '0';
    document.body.appendChild(t);
    t.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (err) {
      ok = false;
    }
    t.remove();
    return ok;
  }
}

// Push changes, the password and the two links.
export function PublishBox() {
  const ctx = useEditor();
  const { project, layoutId } = ctx;
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState('');
  const [copied, setCopied] = useState<'' | 'editor' | 'obs'>('');
  const [info, setInfo] = useState<LinkInfo | null>(null);
  useEffect(() => {
    linkInfo().then(setInfo);
  }, []);
  const unpublished = project.unpublished(layoutId);
  const hasPassword = project.hasPassword;
  const base = linkBase(info);
  const obsUrl = project.embedId ? base + '/obs/' + project.embedId : '';
  // the links point at the public IP this PC was found to have
  const viaPublicIp = !!info && info.desktop && !info.fixed && !!info.publicUrl && base === info.publicUrl;
  const lanOnly = !!info && info.desktop && info.host && !info.publicUrl;

  async function push() {
    if (busy) return;
    setBusy(true);
    const ok = await project.publish(layoutId);
    setBusy(false);
    if (ok) ctx.toast('Pushed to the stream');
  }

  async function copy(which: 'editor' | 'obs') {
    const url = which === 'editor' ? base + '/p/' + project.id : obsUrl;
    if (await copyText(url)) {
      setCopied(which);
      window.setTimeout(() => setCopied(''), 1500);
    } else ctx.toast('Copy failed: select the link and copy it by hand', true);
  }

  async function commitPassword() {
    const v = pw;
    if (!v) return;
    setPw('');
    await project.setPassword(v);
    ctx.toast('Password set: the editor link asks for it');
  }

  return (
    <div className="publish">
      <button className={'push' + (busy ? ' busy' : '')} onClick={push} data-testid="push"
        title={unpublished ? 'The stream shows an older version: push to update it' : 'The stream shows this'}>
        {unpublished && <span className="reddot" data-testid="unpublished" />}
        PUSH CHANGES <UploadArrow size={24} />
      </button>
      <div className="link-row">
        <span className="pw" title={hasPassword ? 'Type a new password to change it' : 'Optional: anyone with the editor link then also needs this'}>
          <Lock />
          <input type="password" value={pw} placeholder={hasPassword ? '*******' : 'password'} data-testid="password" maxLength={200}
            onChange={(e) => setPw(e.target.value)} onBlur={commitPassword}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
          {hasPassword && !pw && (
            <button className="icon-btn" title="Remove the password" data-testid="remove-password"
              onClick={() => ctx.confirm(<>Remove the password?<br />Anyone with the editor link can then edit.</>,
                () => project.setPassword('').then(() => ctx.toast('Password removed')), 'REMOVE')}><Close size={10} /></button>
          )}
        </span>
        <button className={'go' + (copied === 'editor' ? ' copied' : '')} onClick={() => copy('editor')} data-testid="copy-editor"
          title="Copy the link to this editor for another PC: whoever has it can edit and push">
          {copied === 'editor' ? 'COPIED' : 'COPY EDITOR LINK'} <Link size={24} />
        </button>
      </div>
      <div className="copy-big">
        <button className={'go' + (copied === 'obs' ? ' copied' : '')} onClick={() => copy('obs')} data-testid="copy-obs"
          title="Copy the link for an OBS browser source">
          <span>
            <div className="big">{copied === 'obs' ? 'COPIED' : 'COPY LINK'}</div>
            <div className="small">OBS browser source</div>
          </span>
          <Link size={52} />
        </button>
        <input className="in url" readOnly value={obsUrl}
          onFocus={(e) => e.target.select()} data-testid="obs-url"
          title={'Browser source size: ' + ctx.s.viewport.w + ' x ' + ctx.s.viewport.h} />
        {viaPublicIp && (
          <div className="link-note" data-testid="link-note">
            The links use your public IP. TCP port {new URL(base).port || '80'} must be forwarded on your router to this PC.
          </div>
        )}
        {lanOnly && (
          <div className="link-note" data-testid="link-note">
            Your public IP could not be found: these links only work in your own network.
          </div>
        )}
      </div>
    </div>
  );
}
