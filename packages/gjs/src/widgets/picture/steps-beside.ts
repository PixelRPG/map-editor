import Gdk from '@girs/gdk-4.0'
import type Graphene from '@girs/graphene-1.0'
import { type Picture, type PictureInGame, StrokesInGame } from '@pixelrpg/drawing'
import { MOST_OWN_STEPS } from '@pixelrpg/engine'

import { signalsOf } from '../../utils/discard.ts'
import { nameOfStep, type OwnStepsRow } from './own-steps-row.ts'
import { StepMenu } from './step-menu.ts'

/** One of the pictures the game shows one after the other. */
export interface StepOnPage {
  /** Its own for as long as it is there, wherever it stands. */
  readonly id: string
  readonly ms: number
  readonly picture: Picture
}

/** The steps somebody draws for a picture of the game, as whoever looks after them gives them. */
export interface StepsOnPage {
  /** The picture itself and its steps behind it. Empty while it moves in another way, or not at all. */
  list(): readonly StepOnPage[]
  /** Draw them from now on: they begin as it moves at this moment. Answers whether that could be done. */
  begin(): boolean
  /** A copy of one, right behind it. Answers its id. */
  add(behind: string): string | null
  remove(id: string): boolean
  move(id: string, by: -1 | 1): boolean
  stay(id: string, ms: number): boolean
  /** One of them, to draw on. Its steps to take back are those of the picture. */
  inGame(id: string): PictureInGame
}

/** What the steps need of the page. Functions, for getters would keep the closed page: see {@link signalsOf}. */
export interface StepsHost {
  /** What the picture is worn on. */
  below(): Picture | null
  /** What is marked or being drawn is done with. */
  finish(): void
  /** The one to draw on is gone: what was in the hand belongs nowhere. */
  letGo(): void
  /** Another one is on the page. */
  wentTo(name: string): void
  /** The steps are others, and somebody did it here. */
  stepDone(): void
}

/**
 * The steps somebody draws for the picture on the page, in a row above it. One of them is drawn on at a time,
 * and the first is the picture itself: then {@link strokes} is `null`, and the page draws as it always does.
 */
export class StepsBeside {
  private steps: readonly StepOnPage[] = []
  private at = 0
  private drawn: StrokesInGame | null = null
  private marks: ReadonlyMap<string | null, readonly string[]> = new Map()
  /** While it is open. */
  private menu: { readonly id: string; readonly popover: StepMenu } | null = null

  constructor(
    private readonly row: OwnStepsRow,
    private readonly source: StepsOnPage,
    private readonly host: StepsHost,
  ) {
    const signals = signalsOf(row)
    signals.connect(row, 'chosen', (_r: OwnStepsRow, at: number) => this.goTo(at))
    signals.connect(row, 'again', (_r: OwnStepsRow, at: number) => this.openMenu(at))
    signals.connect(row, 'add', () => this.add())
    signals.onEnd(() => this.menu?.popover.popdown())
    this.readAgain()
  }

  /** Whether there are any. */
  get areThere(): boolean {
    return this.steps.length > 0
  }

  /** Draws on the step that is on the page; `null` on the picture itself. */
  get strokes(): StrokesInGame | null {
    return this.drawn
  }

  /** Which step is on the page, `null` for the picture itself. */
  get id(): string | null {
    return this.drawn ? this.steps[this.at].id : null
  }

  /** The one before the step on the page. */
  get before(): Picture | null {
    return this.drawn ? this.steps[this.at - 1].picture : null
  }

  /** Draw the steps of this picture from now on, the first one at once. Answers whether that could be done. */
  begin(): boolean {
    this.host.finish()
    if (!this.source.begin()) return false
    this.readAgain()
    this.goTo(1)
    this.host.stepDone()
    return true
  }

  /** Answers whether there is one at this place. */
  goTo(at: number): boolean {
    if (!this.steps[at]) return false
    if (at === this.at) return true
    // A stroke belongs to the step it began on.
    this.host.finish()
    this.show(at)
    return true
  }

