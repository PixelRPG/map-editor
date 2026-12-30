import type { LineEvents } from './line-events.ts'

/** Somebody stands at the door and the person at this device says whether they come in. */
export interface Knock {
  /** What they call themselves, fit to be shown; `null` when they do not say. */
  readonly name: string | null
  /** Only the first answer counts. */
  answer(mayComeIn: boolean): void
}

/** `silent`: nobody said anything, which is no No. `later`: nobody new comes in just now. */
export type KnockAnswer = 'yes' | 'no' | 'silent' | 'later'

/** So long a question stays on the screen of somebody who does not look. */
export const ANSWER_MS = 60_000
/** So many more wait for their turn to be asked about. */
const MAX_WAITING = 3
/** After so many times No to a device nobody is asked about it again. */
const MAX_NOES = 3
/** Nor after so many questions about one that came to nothing: it may hang up each time before the answer. */
const MAX_QUESTIONS = 10
/** The longest a guest can have to wait. */
export const LONGEST_WAIT_MS = (MAX_WAITING + 1) * ANSWER_MS

interface Visitor {
  name: string | null
  /** The address of the device, where the door knows it. */
  from?: string
  /** Whose end is the end of the question. */
  events: Pick<LineEvents<{ ended: unknown }>, 'on'>
}

interface Question extends Visitor {
  settle: (answer: KnockAnswer) => void
}

/** Asks the person about everybody who is new, one after the other. */
export class DoorQuestions {
  private readonly waiting: Question[] = []
  private readonly tries = new Map<string, { noes: number; questions: number }>()
  private asked: Question | null = null
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(
    /** Who is asked about now; `null` when that question is over. */
    private readonly onKnock: (knock: Knock | null) => void,
    private readonly answerMs = ANSWER_MS,
  ) {}

  /** Resolves with the answer. Where nobody is asked, it is a No. */
  mayComeIn(visitor: Visitor): Promise<KnockAnswer> {
    const isUnwelcome =
      this.triesOf(visitor.from).noes >= MAX_NOES || this.triesOf(visitor.from).questions >= MAX_QUESTIONS
    if (isUnwelcome || this.waiting.length >= MAX_WAITING) return Promise.resolve('no')
    return new Promise((resolve) => {
      const question: Question = {
        ...visitor,
        settle: (answer) => {
          resolve(answer)
          this.over(question)
        },
      }
      visitor.events.on('ended', () => question.settle('no'))
      this.waiting.push(question)
      this.next()
    })
  }

  /** Everybody who still waits is told the same. */
  close(answer: 'no' | 'later' = 'no'): void {
    for (const question of [...this.waiting, ...(this.asked ? [this.asked] : [])]) question.settle(answer)
  }

  private next(): void {
    if (this.asked) return
    const question = this.waiting.shift()
    if (!question) return
    this.asked = question
    const tries = this.triesOf(question.from)
    tries.questions++
    this.timer = setTimeout(() => question.settle('silent'), this.answerMs)
    this.onKnock({
      name: question.name,
      answer: (mayComeIn) => {
        if (this.asked !== question) return
        if (mayComeIn) Object.assign(tries, { noes: 0, questions: 0 })
        else tries.noes++
        question.settle(mayComeIn ? 'yes' : 'no')
      },
    })
  }

  private over(question: Question): void {
    const at = this.waiting.indexOf(question)
    if (at >= 0) this.waiting.splice(at, 1)
    if (this.asked !== question) return
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.asked = null
    this.onKnock(null)
    this.next()
  }

  /** Counted for a device only: who comes over a relay cannot be told apart, and has the code from somebody. */
  private triesOf(from: string | undefined): { noes: number; questions: number } {
    const tries = (from !== undefined && this.tries.get(from)) || { noes: 0, questions: 0 }
    if (from !== undefined) this.tries.set(from, tries)
    return tries
  }
}
