import Gtk from '@girs/gtk-4.0'
import type { Place } from '@pixelrpg/drawing'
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
  /** Where their pen is on it; `null` while it is nowhere. */
  readonly place: Place | null
  /** The pen has not moved for a while. */
  readonly isResting: boolean
}

/** Who else is there, as whoever knows the others gives it. */
export interface FriendsSource {
  /** We are at the page from now on. Tells who else is, whenever that changes, until the answer is called. */
  come(changed: (friends: readonly FriendAtPicture[]) => void): () => void
  /** Where our own pen is, and on which picture. */
  tell(at: number, place: Place | null): void
}

export interface FriendsHost {
  /** Those of the page: when they end, we are gone. */
  readonly signals: SignalScope
  readonly canvas: PixelCanvas
  /** One is seen at a time, whatever the shape of the page. */
  readonly discs: readonly AvatarStack[]
  /** Which of the pictures is on the page. */
  at(): number
}

/** More discs would push the button out of the header of a small phone with very large letters. */
const MOST_DISCS = 3

/**
 * Who else is at the pictures of a page: a disc for each of them, and their pen
 * on the picture that is seen. What they draw comes by itself, stroke by stroke.
 */
export class FriendsHere {
  private friends: readonly FriendAtPicture[] = []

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

  private tell(): void {
    this.source.tell(this.host.at(), this.host.canvas.penPlace)
  }

  private show(friends: readonly FriendAtPicture[]): void {
    const { canvas, discs } = this.host
    const known = new Set(this.friends.map(({ id }) => id))
    const came = friends.filter(({ id }) => !known.has(id))
    this.friends = friends
    const words = friends.map(wordsOf).join('\n')
    const people = friends.map(({ id, name, colour }) => ({ peerId: id, name, color: colour, isAI: false }))
    for (const stack of discs) {
      stack.setParticipants(people.slice(0, MOST_DISCS), null)
      stack.set_visible(friends.length > 0)
      stack.set_tooltip_text(words)
      stack.update_property([Gtk.AccessibleProperty.LABEL], [words])
    }
    for (const friend of came) canvas.announce(wordsOf(friend), Gtk.AccessibleAnnouncementPriority.MEDIUM)
    this.showPens()
  }

  private showPens(): void {
    const at = this.host.at()
    this.host.canvas.setFriendPens(
      this.friends.flatMap(({ place, ...friend }) => (place && friend.at === at ? [{ ...friend, place }] : [])),
    )
  }
}

// Translators: %s is a friend who has the same picture open.
const wordsOf = ({ name }: FriendAtPicture) => _('%s is drawing here, too').replace('%s', () => name)
