/**
 * A command whose result asks what is there must be lifted off before a
 * friend's edit goes in under it (`applyUnder`), and is done anew on top. That
 * is the name of a layer, the floor and the size of the map, and every change of the list of
 * layers: a place in it means something else once the friend moved, added or
 * removed one. A thing, too: an undo by the friend asks whether it was changed.
 * `null` for a command that asks nothing. Tiles are not lifted, their history
 * knows what lies where; only a layer that came back with a stroke is.
 */

import type { Scene } from 'excalibur'
import { MapScene } from '../scenes/map.scene.ts'
import { putThing, rememberTaken } from '../services/friends-work.ts'
import { snapshotLayerContent } from '../services/layer-content.service.ts'
import { placementById } from '../services/map-lookup.ts'
import type { ObjectPlacement } from '../types/data/index.ts'
import { DuplicateLayerCommand, RemoveLayerCommand } from './layer-content.command.ts'
import { AddLayerCommand, RenameLayerCommand } from './layer-lifecycle.command.ts'
import { ReorderLayerCommand, SetLayerPlaneCommand } from './layer-order.command.ts'
import { SetMapFloorCommand } from './map-floor.command.ts'
import { PlaceObjectCommand, RemoveObjectCommand } from './object-placement.command.ts'
import { paintsOnTaken, TileCommand } from './paint-tile.command.ts'
import { liftResize, ResizeMapCommand } from './resize-map.command.ts'
import type { Command } from './types.ts'

/**
 * Puts back what `command` is about to change, in whichever direction, as it is
 * at this moment. In the scene it is then applied to: each edit of a map that is
 * not on screen has a scene of its own.
 */
export function liftNow(scene: Scene, command: Command): Command | null {
  if (!(scene instanceof MapScene) || !scene.mapResource?.mapData) return null
  if (command instanceof TileCommand && !paintsOnTaken(scene, command)) return null
  const lifts = liftsOf(command)
  const lift = lifts?.now(scene) ?? null
  if (lifts?.isWhole) return lift
  const forget = rememberTaken(scene)
  return as(command, (on) => {
    lift?.apply(on)
    if (on instanceof MapScene) forget(on)
  })
}

/** Puts back what was there when `command` was made. */
export function liftOf(command: Command): Command | null {
  return liftsOf(command)?.made ?? null
}

interface Lifts {
  /** Puts back what was there when the command was made. */
  readonly made: Command
  /** Puts back what is there at this moment. */
  readonly now: (scene: MapScene) => Command | null
  /** `now` is all there is to put back: a name or a floor takes nothing off the map. */
  readonly isWhole?: true
}

/** All commands that ask what is there, and how each is lifted; `null` for any other. */
function liftsOf(command: Command): Lifts | null {
  if (command instanceof RenameLayerCommand) {
    const { layerId, name, previousName } = command.payload
    const made = new RenameLayerCommand({ layerId, name: previousName, previousName: name })
    return { made, now: (scene) => command.nameNow(scene), isWhole: true }
  }
  if (command instanceof SetMapFloorCommand) {
    const { before, after } = command.payload
    const made = new SetMapFloorCommand({ before: after, after: before })
    return { made, now: (scene) => command.floorNow(scene), isWhole: true }
  }
  if (command instanceof PlaceObjectCommand || command instanceof RemoveObjectCommand) {
    const { placement, replaced } = command.payload
    const { id } = placement
    return {
      made: putBack(command, id, command instanceof RemoveObjectCommand ? placement : replaced),
      now: ({ mapResource }) => putBack(command, id, placementById(mapResource.mapData, id)),
    }
  }
  if (command instanceof ResizeMapCommand) {
    const made = as(command, (scene) => command.revert(scene, { isLift: true }))
    return { made, now: (scene) => liftResize(scene, command) }
  }
  const now = liftLayer(command)
  return now && { made: inverse(command), now }
}

function liftLayer(command: Command): Lifts['now'] | null {
  if (command instanceof AddLayerCommand) {
    return (scene) => {
      const now = placeOf(scene, command.payload.layer.id)
      return now ? new AddLayerCommand({ layer: { ...now.layer }, index: now.index }) : inverse(command)
    }
  }
  if (command instanceof DuplicateLayerCommand || command instanceof RemoveLayerCommand) {
    return (scene) => {
      const content = snapshotLayerContent(scene, command.payload.layer.id)
      return content ? new DuplicateLayerCommand(content) : new RemoveLayerCommand(command.payload)
    }
  }
  if (command instanceof ReorderLayerCommand) {
    const { layerId } = command.payload
    return (scene) => {
      const now = placeOf(scene, layerId)
      return now && new ReorderLayerCommand({ layerId, index: now.index, previousIndex: now.index })
    }
  }
  if (command instanceof SetLayerPlaneCommand) {
    const { layerId, plane } = command.payload
    return (scene) => {
      const now = placeOf(scene, layerId)
      if (!now) return null
      const { index, layer } = now
      const back = { layerId, plane, previousPlane: layer.plane, index, previousIndex: index }
      return inverse(new SetLayerPlaneCommand(back))
    }
  }
  return null
}

function putBack(command: Command, id: string, thing: ObjectPlacement | undefined): Command {
  return as(command, (scene) => {
    if (scene instanceof MapScene) putThing(scene, id, thing)
  })
}

function inverse(command: Command): Command {
  return as(command, (scene) => command.revert(scene))
}

/** Never leaves this app and is never taken back, so it needs no kind of its own. */
function as({ kind, label, payload }: Command, apply: (scene: Scene) => void): Command {
  return { kind, label, payload, apply, revert: () => {} }
}

function placeOf({ mapResource }: MapScene, layerId: string) {
  const layers = mapResource?.mapData?.layers ?? []
  const index = layers.findIndex(({ id }) => id === layerId)
  return index < 0 ? null : { layer: layers[index], index }
}
