import Gtk from '@girs/gtk-4.0'
import { type ChangedPixel, colourAt, type Picture, type Place, withChange } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import type { SignalScope } from '../../utils/signal-scope.ts'
import type { AvatarStack } from '../editor/roster-chip.ts'
import type { PixelCanvas } from './pixel-canvas.ts'

/** Somebody else who has one of the pictures of this page open, too. */
export interface FriendAtPicture {
  readonly id: string
  readonly name: string
  /** CSS-style colour token. */
  readonly colour: string
  /** Which of the pictures of the page. */
  readonly at: number
  /** Which step of it, for one that moves; `null` for the picture itself. */
  readonly step: string | null
  /** Where their pen is on it; `null` while it is nowhere. */
  readonly place: Place | null
  /** The pen has not moved for a while. */
  readonly isResting: boolean
  /** The stroke their hand is at now, on that picture. Another object whenever it grew. Only to look at. */
  readonly drawing: readonly ChangedPixel[] | null
}

/** Who else is there, as whoever knows the others gives it. */
export interface FriendsSource {
  /** We are at the page from now on. Tells who else is, whenever that changes, until the answer is called. */
  come(changed: (friends: readonly FriendAtPicture[]) => void): () => void
  /** Where our own pen is, on which picture and on which step of it. */
  tell(at: number, step: string | null, place: Place | null): void
  /** Our own stroke as it is now, by the number of each pixel. Each stroke is a map of its own. */
  draw(at: number, step: string | null, cells: ReadonlyMap<number, ChangedPixel>): void
  /** The hand went up. `isDone`: the stroke is in the picture; else it was broken off. */
  lift(isDone: boolean): void
}

export interface FriendsHost {
  /** Those of the page: when they end, we are gone. */
  readonly signals: SignalScope
  readonly canvas: PixelCanvas
  /** One is seen at a time, whatever the shape of the page. */
  readonly discs: readonly AvatarStack[]
  /** Which of the pictures is on the page. */
  at(): number
  /** Which step of it, `null` for the picture itself. */
  step(): string | null
  picture(): Picture
  /** In which colours somebody is at which step of this picture, `null` for the picture itself. */
  markSteps(colours: ReadonlyMap<string | null, readonly string[]>): void
  /** The stroke in our own hand, empty without one. */
  inHand(): ReadonlyMap<number, ChangedPixel>
  /** A friend drew on: put the picture on the canvas again. */
  showAgain(): void
}

/** More discs would push the button out of the header of a small phone with very large letters. */
const MOST_DISCS = 3

/**
 * Who else is at the pictures of a page: a disc for each of them, and their pen
 * on the picture that is seen. What they draw comes by itself, stroke by stroke; what is
 * seen of a stroke before that lies on the canvas alone, and nobody can pick or keep it.
 */
export class FriendsHere {
  private friends: readonly FriendAtPicture[] = []
  /** Our own stroke, as it was the last time it was seen. */
  private last: ReadonlyMap<number, ChangedPixel> | null = null

  constructor(
    private readonly host: FriendsHost,
    private readonly source: FriendsSource,
  ) {
    const { signals } = host
    signals.connect(host.canvas, 'pen-moved', () => this.tell())
    signals.onEnd(source.come((friends) => this.show(friends)))
    this.tell()
  }

  /** Another picture is on the page. */
  paperChanged(): void {
    this.tell()
    this.showPens()
  }

  /** Something on the page was drawn: the others are to see it grow. */
  tellStroke(): void {
    const cells = this.host.inHand()
    if (cells.size > 0) {
      this.last = cells
      this.source.draw(this.host.at(), this.host.step(), cells)
      return
    }
    if (!this.last) return
    const picture = this.host.picture()
    const isDone = [...this.last.values()].every(([x, y, colour]) => colourAt(picture, x, y) === colour)
    this.last = null
    this.source.lift(isDone)
  }

  /** The picture with the strokes the others are at. What we draw ourselves stays on top. */
  over(picture: Picture): Picture {
    const theirs = this.friends.flatMap((friend) => (this.isHere(friend) && friend.drawing ? friend.drawing : []))
    if (theirs.length === 0) return picture
    // A sheet may just have got wider tiles here or there.
    const cells = theirs.filter(([x, y]) => x < picture.width && y < picture.height)
    return withChange(picture, { cells: [...cells, ...this.host.inHand().values()] })
  }

  private tell(): void {
    this.source.tell(this.host.at(), this.host.step(), this.host.canvas.penPlace)
  }

  /** Whether they are at the picture that is seen, and at the same step of it. */
  private isHere({ at, step }: FriendAtPicture): boolean {
    return at === this.host.at() && step === this.host.step()
  }

  private show(friends: readonly FriendAtPicture[]): void {
    const { canvas, discs } = this.host
    const known = new Set(this.friends.map(({ id }) => id))
    const came = friends.filter(({ id }) => !known.has(id))
    const before = this.friends
    this.friends = friends
    const words = friends.map(wordsOf).join('\n')
    const people = friends.map(({ id, name, colour }) => ({ peerId: id, name, color: colour, isAI: false }))
    for (const stack of discs) {
      stack.setParticipants(people.slice(0, MOST_DISCS), null)
      stack.set_visible(friends.length > 0)
      stack.set_tooltip_text(words)
      stack.update_property([Gtk.AccessibleProperty.LABEL], [words])
    }
    if (areOthers(drawingsOf(before), drawingsOf(friends))) this.host.showAgain()
    for (const friend of came) canvas.announce(wordsOf(friend), Gtk.AccessibleAnnouncementPriority.MEDIUM)
    this.showPens()
  }

  private showPens(): void {
    this.host.canvas.setFriendPens(
      this.friends.flatMap((friend) =>
        friend.place && this.isHere(friend) ? [{ ...friend, place: friend.place }] : [],
      ),
    )
    const colours = new Map<string | null, readonly string[]>()
    for (const { at, step, colour } of this.friends) {
      if (at === this.host.at()) colours.set(step, [...(colours.get(step) ?? []), colour])
    }
    this.host.markSteps(colours)
  }
}

const drawingsOf = (friends: readonly FriendAtPicture[]) => friends.flatMap(({ drawing }) => (drawing ? [drawing] : []))

const areOthers = (before: readonly object[], now: readonly object[]) =>
  before.length !== now.length || before.some((one, at) => one !== now[at])

// Translators: %s is a friend who has the same picture open.
const wordsOf = ({ name }: FriendAtPicture) => _('%s is drawing here, too').replace('%s', () => name)
