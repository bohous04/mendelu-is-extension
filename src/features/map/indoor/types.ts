// Indoor plans of the campus buildings: rooms, corridors, doors, windows, stairs, elevators and ramps per floor,
// adapted from MENDELU's My MENDELU map (see docs/DATA-SOURCES.md for the permission and its limits: no walls,
// no building interior outlines, never a 1:1 copy). scripts/mm-indoor.mjs writes one file per building,
// src/features/map/indoor/data/<IS building code>.json, in the raw shape below; plan.ts decodes it into IndoorPlan.
// Both shapes are a contract with the indoor routing (nav): change them only together with it, and bump `v`.

/** [longitude, latitude] in degrees, like the rest of the map (geometry.ts). */
export type LonLat = [number, number];

/**
 * room: an enclosed space (classroom, office, WC, ...); corridor: a walkable space (My MENDELU's `floor`,
 * `lobby` and `hall`); door: a door opening; window: a window in an outer or inner wall; stairs: a staircase
 * (emergency ones included, see `emergency`); elevator; ramp.
 */
export type IndoorKind = 'room' | 'corridor' | 'door' | 'window' | 'stairs' | 'elevator' | 'ramp';

/** What a room is for, as far as the map styles it. Only rooms have one. */
export type RoomCategory = 'class' | 'office' | 'wc' | 'food' | 'other';

export type IndoorFloor = {
  /** My MENDELU's floor id: what IndoorFeature.floor refers to. */
  id: number;
  /** My MENDELU's level: 0 or 1 is the ground floor depending on the building (see IndoorPlan.ground). */
  level: number;
  /** IS's name of the floor: "přízemí", "2. podlaží", "1. suterén". */
  label: string;
  /** The same, short, for the floor switcher: "P", "2", "S1". */
  short: string;
};

export type IndoorFeature = {
  /** My MENDELU's place id; unique within the building. */
  id: number;
  /** IndoorFloor.id of the floor the feature is on. */
  floor: number;
  kind: IndoorKind;
  /** Rooms only. */
  category?: RoomCategory;
  /** The IS room code ("Q01", "A35") when the room is in IS's room catalogue (rooms.json). */
  code?: string;
  /** A name to show where there is no IS code, or a corridor's or a staircase's name. */
  name?: string;
  /** Seats, for rooms that have them. */
  seats?: number;
  /** Emergency staircase (kind 'stairs' only). */
  emergency?: true;
  /**
   * The outline as an open ring (the last point is not repeated). Simplified to ~0.3 m, so a thin window or
   * door can come out as 2 points (a line); a stairs, elevator or door My MENDELU has only as a point has 1.
   */
  ring: LonLat[];
};

export type IndoorPlan = {
  /** IS building code: "Q", "A", ... */
  building: string;
  /** Day the My MENDELU data was read, YYYY-MM-DD. */
  generated: string;
  /** The level IS calls "přízemí". */
  ground: number;
  /** Ascending by level. */
  floors: IndoorFloor[];
  features: IndoorFeature[];
};

/**
 * The file format. Points are integers in millionths of a degree: a ring is a flat list
 * [lon0, lat0, dlon1, dlat1, ...] where the first pair is relative to `origin` and each next pair to the
 * point before it. Short keys keep the seven files at a few hundred KB together.
 */
export type RawPlan = {
  v: 1;
  b: string;
  generated: string;
  ground: number;
  origin: LonLat;
  /** [id, level] */
  floors: [number, number][];
  features: RawFeature[];
};

export type RawFeature = {
  id: number;
  f: number;
  k: IndoorKind;
  c?: RoomCategory;
  code?: string;
  n?: string;
  s?: number;
  e?: 1;
  g: number[];
};
