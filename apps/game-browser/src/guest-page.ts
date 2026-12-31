import type { GuestVisit, VisitStage } from './guest-visit.ts'
import {
  askedWords,
  endWords,
  type GuestSpeech,
  nameWords,
  nobodyWords,
  searchingWords,
  waitingWords,
} from './guest-words.ts'

/** Where the page keeps what somebody is called, so that they need not type it again. */
const NAME_KEY = 'pixelrpg.guest-name'

type Shelf = Pick<Storage, 'getItem' | 'setItem'>

/** The part of the visit that the buttons of the page need. */
type Visit = Pick<GuestVisit, 'knock' | 'enterCode' | 'leave' | 'again'>

/** What is seen of the visit before and after the game, and over it. */
export class GuestPage {
  private stage: VisitStage = { at: 'name', sign: null }

  constructor(
    private readonly page: Document,
    private readonly speech: GuestSpeech,
    private readonly shelf: Shelf | undefined,
    private readonly visit: () => Visit,
    /** They go in with this tap, and have nothing more to type. */
    private readonly goesIn: () => void = () => {},
  ) {
    page.documentElement.lang = speech.language
    this.part('old').hidden = true
    this.part('font-word').textContent = speech.words.font
    this.field('name').value = this.keptName()
    this.part('form').addEventListener('submit', (event) => {
      event.preventDefault()
      this.go()
    })
    this.part('other').addEventListener('click', () => {
      if (hasEnded(this.stage)) {
        if (this.visit().again()) this.goesIn()
      } else void this.visit().leave()
    })
  }

  show(stage: VisitStage): void {
    this.stage = stage
    const { words } = this.speech
    const asks = stage.at === 'name' || stage.at === 'code' || stage.at === 'back'
    const [title, more] = this.sentences(stage)
    this.part('page').hidden = showsGame(stage)
    this.say('title', title)
    this.say('more', more)
    this.part('form').hidden = !asks
    this.part('font').hidden = stage.at !== 'over'
    this.part('dots').hidden = asks || hasEnded(stage) || showsGame(stage)
    this.field('name').hidden = stage.at !== 'name'
    this.field('code').hidden = stage.at !== 'code'
    const label = this.part('label') as HTMLLabelElement
    label.htmlFor = stage.at === 'code' ? 'code' : 'name'
    label.textContent = stage.at === 'code' ? words.code : words.name
    label.hidden = stage.at === 'back'
    this.part('go').textContent = stage.at === 'back' ? words.goOn : stage.at === 'code' ? words.next : words.knock
    this.say('other', this.otherWay(stage))
    this.say('note', noteOf(stage, this.speech))
    // A phone would push its keyboard over a page nobody has read yet.
    if (stage.at === 'code') this.field('code').focus()
    else if (stage.at === 'back') this.part('go').focus()
    else if (hasEnded(stage)) this.part('other').focus()
    else if (stage.at === 'playing') this.part('game').focus()
  }

  private go(): void {
    if (this.stage.at === 'code') {
      const code = this.field('code').value
      if (!/[A-Za-z0-9]/.test(code)) return
      this.visit().enterCode(code)
      this.goesIn()
      return
    }
    const name = this.field('name').value.trim()
    this.keepName(name)
    if (this.visit().knock(name)) this.goesIn()
  }

  private sentences(stage: VisitStage): readonly [string, string?] {
    const { words } = this.speech
    switch (stage.at) {
      case 'name':
        return nameWords(this.speech, stage)
      case 'asked':
        return askedWords(this.speech, stage)
      case 'code':
        return stage.isWrong ? [words.wrongCode, stage.isMixedUp ? words.mixedUp : undefined] : ['']
      case 'over':
        return endWords(this.speech, stage)
      case 'waiting':
        return waitingWords(this.speech, stage)
      case 'searching':
        return searchingWords(this.speech, stage)
      case 'nobody':
        return nobodyWords(this.speech, stage)
      case 'playing':
        return ['']
      default:
        return [words[stage.at]]
    }
  }

  private otherWay(stage: VisitStage): string {
    const { words } = this.speech
    if (stage.at === 'knocking' || stage.at === 'asked') return words.cancel
    if (['waiting', 'searching', 'back'].includes(stage.at)) return words.stop
    if (stage.at === 'nobody') return words.again
    if (stage.at !== 'over') return ''
    if (stage.why === 'elsewhere') return words.here
    const comesBack = ['other-version', 'too-many-tries', 'is-building'].includes(stage.why)
    return comesBack ? words.again : words.knockAgain
  }

  private say(id: string, text: string | undefined): void {
    const part = this.part(id)
    part.textContent = text ?? ''
    part.hidden = !text
  }

  private part(id: string): HTMLElement {
    return this.page.getElementById(id) as HTMLElement
  }

  private field(id: 'name' | 'code'): HTMLInputElement {
    return this.part(id) as HTMLInputElement
  }

  private keptName(): string {
    try {
      return this.shelf?.getItem(NAME_KEY) ?? ''
    } catch {
      return ''
    }
  }

  private keepName(name: string): void {
    try {
      this.shelf?.setItem(NAME_KEY, name)
    } catch {
      // Then they type it again the next time.
    }
  }
}

const hasEnded = ({ at }: VisitStage): boolean => at === 'over' || at === 'nobody'

/** Whether the picture of the game is seen. A long search gets the whole page, with a way to stop. */
const showsGame = (stage: VisitStage): boolean =>
  stage.at === 'playing' || (stage.at === 'searching' && stage.hasPicture && !stage.isLong)

function noteOf(stage: VisitStage, speech: GuestSpeech): string {
  if (!showsGame(stage)) return ''
  if (stage.at === 'searching') return searchingWords(speech, stage)[0]
  return stage.at === 'playing' && stage.looksOn ? speech.words.looksOn : ''
}
