import { Component } from 'excalibur'
import type { Facing } from '../types/data/index.ts'

/**
 * Runtime-only override for the player's spawn position.
 *
 * When present on the session-singleton entity, {@link PlayerSystem}
 * uses `tileX/tileY` instead of looking for a `kind: 'spawn-point'`
 * placement on the map: the arrival tile of a door, where a loaded save
 * left the hero, or where a run on a map without a spawn point began. It is used once, so the next run on this map begins
 * on the spawn point.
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
  ) {
    super()
  }
}
