import { Component } from 'excalibur'

/**
 * Editor-only view flags that toggle independently — the user can
 * enable any combination of:
 *
 * - `showGrid` — Excalibur's debug grid lines on every tilemap.
 * - `dimInactiveLayers` — non-active-layer sprites + placements
 *   fade to {@link GRID_MODE_DIM_OPACITY} so the active layer's
 *   content is the dominant signal.
 * - `objectsVisible` — global show/hide for object placements,
 *   the Layers page's "Objects" row toggle (combined with each
 *   placement's per-layer visibility).
 * - `showWalls` — diagonal hatching over every blocking tile shape,
 *   the same overlay the tileset sheet and the palette draw. Answers
 *   "where are my walls?" without clicking every tile.
 * - `showBeginning` — somebody builds in a run and wants to see the map as
 *   the game begins and not as the world is by now (`services/as-it-begins.ts`).
 *
 * Earlier shape (`mode: 'normal' | 'grid'`) coupled the two — the
 * user could only get the dimming alongside the grid lines, or
 * neither. The two are conceptually independent (grid lines help
 * with tile alignment, dimming helps with layer focus), so they're
 * now separate booleans driven by separate GActions.
 *
 * Lives on the per-scene session-singleton entity (see
 * `docs/concepts/editor-architecture.md`). Pure rendering state —
 * runtime / play modes ignore both flags.
 *
 * Future editor view flags (`'wireframe'`, …) drop in as additional
 * boolean fields without breaking existing subscribers.
 */
export class EditorViewModeComponent extends Component {
  constructor(
    public showGrid: boolean,
    public dimInactiveLayers: boolean,
    public objectsVisible: boolean = true,
    public showWalls: boolean = false,
    public showBeginning: boolean = false,
  ) {
    super()
  }
}

/** Snapshot shape published to subscribers + accepted by the engine setter. */
export interface EditorViewFlags {
  showGrid: boolean
  dimInactiveLayers: boolean
  objectsVisible: boolean
  showWalls: boolean
  showBeginning: boolean
}
