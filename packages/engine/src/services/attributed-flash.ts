import type { EventEmitter } from 'excalibur'
import type { Command } from '../commands/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { parseAwarenessColour } from '../sync/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { type FlashCell, flashTiles } from './edit-flash.ts'
import { findTileMapForLayer } from './tile-paint.service.ts'

/**
 * Edit attribution: when an edit carries an `origin`, outline the tiles it
 * touched in that actor's colour (REDESIGN §8.3). The machine an AI
 * collaborator runs on and its peers see the same.
 *
 * Scope today is the AI — the only actor `origin` is ever set for — but
 * the mechanism is actor-generic: the colour arrives through an injected
 * {@link EditFlashOptions.colourFor}, so "Mia painted here" would be
 * a lookup, not a second controller.
 */

/** What the controller needs from the engine — injected so it tests without one. */
export interface EditFlashHost {
  getActiveScene(): MapScene | null
  reducedMotion(): boolean
}

/**
 * The colour to flash an `origin` in, or `null` to not flash it at all.
 * An unknown actor gets no outline rather than a neutral one that claims
 * an attribution nobody can read.
 */
export type OriginColourResolver = (origin: string) => string | null

export interface EditFlashOptions {
  events: EventEmitter<EngineEventMap>
  host: EditFlashHost
  colourFor: OriginColourResolver
}

/** Where to draw an attributed edit, and in whose colour. */
export interface EditFlashRequest {
  layerId: string
  tiles: readonly FlashCell[]
  colour: string
}

/**
 * Whether an edit should flash, and what to draw — the whole
 * decision, free of Excalibur and of the scene, so every branch is
 * reachable from a unit test.
 *
 * Both directions flash: an AI undo is as much "the AI changed this" as
 * its paint was, and the tiles it restores are the tiles it had touched.
 */
export function resolveEditFlash(
  command: Command,
  origin: string | undefined,
  colourFor: OriginColourResolver,
): EditFlashRequest | null {
  if (!origin) return null // the peer's own human edit — their cursor already says where they are
  const colour = colourFor(origin)
  if (!colour) return null
  // No footprint is a legitimate answer, not a gap: renaming a layer or
  // reordering planes changes no tiles, so there is nothing to point at.
  const footprint = command.footprint?.()
  if (!footprint || footprint.tiles.length === 0) return null
  return { layerId: footprint.layerId, tiles: footprint.tiles, colour }
}

/** Subscribe to the edits done here and those that come in, and flash attributed ones. Returns the unsubscribe function (engine stop). */
export function attachEditFlash({ events, host, colourFor }: EditFlashOptions): () => void {
  const flash = ({ command, origin, mapId }: { command: Command; origin?: string; mapId?: string }) => {
    const request = resolveEditFlash(command, origin, colourFor)
    const scene = request && host.getActiveScene()
    // On a map that is not on the screen there is nothing to point at, nor on a layer that is not loaded.
    if (!scene || (mapId !== undefined && mapId !== scene.mapResource.mapData.id)) return
    const target = findTileMapForLayer(scene, request.layerId)
    if (!target) return
    flashTiles(scene, target.tileMap, request.tiles, parseAwarenessColour(request.colour), host.reducedMotion())
  }
  const subscriptions = [
    events.on(EngineEvent.COMMAND_EXECUTED, flash),
    events.on(EngineEvent.REMOTE_COMMAND_APPLIED, flash),
  ]
  return () => {
    for (const one of subscriptions) one.close()
  }
}