  goBy(step: number): boolean {
    return this.goTo(this.at + step)
  }

  /** Something changed, here or by a friend. Whoever draws on a step stays at it, wherever it stands now. */
  readAgain(): void {
    const { id } = this
    this.steps = this.source.list()
    const at = this.steps.findIndex((step) => step.id === id)
    const isGone = id !== null && at < 0
    if (at >= 0) this.at = at
    // The one before it, which is the picture itself when there are no steps any more.
    else if (isGone) this.at = Math.max(0, Math.min(this.at - 1, this.steps.length - 1))
    this.showRow()
    if (isGone) {
      this.host.letGo()
      this.show(this.at)
    } else this.drawn?.readAgain()
  }

  /** In which colours somebody else is at which step, `null` for the picture itself. */
  setMarks(marks: ReadonlyMap<string | null, readonly string[]>): void {
    this.marks = marks
    for (const [at, { id }] of this.steps.entries()) this.row.setMarks(at, marks.get(at === 0 ? null : id) ?? [])
  }

  private show(at: number): void {
    this.at = at
    const step = at > 0 ? this.steps[at] : null
    this.drawn = step && new StrokesInGame(this.source.inGame(step.id), step.picture)
    if (this.areThere) this.row.setActive(at)
    this.host.wentTo(nameOfStep(at))
  }

  private showRow(): void {
    const { steps, row } = this
    row.setSteps(
      steps.map(({ picture }) => picture),
      this.host.below(),
      steps.length < MOST_OWN_STEPS,
    )
    if (this.areThere) row.setActive(this.at)
    this.setMarks(this.marks)
    this.followMenu()
  }

  private add(): void {
    this.host.finish()
    const id = this.source.add(this.steps[this.at].id)
    if (id === null) return
    this.readAgain()
    this.goTo(this.steps.findIndex((step) => step.id === id))
    this.host.stepDone()
  }

  private openMenu(at: number): void {
    const button = this.row.buttonAt(at)
    if (!button || !this.goTo(at)) return
    this.host.finish()
    const { id } = this.steps[at]
    const popover = new StepMenu(this.inMenu(at), this.row.isTight)
    const signals = signalsOf(popover)
    const change = (run: () => boolean) => {
      if (run()) this.host.stepDone()
    }
    signals.connect(popover, 'stay', (_m: StepMenu, ms: number) => change(() => this.source.stay(id, ms)))
    signals.connect(popover, 'move', (_m: StepMenu, by: number) => change(() => this.source.move(id, by < 0 ? -1 : 1)))
    signals.connect(popover, 'remove', () => change(() => this.source.remove(id)))
    signals.connect(popover, 'closed', () => {
      this.menu = null
    })
    this.menu = { id, popover }
    popover.set_parent(this.row)
    this.pointMenu(at)
    popover.popup()
  }

  /** It goes along with its step, and is gone with it. */
  private followMenu(): void {
    if (!this.menu) return
    const { id, popover } = this.menu
    const at = this.steps.findIndex((step) => step.id === id)
    if (at < 0) {
      popover.popdown()
      return
    }
    popover.showStep(this.inMenu(at))
    this.pointMenu(at)
  }

  private pointMenu(at: number): void {
    const [isKnown, area] = this.row.buttonAt(at)?.compute_bounds(this.row) ?? [false, null]
    // One that was just made has no place yet.
    if (!isKnown || !area || area.get_width() === 0) return
    this.menu?.popover.set_pointing_to(rectangleOf(area))
  }

  private inMenu(at: number) {
    return {
      name: nameOfStep(at),
      ms: this.steps[at].ms,
      canGoEarlier: at > 1,
      canGoLater: at > 0 && at < this.steps.length - 1,
      canRemove: at > 0,
    }
  }
}

const rectangleOf = (area: Graphene.Rect) =>
  new Gdk.Rectangle({
    x: Math.round(area.get_x()),
    y: Math.round(area.get_y()),
    width: Math.round(area.get_width()),
    height: Math.round(area.get_height()),
  })
