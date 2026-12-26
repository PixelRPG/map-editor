import {
  type Command,
  type EntityDefinition,
  type ObjectPlacement,
  PlaceObjectCommand,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'
import { readDoorTeleport } from '@pixelrpg/gjs/door-target'

export interface NewDoorQuestionContext {
  library(): EntityDefinition[]
  /** The thing as it is now on the open map; `null` when it is not there. */
  placementNow(placementId: string): ObjectPlacement | null
  /** Put the question on the screen. */
  show(placementId: string): { dismiss(): void }
}

/**
 * A door that leads nowhere yet asks where it goes as soon as it stands on a
 * map. It listens to what was done on the map, so it does not matter whether
 * the door came alone, as a copy or with a whole house: nobody has to call it.
 * Several at once (a village in one stroke) are one question, about the last.
 */
export class NewDoorQuestion {
  private open: { placementId: string; question: { dismiss(): void } } | null = null

  constructor(private readonly ctx: NewDoorQuestionContext) {}

  /** A command was applied; `origin` = by somebody else, who is asked on their own screen. */
  commandDone(command: Command, origin?: string): void {
    if (origin !== undefined || !(command instanceof PlaceObjectCommand)) return
    const { placement, replaced } = command.payload
    // A move and an edit replace the thing: it was asked about when it was new.
    if (replaced || !this.leadsNowhere(placement)) return
    this.drop()
    this.open = { placementId: placement.id, question: this.ctx.show(placement.id) }
  }

  /** The things of the map changed: a door that has an answer, or is gone, is not asked about any more. */
  thingsChanged(): void {
    if (!this.open) return
    const placement = this.ctx.placementNow(this.open.placementId)
    if (!placement || !this.leadsNowhere(placement)) this.drop()
  }

  drop(): void {
    this.open?.question.dismiss()
    this.open = null
  }

  private leadsNowhere(placement: ObjectPlacement): boolean {
    const teleport = readDoorTeleport(resolvePlacementDefinition(placement, this.ctx.library())?.components)
    return teleport !== null && !teleport.targetMapId
  }
}
