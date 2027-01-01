import { type Area, type Picture, type PixelChange, ProposalInHand, ProposalState, withChange } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import { promptName } from '../editor/name-dialog.ts'
import type { ProposalCard } from './proposal-card.ts'

/** What somebody would like to be different, and the part of the picture they had marked. */
export interface ProposalWish {
  readonly words: string
  readonly part: Area | null
  /** Which of the pictures on the page they had before them. */
  readonly at: number
}

export interface ProposalAnswered {
  readonly state: ProposalState
  readonly wish?: ProposalWish
}

/** What the assistant proposes for the pictures on the page. */
export interface PageProposal {
  /** Another one with every new proposal. */
  readonly id: string
  readonly why: string
  /** One for each of them, in their order; without a pixel where it leaves one as it is. */
  readonly changes: readonly PixelChange[]
  readonly answer: ProposalAnswered
}

/** Where the proposals for the pictures come from, and where the answers go. */
export interface ProposalSource {
  read(): PageProposal | null
  answer(id: string, answer: ProposalAnswered): void
  /** Takes all that is left of it in one step, for pictures that belong together, also those that are not on the page. Answers whether that could be done. */
  takeAll?(id: string): boolean
  /** Tells whenever {@link read} may have another one, until the answer is called. */
  follow(changed: () => void): () => void
}

/** What stands beside the pictures of a page needs of it. Functions, for getters would keep the closed page: see {@link signalsOf}. */
export interface PageHost {
  /** All of them as they are now. */
  pictures(): readonly Picture[]
  /** The one that is seen. */
  at(): number
  /** What the one that is seen is worn on. */
  below(): Picture | null
  /** The marked part. */
  part(): Area | null
  /** What was marked or is being drawn is done with. */
  finish(): void
  /** What is being drawn is done with, and what is marked stays so. */
  finishStroke(): void
  /** Another picture in place of the one that is seen, as one step. Answers whether that could be done. */
  put(picture: Picture): boolean
  /** They were changed where they are kept. */
  readAgain(): void
  /** That step is done, tell everybody. */
  stepDone(): void
  /** Another picture is to be seen on the paper, see {@link ProposalBeside.seen}. */
  showPicture(): void
}

/** What a proposal needs of the page it is on. */
export interface ProposalHost extends PageHost {
  /** What each one shows, "Front"; several may show the same side. */
  readonly names: readonly string[]
  /** Another picture for all of them at once, still as one step. */
  putAll(pictures: readonly Picture[]): boolean
}

/**
 * The proposal beside the pictures somebody draws on: shows it for the one that
 * is seen, takes all of it or a part there, and keeps what they say.
 */
export class ProposalBeside {
  private there: PageProposal | null = null
  private hand: ProposalInHand | null = null
  private wish: ProposalWish | undefined
  private isCompared = false
  /** The pictures change by what is taken just now, which is no step somebody did. */
  private isTaking = false

  constructor(
    private readonly card: ProposalCard,
    private readonly source: ProposalSource,
    private readonly host: ProposalHost,
  ) {
    const signals = signalsOf(card)
    signals.connect(card, 'take', () => this.take())
    signals.connect(card, 'different', () => void this.askWhatElse())
    signals.connect(card, 'no', () => this.turnDown())
    signals.connect(card, 'again', () => this.askAgain())
    signals.connect(card, 'compared', (_card: ProposalCard, isShown: boolean) => this.compare(isShown))
    signals.onEnd(source.follow(() => this.readAgain()))
    this.readAgain()
  }

  /** The first picture there is something to say to, `null` without one. */
  get firstAt(): number | null {
    const at = this.host.pictures().findIndex((picture, one) => this.hand?.isOpen(one, picture))
    return at < 0 ? null : at
  }

  private get picture(): Picture {
    return this.host.pictures()[this.host.at()]
  }

  /** The picture with the proposal in it while somebody compares, else `null`. */
  get seen(): Picture | null {
    return this.isCompared ? this.proposed() : null
  }

  /** The person's own picture is on the paper again. Answers whether it was not. */
  putAway(): boolean {
    if (!this.isCompared) return false
    this.card.setCompared(false)
    return true
  }

  /** The picture is another one, by a stroke, an undo or a friend, or another one of them is on the page. */
  pictureChanged(): void {
    if (this.isTaking) return
    this.putAway()
    if (this.hand?.stepped(this.host.at(), this.picture)) this.say()
    this.show()
  }

