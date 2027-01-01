// The project state. Everything an editor changes lives here and travels as
// operations (shared/ops.js). Collections are { byId, order }.

export type FieldType = 'atext' | 'text' | 'score' | 'time' | 'image' | 'color' | 'cscore';

export interface FieldDef {
  id: string;
  type: FieldType;
  n: number;          // "Text 1", "Score 2" ...
  name?: string;      // a name the user gave it ("Player Card"); the id stays
  elements?: number;  // CScore: sub objects, locked at creation
  variants?: number;  // CScore: outcomes, locked at creation
}

export interface Team {
  id: string;
  n: number;          // "Team 1"
}

// A colour: a hex code, or a link to a colour field: resolved for the
// element's own team, or for one given team (a free image has none of its own).
export interface ColorRef {
  hex?: string;
  field?: string;
  team?: string;
}

export interface FontStyle {
  b: boolean;
  i: boolean;
  u: boolean;
  s: boolean;
}

// Parameters that can be synced between all instances of one field (every
// team's "CScore 1", every instance of "Team 1 - Text 1").
export interface Params {
  align?: 'left' | 'center' | 'right';
  font?: string;
  size?: number;
  style?: FontStyle;
  color?: ColorRef;
  box?: { w: number; h: number };
  tint?: ColorRef | null;
  offset?: { x: number; y: number };
  variants?: (string | null)[];   // asset id per variant
}

export type ParamKey = keyof Params;

export interface Element {
  id: string;
  kind: 'field' | 'image';
  fieldId?: string;
  teamId?: string;    // team fields only
  inst?: number;      // instance number: "Text 1.2"
  assetId?: string;   // non-field image
  imageN?: number;    // "Image 3"
  x: number;
  y: number;
  p: Params;                              // this element's own values
  sync: Partial<Record<ParamKey, boolean>>; // synced params read the field's shared values
  hidden?: boolean;                       // not drawn, in the editor nor on the stream
}

export interface Layout {
  id: string;
  name: string;
  order: string[];    // layer order, top first
  elements: Record<string, Element>;
  // this layout's shared values per field: each layout has its own, so a
  // font size changed here does not change another layout
  sync?: Record<string, Params>;
}

export type ScoreValue = string | number | number[] | null;

export interface ScoreSet {
  id: string;
  name: string;
  values: Record<string, ScoreValue>;   // fieldId -> value
}

export interface Asset {
  id: string;
  kind: 'image' | 'font';
  name: string;       // the uploaded file's name
  mime: string;
  w?: number;
  h?: number;
}

export interface FontEntry {
  id: string;
  kind: 'upload' | 'google';
  family: string;
  assetId?: string;   // upload
  href?: string;      // google: the stylesheet URL
}

export interface Coll<T> {
  byId: Record<string, T>;
  order: string[];
}

export interface State {
  v: 1;
  viewport: { w: number; h: number };
  fields: Coll<FieldDef>;
  teams: Coll<Team>;
  // fieldId -> shared values every layout starts from (before layouts had
  // their own, the shared values of all of them)
  sync: Record<string, Params>;
  layouts: Coll<Layout>;
  sets: Coll<ScoreSet>;
  routing: Record<string, string>;        // teamId -> score set id
  atext: Record<string, string>;          // AText fieldId -> text
  assets: Record<string, Asset>;
  fonts: Coll<FontEntry>;
  counters: { image: number; inst: Record<string, number> };
}

export interface Op {
  p: string[];
  v?: unknown;
}
