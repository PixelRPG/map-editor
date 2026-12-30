import { Component } from 'excalibur'
import type { HeroStart } from '../services/hero-start.ts'
import type { Facing } from '../types/data/index.ts'

/**
 * Runtime-only override for where the first hero begins, and with a loaded save the others.
 *
 * When present on the session-singleton entity, {@link PlayerSystem}
 * uses `tileX/tileY` instead of looking for a `kind: 'spawn-point'`
 * placement on the map: the arrival tile of a door, where a loaded save
 * left the hero. It is used once, so the next run on this map begins on the spawn point.
 *
 * **In-memory only** — never modifies the project's map data. The
 * map's real spawn-point placement stays untouched and is what
 * a full run from outside the editor uses.
 */
export class SpawnOverrideComponent extends Component {
  constructor(
    public tileX: number,
    public tileY: number,
    public facing?: Facing,
    /** Ignore the tile when it is a wall or not on the map; a save may name one that has become that. */
    public onlyIfOpen = false,
    /** Where the other heroes were when the game was saved, by their players. One who is not in it stands beside the first. */
    public readonly others: ReadonlyMap<string, HeroStart> = new Map(),
  ) {
    super()
  }
}
