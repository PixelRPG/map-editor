import { EngineEvent } from '../types/index.ts'
import type { Said } from './what-crosses.ts'

/** So many a guest gets to read afterwards. Who had to wait for longer than that reads the last ones. */
const MOST_UNREAD = 32

/** The words that open a text and close it. A question is none of them: an answer that was given is not asked for again. */
const WORDS_OF_TEXT: ReadonlySet<EngineEvent> = new Set([EngineEvent.SHOW_TEXT_REQUESTED, EngineEvent.DIALOGUE_CLOSED])

/** What is open at the leader, and what was closed there. */
const WORDS_OF_BOX: ReadonlySet<EngineEvent> = new Set([
  ...WORDS_OF_TEXT,
  EngineEvent.ASK_REQUESTED,
  EngineEvent.ASK_ANSWERED,
])

/**
 * The leader's end: the texts that are said on the map of a guest who has not built it yet.
 * Make a new one for each scene, with what is `open` in it.
 */
export class TextsMeanwhile {
  private words: Said[]

  constructor(open: readonly Said[] = []) {
    this.words = open.filter(([type]) => WORDS_OF_TEXT.has(type))
  }

  hear(said: Said): void {
    if (!WORDS_OF_TEXT.has(said[0])) return
    // A copy: whoever said it may write into it afterwards.
    this.words.push(JSON.parse(JSON.stringify(said)) as Said)
    this.words = this.words.slice(-2 * MOST_UNREAD)
  }

  /** What they have missed; `null` = nothing was read without them. What is open still is no part of it for long. */
  get missed(): readonly Said[] | null {
    return this.words.some(([type]) => type === EngineEvent.DIALOGUE_CLOSED) ? this.words : null
  }
}

/** The text box of this device. */
export interface TextBox {
  say(said: Said): void
  /** Whether somebody here has read the text in it to the end, and nothing is left to keep. */
  isRead(): boolean
  /** The text in it is theirs to close from now on ({@link ownText}). */
  keep(): void
}

/** The same text for a box nobody else closes, and that tells nobody it is read. */
export function ownText([, event]: Said): Said {
  return [EngineEvent.SHOW_TEXT_REQUESTED, { ...event, isOwn: true }] as Said
}

/**
 * The guest's end: every text that began before their map was there is read by them, one after
 * the other, while the run goes on. What is said meanwhile waits behind it, until they
 * are as far as the leader; from then on a text closes with the leader, as ever. What waits
 * for them (`isTheirs`) goes before all of it, and a fight as well (`isCalm`).
 */
export class UnreadTexts {
  private unread: Said[] = []
  /** The one they read by themselves now. */
  private reading: Said | null = null
  /** The text or question that is open at the leader. */
  private open: { readonly said: Said; isHere: boolean; isLate: boolean } | null = null
  /** The map is not there yet, or nothing was shown on it. */
  private isBehind = true

  constructor(private readonly box: TextBox) {}

  /** Another scene begins. `goesOn`: it is the same run, so they still get to read what is left. */
  leave(goesOn: boolean): void {
    const { unread, reading } = this
    this.unread = goesOn ? [...(reading ? [reading] : []), ...unread] : []
    this.reading = this.open = null
    this.isBehind = true
  }

  /** The leader has said that. `false` = it is none of these words. */
  hear(said: Said): boolean {
    const [type] = said
    if (!WORDS_OF_BOX.has(type)) return false
    if (type === EngineEvent.SHOW_TEXT_REQUESTED || type === EngineEvent.ASK_REQUESTED) {
      const isHere = !this.isBehind && !this.reading && this.unread.length === 0
      this.open = { said, isHere, isLate: false }
      if (isHere) this.box.say(said)
    } else this.close(said)
    return true
  }

  /** Before a frame: show what is next. */
  next(isTheirs: boolean, isCalm: () => boolean): void {
    this.isBehind = false
    if (this.reading && !isCalm()) this.putAway(this.reading)
    const { open, unread, reading } = this
    if (open && !open.isHere && (isTheirs || (!reading && unread.length === 0))) {
      if (reading) unread.unshift(reading)
      this.reading = null
      Object.assign(open, { isHere: true, isLate: true })
      this.box.say(open.said)
    }
    if (this.reading || this.open?.isHere || unread.length === 0 || !isCalm()) return
    this.reading = unread.shift() ?? null
    if (this.reading) this.box.say(ownText(this.reading))
  }

  /** The box of this device has closed. */
  closed(): void {
    this.reading = null
  }

  /** It makes room for a fight, and is the first to come again. */
  private putAway(reading: Said): void {
    this.unread.unshift(reading)
    this.reading = null
    this.box.say([EngineEvent.DIALOGUE_CLOSED, {}])
  }

  private close(said: Said): void {
    const { open, box } = this
    this.open = null
    const isText = said[0] === EngineEvent.DIALOGUE_CLOSED
    if (!open) {
      if (!this.reading) box.say(said)
    } else if (!open.isHere) {
      if (isText) this.unread = [...this.unread, open.said].slice(-MOST_UNREAD)
    } else if (isText && open.isLate && !box.isRead()) {
      this.reading = open.said
      box.keep()
    } else box.say(said)
  }
}
