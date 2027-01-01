import {
  type Command,
  type EntityDefinition,
  type MapData,
  type ObjectPlacement,
  PlaceObjectCommand,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'
import { type DoorTeleport, readDoorTeleport } from '@pixelrpg/gjs/door-target'

/**
 * What there is to ask about a door that was just put down: where it goes, or,
 * for a copy of a house, whether it shall have a room of its own.
 */
export type DoorQuestion = 'leads-nowhere' | 'same-room'

export interface NewDoorQuestionContext {
  library(): EntityDefinition[]
  maps(): Iterable<MapData>
  /** The thing as it is now on the open map; `null` when it is not there. */
  placementNow(placementId: string): ObjectPlacement | null
  /** Whether a room can be made for this door, and it is one of a house or a cave. */
  hasRoomToOffer(placementId: string): boolean
  /** Put the question on the screen. */
  show(placementId: string, question: DoorQuestion): { dismiss(): void }
  /** Nobody wants the next tap to put down the same again while there is a question about this one. */
  emptyTheHand(): void
}

/** What the engine tells of a command beside the command itself. */
export interface DoneHow {
  readonly origin?: string
  readonly partOf?: Command
  readonly redo?: true
}

/**
 * A door asks as soon as it stands on a map: one that leads nowhere yet where
 * it goes, one of a copied house whether it shall go on leading into the room of
 * the first. It listens to what was done on the map, so it does not matter whether
 * the door came alone, as a copy or with a whole house: nobody has to call it.
 * Several at once (a village in one stroke) are one question, about the last.
 *
 * The question stays until it is answered or put aside, or something else is done on the map.
 */
export class NewDoorQuestion {
  private open: { placementId: string; about: DoorQuestion; question: { dismiss(): void } } | null = null

  constructor(private readonly ctx: NewDoorQuestionContext) {}

  /** Whether the question on the screen is about this one. */
  isAbout(placementId: string): boolean {
    return this.open?.placementId === placementId
  }

  /** A command was applied; `origin` = by somebody else, who is asked on their own screen. */
  commandDone(command: Command, { origin, partOf, redo }: DoneHow = {}): void {
    if (origin !== undefined) return
    const placed = command instanceof PlaceObjectCommand ? command.payload : null
    // A move and an edit replace the thing: it was asked about when it was new.
    if (!placed || placed.replaced) {
      if (!partOf && placed?.placement.id !== this.open?.placementId) this.drop()
      return
    }
    const { placement } = placed
    if (!partOf) this.drop()
    if (!this.teleportOf(placement)) return
    const about = this.questionAbout(placement)
    if (!redo && (about || partOf)) this.ctx.emptyTheHand()
    if (!about) return
    this.drop()
    this.open = { placementId: placement.id, about, question: this.ctx.show(placement.id, about) }
  }

  /** The things of the map changed: a door that has an answer, or is gone, is not asked about any more. */
  thingsChanged(): void {
    if (!this.open) return
    const placement = this.ctx.placementNow(this.open.placementId)
    if (!placement || this.questionAbout(placement) !== this.open.about) this.drop()
  }

  drop(): void {
    this.open?.question.dismiss()
    this.open = null
  }

  private teleportOf(placement: ObjectPlacement): DoorTeleport | null {
    return readDoorTeleport(resolvePlacementDefinition(placement, this.ctx.library())?.components)
  }

  private questionAbout(placement: ObjectPlacement): DoorQuestion | null {
    const teleport = this.teleportOf(placement)
    if (!teleport) return null
    if (!teleport.targetMapId) return 'leads-nowhere'
    return this.isShared(placement.id, teleport) && this.ctx.hasRoomToOffer(placement.id) ? 'same-room' : null
  }

  /** Whether another door leads to the same place. */
  private isShared(placementId: string, { targetMapId, targetTileX, targetTileY }: DoorTeleport): boolean {
    for (const { objectPlacements = [] } of this.ctx.maps()) {
      for (const other of objectPlacements) {
        const there = other.id === placementId ? null : this.teleportOf(other)
        if (
          there?.targetMapId === targetMapId &&
          there.targetTileX === targetTileX &&
          there.targetTileY === targetTileY
        )
          return true
      }
    }
    return false
  }
}
