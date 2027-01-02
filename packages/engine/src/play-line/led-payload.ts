import { DuplicateLayerCommand, RemoveLayerCommand } from '../commands/layer-content.command.ts'
import { SetLayerLockedCommand, SetLayerVisibilityCommand } from '../commands/layer-flag.command.ts'
import { AddLayerCommand, RenameLayerCommand } from '../commands/layer-lifecycle.command.ts'
import { ReorderLayerCommand, SetLayerPlaneCommand } from '../commands/layer-order.command.ts'
import { SetMapFloorCommand } from '../commands/map-floor.command.ts'
import { PlaceObjectCommand, RemoveObjectCommand } from '../commands/object-placement.command.ts'
import {
  EraseTileCommand,
  FillTileCommand,
  PaintCellsCommand,
  PaintTileCommand,
} from '../commands/paint-tile.command.ts'
import { resizeError } from '../commands/resize-map.check.ts'
import { ResizeMapCommand, type ResizeMapPayload } from '../commands/resize-map.command.ts'
import {
  editError,
  type EditZonePayload,
  EditZoneCommand,
  paintError,
  PaintZoneCommand,
  type PaintZonePayload,
} from '../commands/zone.command.ts'
import { validateEntityDefinitionDetailed } from '../entity/validate.ts'
import { MapFormat } from '../format/MapFormat.ts'
import { ANY_MAP } from '../services/map-bounds.ts'
import { isLayerPlane } from '../types/data/LayerData.ts'
import { type MapData, mapFloorError } from '../types/data/MapData.ts'
import { isObjectPlacement } from '../types/data/ObjectPlacement.ts'
import { type Raw, rawOf } from './read.ts'

/*
 * What another device says it did to a map. Most commands believe what they are given: where
 * somebody built, it came from the app itself.
 */

type Check = (value: unknown) => boolean
type Shape = Readonly<Record<string, Check>>

const isText: Check = (value) => typeof value === 'string'
const isFlag: Check = (value) => typeof value === 'boolean'
const isIndex: Check = (value) => Number.isInteger(value)
const isIdOrNull: Check = (value) => value === null || isText(value)
const maybe =
  (check: Check): Check =>
  (value) =>
    value === undefined || check(value)
const of =
  (shape: Shape): Check =>
  (value) => {
    const raw: Raw | null = rawOf(value)
    return raw !== null && Object.entries(shape).every(([field, check]) => check(raw[field]))
  }

const list =
  (check: Check): Check =>
  (value) =>
    Array.isArray(value) && value.every(check)

const isSprites = list(of({ spriteSetId: isText, spriteId: isIndex }))
const CELL: Shape = { tileX: isIndex, tileY: isIndex, previousSprites: isSprites }

/** A thing that can be built: its shape, and no component this app does not know. */
const isThing: Check = (value) =>
  isObjectPlacement(value) && (!value.inline || validateEntityDefinitionDetailed(value.inline).errors.length === 0)

const isThingEdit = of({ placement: isThing, replaced: maybe(isThing), ifLike: maybe(isText) })

/** The rest of a map the layer may be on. Cells outside of the real one are left out when it is put there. */
const REST = { id: 'any', name: 'any', version: '1.0.0', tileWidth: 1, tileHeight: 1, ...ANY_MAP }

/**
 * A layer with its tiles and the things on it, each checked as in the file of a map and no harder: what a
 * game can have, its friends have to take. So any text is an id, and a name may be missing.
 */
function isLayer(layer: unknown, placements: unknown): boolean {
  const { id, name } = rawOf(layer) ?? {}
  if (!isText(id) || id === '' || !maybe(isText)(name) || !Array.isArray(placements)) return false
  if (!placements.every((thing) => isThing(thing))) return false
  try {
    MapFormat.validate({ ...REST, layers: [layer], objectPlacements: placements } as MapData)
    return true
  } catch {
    return false
  }
}

const isNewLayer: Check = (value) =>
  isLayer(rawOf(value)?.layer, []) && of({ index: maybe(isIndex), ifLike: maybe(isText) })(value)
const isWholeLayer: Check = (value) =>
  isLayer(rawOf(value)?.layer, rawOf(value)?.placements) && of({ index: isIndex, ifLike: maybe(isText) })(value)

/** Between which two a layer was, and at which height. */
const isSpot = maybe(of({ below: isIdOrNull, above: isIdOrNull, plane: maybe(isLayerPlane) }))
const MOVE: Shape = { layerId: isText, index: isIndex, previousIndex: isIndex, from: isSpot, to: isSpot, ifAt: isSpot }

const isFloor: Check = (value) => value === null || mapFloorError(value) === null

/** What was cut off comes back with an undo, and is built then. */
const isResize: Check = (value) => {
  const payload = value as ResizeMapPayload
  return resizeError(payload) === null && (payload.gone?.things ?? []).every(isThing)
}

/** A function, for a command and what runs it import each other: the classes are there once it is called. */
const checks = (): Shape => ({
  [PaintTileCommand.KIND]: of({ layerId: isText, spriteId: isIndex, ...CELL }),
  [EraseTileCommand.KIND]: of({ layerId: isText, ...CELL }),
  [FillTileCommand.KIND]: of({ layerId: isText, spriteId: isIndex, cells: list(of(CELL)) }),
  [PaintCellsCommand.KIND]: of({
    layerId: isText,
    cells: list(of({ layerId: maybe(isText), sprites: isSprites, ...CELL })),
  }),
  [PlaceObjectCommand.KIND]: isThingEdit,
  [RemoveObjectCommand.KIND]: isThingEdit,
  [AddLayerCommand.KIND]: isNewLayer,
  [DuplicateLayerCommand.KIND]: isWholeLayer,
  [RemoveLayerCommand.KIND]: isWholeLayer,
  [RenameLayerCommand.KIND]: of({ layerId: isText, name: isText, previousName: maybe(isText) }),
  [ReorderLayerCommand.KIND]: of(MOVE),
  [SetLayerPlaneCommand.KIND]: of({ ...MOVE, plane: isLayerPlane, previousPlane: maybe(isLayerPlane) }),
  [SetLayerVisibilityCommand.KIND]: of({ layerId: isText, visible: isFlag, previousVisible: isFlag }),
  [SetLayerLockedCommand.KIND]: of({ layerId: isText, locked: isFlag, previousLocked: isFlag }),
  [PaintZoneCommand.KIND]: (value) => paintError(value as PaintZonePayload) === null,
  [EditZoneCommand.KIND]: (value) => editError(value as EditZonePayload) === null,
  [ResizeMapCommand.KIND]: isResize,
  [SetMapFloorCommand.KIND]: of({ before: isFloor, after: isFloor }),
})

/** Whether the devices of a run know this kind of edit, which is every one of a map. */
export function isLedKind(kind: string): boolean {
  return Object.hasOwn(checks(), kind)
}

/** Whether a leader may say that, and `payload` is what an edit of that kind says. */
export function isLedPayload(kind: string, payload: unknown): boolean {
  const all = checks()
  return Object.hasOwn(all, kind) && all[kind](payload)
}
