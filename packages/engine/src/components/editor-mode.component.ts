import { Component } from 'excalibur'

/**
 * Marker on the session-singleton entity: the tools are on this scene.
 * No fields; that it is there is the whole signal.
 *
 * Nobody asks for it by name. `services/runtime-mode.ts` reads and
 * writes it and gives the three questions a system may ask
 * (`isWorldAlive`, `isPlayedHere`, `areToolsHere`). With
 * `RuntimeModeComponent` beside it somebody builds in a world that is
 * alive, the "Live Run". See `docs/concepts/runtime-modes.md` and
 * `docs/concepts/editor-architecture.md`.
 */
export class EditorModeComponent extends Component {}
