import {
  type Area,
  leftToTake,
  type Picture,
  type PixelChange,
  ProposalInHand,
  ProposalState,
  withChange,
} from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import { promptName } from '../editor/name-dialog.ts'
import type { ProposalCard } from './proposal-card.ts'

/** What somebody would like to be different, and the part of the picture they had marked. */
export interface ProposalWish {
  readonly words: string
  readonly part: Area | null
}

export interface ProposalAnswered {
  readonly state: ProposalState
  readonly wish?: ProposalWish
}

/** What the assistant proposes for the picture on the page. */
export interface PageProposal {
  /** Another one with every new proposal. */
  readonly id: string
  readonly why: string
  readonly change: PixelChange
  readonly answer: ProposalAnswered
}

/** Where the proposals for a picture come from, and where the answers go. */
export interface ProposalSource {
  read(): PageProposal | null
  answer(id: string, answer: ProposalAnswered): void
  /** Tells whenever {@link read} may have another one, until the answer is called. */
  follow(changed: () => void): () => void
}

/** What a proposal needs of the page it is on. */
export interface ProposalHost {
  readonly picture: Picture
  /** The marked part. */
  readonly part: Area | null
  /** What was marked or is being drawn is done with. */
  finish(): void
  /** Another picture as one step. Answers whether that could be done. */
  put(picture: Picture): boolean
  /** That step is done, tell everybody. */
  stepDone(): void
  /** Another picture is to be seen on the paper, see {@link ProposalBeside.seen}. */
  showPicture(): void
}

/** The proposal beside the picture somebody draws on: shows it, takes it or a part of it, and keeps what they say. */
export class ProposalBeside {
  private there: PageProposal | null = null
  private hand: ProposalInHand | null = null
  private wish: ProposalWish | undefined
  private isCompared = false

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

  /** The picture is another one, by a stroke, an undo or a friend. */
  pictureChanged(): void {
    this.putAway()
    if (this.hand?.stepped(this.host.picture)) this.say()
    this.show()
  }

  /** A part was marked, or is not any more. */
  partChanged(): void {
    const { hand, there, host } = this
    if (!hand || !there) return
    const { part, picture } = host
    const canTake = leftToTake(hand.change, picture, part).cells.length > 0
    this.card.setWords({ why: there.why, wish: this.wish?.words ?? null, isPart: !!part, canTake })
  }

  private readAgain(): void {
    const there = this.source.read()
    // The answer was written into the same folder, so one hears of that as well.
    if (there?.id === this.there?.id) return
    this.putAway()
    this.there = there
    // Answered the last time: that is over, whatever was said.
    this.hand = there?.answer.state === ProposalState.Open ? new ProposalInHand(there.change) : null
    this.wish = there?.answer.wish
    this.show()
  }

  private show(): void {
    const { hand, host, card } = this
    const isOpen = hand?.isOpen(host.picture) ?? false
    card.setView(isOpen ? 'question' : hand?.state === ProposalState.TurnedDown ? 'no' : null)
    if (!isOpen) return
    card.setPicture(this.proposed() ?? host.picture)
    this.partChanged()
  }

  private proposed(): Picture | null {
    const { picture } = this.host
    return this.hand && withChange(picture, leftToTake(this.hand.change, picture))
  }

  private compare(isShown: boolean): void {
    this.isCompared = isShown
    this.host.showPicture()
  }

  private take(): void {
    const { hand, host } = this
    if (!hand) return
    const { part } = host
    host.finish()
    const before = host.picture
    if (!host.put(withChange(before, leftToTake(hand.change, before, part)))) return
    hand.took(before, host.picture)
    this.say()
    host.stepDone()
  }

  private async askWhatElse(): Promise<void> {
    const { part } = this.host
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
    this.wish = { words, part }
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
