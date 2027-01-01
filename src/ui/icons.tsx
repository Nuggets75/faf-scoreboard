// Line icons drawn to match the design mockup.
import type { CSSProperties } from 'react';
import resetPng from './img/reset.png';
import syncPng from './img/sync.png';

type P = { size?: number; style?: CSSProperties; className?: string };

function svg(size: number, children: React.ReactNode, props: P, viewBox = '0 0 24 24') {
  return (
    <svg width={size} height={size} viewBox={viewBox} style={props.style} className={props.className} aria-hidden="true">
      {children}
    </svg>
  );
}

export const Plus = (p: P) => svg(p.size || 14, <path d="M12 4v16M4 12h16" stroke="currentColor" strokeWidth="2.2" fill="none" />, p);

export const Arrow = (p: P) => svg(p.size || 16, <path d="M3 9h10V4l8 8-8 8v-5H3z" fill="currentColor" />, p);

export const Trash = (p: P) => svg(p.size || 16, (
  <g fill="currentColor">
    <rect x="4" y="4" width="16" height="3" rx="1" />
    <rect x="9" y="2" width="6" height="3" rx="1" />
    <path d="M5.5 8h13l-1.2 13.2a1 1 0 0 1-1 .8H7.7a1 1 0 0 1-1-.8z" />
  </g>
), p);

export const Pencil = (p: P) => svg(p.size || 14, <path d="M4 20l1-5L16 4l4 4L9 19z" fill="currentColor" />, p);

export const Eraser = (p: P) => svg(p.size || 20, (
  <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
    <path d="M14 4l6 6-9 9H6l-3-3z" />
    <path d="M9 9l6 6" />
    <path d="M11 20h10" />
  </g>
), p);

// The design's own graphics (white on transparent), drawn in the text colour
// at their own pixel size: the sync button's (the arrow pointing down takes
// the synced value, the one pointing up gives this one to all) and the reset
// view button's, intentionally alike.
function graphic(url: string, w: number, h: number, p: P) {
  const mask = 'url(' + url + ') center / 100% 100% no-repeat';
  return <span className={'graphic' + (p.className ? ' ' + p.className : '')} aria-hidden="true"
    style={{ width: w, height: h, WebkitMask: mask, mask, ...p.style }} />;
}

export const SyncIcon = (p: P) => graphic(syncPng, 24, 18, p);

export const ResetView = (p: P) => graphic(resetPng, 22, 20, p);

// Shown / hidden: an open eye, or one struck through.
export const Eye = ({ off, ...p }: P & { off?: boolean }) => svg(p.size || 18, (
  <g fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z" />
    <circle cx="12" cy="12" r="3.2" fill={off ? 'none' : 'currentColor'} />
    {off && <path d="M3 21L21 3" strokeWidth="2.4" />}
  </g>
), p);

// Opens the layout manager.
export const Suitcase = (p: P) => svg(p.size || 20, (
  <g>
    <path d="M8.5 7V5.2A1.7 1.7 0 0 1 10.2 3.5h3.6a1.7 1.7 0 0 1 1.7 1.7V7" fill="none" stroke="currentColor" strokeWidth="2" />
    <rect x="2.5" y="7" width="19" height="13.5" rx="2.2" fill="currentColor" />
    <path d="M2.5 12.6h19" stroke="#1b1b1b" strokeWidth="1.6" />
    <rect x="10" y="11" width="4" height="3.4" rx="0.8" fill="currentColor" stroke="#1b1b1b" strokeWidth="1.2" />
  </g>
), p);

export const Link = (p: P) => svg(p.size || 22, (
  <g fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
    <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L11.6 6" />
    <path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.6-1.6" />
  </g>
), p);

export const Lock = (p: P) => svg(p.size || 14, (
  <g fill="currentColor">
    <rect x="5" y="10" width="14" height="11" rx="2" />
    <path d="M8 10V7a4 4 0 0 1 8 0v3h-2V7a2 2 0 0 0-4 0v3z" />
  </g>
), p);

export const UploadArrow = (p: P) => svg(p.size || 14, <path d="M12 3l7 8h-4v9H9v-9H5z" fill="currentColor" />, p);

export const ImageIcon = (p: P) => svg(p.size || 28, (
  <g>
    <rect x="2" y="3" width="20" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
    <circle cx="8" cy="8.5" r="2" fill="currentColor" />
    <path d="M3 18l6-6 4 4 3-3 5 5z" fill="currentColor" />
  </g>
), p);

// Two short bars: this row can be dragged.
export const Grip = (p: P) => svg(p.size || 16, (
  <g fill="currentColor">
    <rect x="3" y="8.5" width="18" height="2.6" rx="1.3" />
    <rect x="3" y="13.4" width="18" height="2.6" rx="1.3" />
  </g>
), p);

export const Copy = (p: P) => svg(p.size || 14, (
  <g fill="currentColor">
    <rect x="8" y="8" width="12" height="13" rx="1.5" />
    <path d="M5 16V5a1 1 0 0 1 1-1h9v2H7v10z" />
  </g>
), p);

export const Close = (p: P) => svg(p.size || 12, <path d="M5 5l14 14M19 5L5 19" stroke="currentColor" strokeWidth="2" />, p);

export const AlignIcon = ({ align, ...p }: P & { align: 'left' | 'center' | 'right' }) => {
  const widths = [15, 10, 15, 10];
  return svg(p.size || 16, (
    <g fill="currentColor">
      {widths.map((w, i) => {
        const x = align === 'left' ? 3 : align === 'right' ? 18 - w : (21 - w) / 2;
        return <rect key={i} x={x} y={3 + i * 4.5} width={w} height="2.6" />;
      })}
    </g>
  ), p, '0 0 21 21');
};

export const Caret = (p: P) => svg(p.size || 12, <path d="M3 6h18L12 19z" fill="currentColor" />, p);

export const Download = (p: P) => svg(p.size || 16, <path d="M12 16l-6-7h4V3h4v6h4zM4 19h16v2H4z" fill="currentColor" />, p);
