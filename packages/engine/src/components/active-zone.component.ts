import { Component } from 'excalibur'

/** What the tools draw while zones are edited: a zone, or none chosen yet. */
export interface ActiveZone {
  readonly zoneId: string | null
}

/**
 * Zones are being edited. While this is on the session singleton the tools
 * work on zones and the overlay shows them; without it they work on tiles and
 * things. So there is no second "zone mode" flag, and it ends with the map
 * like everything else on the singleton (see
 * `docs/concepts/editor-architecture.md`).
 *
 * `zoneId` is the zone Paint and Fill draw, or `null` when none is chosen:
 * the zones show, and Erase and Pick work, but there is nothing to paint with.
 *
 * `EditorSession` writes it and removes it when a tile, a terrain or a thing
 * is armed. `ZoneEditing` writes it for Pick, and when the zone is deleted.
 */
export class ActiveZoneComponent extends Component implements ActiveZone {
  constructor(readonly zoneId: string | null) {
    super()
  }
}
