import { Component } from 'excalibur'

/**
 * Marker on the session-singleton entity: the world of this scene is
 * alive. No fields; that it is there is the whole signal.
 *
 * Nobody asks for it by name. `services/runtime-mode.ts` reads and
 * writes it and gives the three questions a system may ask
 * (`isWorldAlive`, `isPlayedHere`, `areToolsHere`). See
 * `docs/concepts/runtime-modes.md`.
 */
export class RuntimeModeComponent extends Component {}