  /** A part was marked, or is not any more. */
  partChanged(): void {
    const { hand, there, host } = this
    if (!hand || !there) return
    const [part, at] = [host.part(), host.at()]
    const canTake = hand.left(at, this.picture, part).cells.length > 0
    const scope = part ? null : this.scope(hand)
    this.card.setWords({ why: there.why, wish: this.wish?.words ?? null, isPart: !!part, canTake, scope })
  }

  /** What else changes with the picture one sees, before somebody takes it; nothing for one alone. */
  private scope({ changes }: ProposalInHand): string | null {
    const { names } = this.host
    if (names.length < 2) return null
    const sides = new Set(names)
    const changed = new Set(names.filter((_name, at) => (changes[at]?.cells.length ?? 0) > 0))
    // Clothes have one picture for each side, and the game moves them along with the steps.
    if (sides.size === names.length) {
      // Translators: what happens when one takes a proposal for clothes: they look different from every side.
      if (changed.size === sides.size) return _('Changes all sides.')
      // Translators: %s are sides of clothes that a proposal changes, "Front, Back".
      return _('Changes: %s.').replace('%s', () => [...changed].join(', '))
    }
    // Translators: what happens when one takes a proposal for a figure: it looks different from every side.
    if (changed.size === sides.size) return _('Changes all sides and steps.')
    // Translators: %s are sides of a figure that a proposal changes, "Front, Back".
    return _('Changes %s and the steps.').replace('%s', () => [...changed].join(', '))
  }

  private readAgain(): void {
    const there = this.source.read()
    // The answer was written into the same folder, so one hears of that as well.
    if (there?.id === this.there?.id) return
    this.putAway()
    this.there = there
    // Answered the last time: that is over, whatever was said.
    this.hand = there?.answer.state === ProposalState.Open ? new ProposalInHand(there.changes) : null
    this.wish = there?.answer.wish
    this.show()
  }

  private show(): void {
    const { hand, host, card, picture } = this
    const isOpen = hand?.isOpen(host.at(), picture) ?? false
    card.setView(isOpen ? 'question' : hand?.state === ProposalState.TurnedDown ? 'no' : null)
    if (!isOpen) return
    card.setPicture(this.proposed() ?? picture, host.below())
    this.partChanged()
  }

  private proposed(): Picture | null {
    const { hand, host, picture } = this
    return hand && withChange(picture, hand.left(host.at(), picture))
  }

  private compare(isShown: boolean): void {
    this.isCompared = isShown
    this.host.showPicture()
  }

  private take(): void {
    const { hand, host, there } = this
    if (!hand || !there) return
    const part = host.part()
    host.finish()
    const before = host.pictures()
    this.isTaking = true
    const isDone = this.takeIn(there.id, hand, part)
    // Also after a part: in a figure it went along into the steps.
    if (isDone) host.readAgain()
    this.isTaking = false
    if (!isDone) return
    hand.took(before, host.pictures())
    this.say()
    host.stepDone()
  }

  private takeIn(id: string, hand: ProposalInHand, part: Area | null): boolean {
    const { source, host, picture } = this
    if (part) return host.put(withChange(picture, hand.left(host.at(), picture, part)))
    if (source.takeAll) return source.takeAll(id)
    return host.putAll(host.pictures().map((one, at) => withChange(one, hand.left(at, one))))
  }

  private async askWhatElse(): Promise<void> {
    const [part, at] = [this.host.part(), this.host.at()]
    const { there } = this
    const words = await promptName(this.card, {
      heading: _('What should be different?'),
      body: part
        ? _('The assistant reads it when you talk to it next, with the part you marked.')
        : _('The assistant reads it when you talk to it next.'),
      // Translators: an example of what somebody would like to be different in a picture.
      placeholder: _('The roof in blue'),
      // Translators: a button: what was written goes to the assistant.
      accept: _('Tell it'),
      text: this.wish?.words,
    })
    // Meanwhile another proposal may have come, and the words are about this one.
    if (!words || this.there !== there) return
    this.wish = { words, part, at }
    this.say()
    this.partChanged()
  }

  private turnDown(): void {
    this.putAway()
    this.hand?.turnDown()
    this.say()
    this.show()
  }

  private askAgain(): void {
    this.hand?.askAgain()
    this.say()
    this.show()
  }

  private say(): void {
    if (this.there && this.hand) this.source.answer(this.there.id, { state: this.hand.state, wish: this.wish })
  }
}
