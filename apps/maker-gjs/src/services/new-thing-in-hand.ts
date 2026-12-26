import { type Command, PlaceObjectCommand } from '@pixelrpg/engine'

export interface NewThingInHandContext {
  /** The map somebody can put a thing on now; `null` on other pages and while the game runs. */
  openMap(): string | null
  /** Resolves once the map page knows every thing of the library. */
  thingsKnown(): Promise<void>
  /** Whether the library still has it. */
  isThere(thingId: string): boolean
  /** Take it in the hand, without a word. */
  arm(thingId: string): void
  sayPutItThere(): void
  /** Make it the chosen thing, once the press that put it down is over. */
  choose(placementId: string): void
  sayAgain(words: string): void
  now(): number
}

/** What was said about making it needs this long to be read. */
const READ_MS = 4000

interface Held {
  readonly thingId: string
  readonly mapId: string
  /** It is on the way into the hand: what is said now says what to do with it, too. */
  readonly isComing: boolean
  readonly said: { readonly words: string | null; readonly at: number } | null
}

/**
 * Who makes a thing beside the map wants it there: it is in the hand at once,
 * and the first one put down is the chosen thing. Only the first: somebody who
 * takes it again from the list wants several.
 */
export class NewThingInHand {
  private held: Held | null = null

  constructor(private readonly ctx: NewThingInHandContext) {}

  /** Whether a message about the new thing has to say what to do with it. */
  get isComing(): boolean {
    return this.held?.isComing === true
  }

  /** `thingId` was made. Answers whether it goes into the hand: only a map has a place for it. */
  made(thingId: string): boolean {
    const mapId = this.ctx.openMap()
    this.held = mapId === null ? null : { thingId, mapId, isComing: true, said: null }
    if (this.held) void this.take(this.held)
    return this.held !== null
  }

  /** A message about making it is up; `words` are what must not be lost with it, `null` when what comes next says it. */
  reported(words: string | null): void {
    if (this.held?.isComing) this.held = { ...this.held, said: { words, at: this.ctx.now() } }
  }

  /** Something is in the hand, or nothing. */
  handChanged(thingId: string | null): void {
    if (this.held && this.held.thingId !== thingId) this.held = null
  }

  /** A command was applied; `origin` = by somebody else. */
  commandDone(command: Command, origin?: string): void {
    const { held } = this
    if (!held || held.isComing || origin !== undefined || !(command instanceof PlaceObjectCommand)) return
    const { placement } = command.payload
    if (placement.defId !== held.thingId) return
    this.held = null
    this.ctx.choose(placement.id)
    // Its message went with the Undo, which cannot take back a thing that stands on a map.
    if (held.said?.words && this.ctx.now() - held.said.at < READ_MS) this.ctx.sayAgain(held.said.words)
  }

  private async take({ thingId, mapId }: Held): Promise<void> {
    await this.ctx.thingsKnown()
    const { held } = this
    // Another one was made meanwhile.
    if (!held?.isComing || held.thingId !== thingId) return
    if (this.ctx.openMap() !== mapId || !this.ctx.isThere(thingId)) {
      this.held = null
      return
    }
    this.held = { ...held, isComing: false }
    this.ctx.arm(thingId)
    if (!held.said) this.ctx.sayPutItThere()
  }
}
