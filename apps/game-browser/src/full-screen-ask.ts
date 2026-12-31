import { type Engine, EngineEvent, resolveText } from '@pixelrpg/engine'
import { FullScreen } from './full-screen.ts'
import { FULL_SCREEN_WORDS } from './full-screen-words.ts'

/** In the look of the page for a guest, on both pages. It scrolls where a phone is held sideways. */
const STYLE = `
@font-face { font-family: pixel; src: url(./fonts/fusion-pixel/fusion-pixel-12px-proportional-latin-subset.ttf); }
#full { position: fixed; z-index: 3; inset: 0; overflow: auto; display: flex; box-sizing: border-box; background: #2c1a10; color: #fff3dc; font: 18px/1.35 pixel, sans-serif; text-align: center; outline: none; padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left)); }
#full div { box-sizing: border-box; margin: auto; width: 100%; max-width: 560px; padding: 14px; background: #4a2b1a; border: 4px solid #a0643c; box-shadow: 0 0 0 2px #24120a; }
#full h1 { margin: 0 0 14px; font: inherit; }
#full p { margin: 0 0 14px; color: #ffd98a; }
#full button { display: block; width: 100%; min-height: 72px; padding: 8px 12px; border: 0; border-radius: 0; background: #e4b878; color: #24120a; font: inherit; }
#full button + button { min-height: 48px; margin-top: 14px; border: 2px solid #a0643c; background: none; color: inherit; }
#full button:focus-visible { outline: 3px solid #fff3dc; outline-offset: 2px; }
@media (min-width: 700px) and (min-height: 560px) { #full { font-size: 24px; } #full div { padding: 20px; } }
`

/** What the question needs of the page. */
export interface AskContext {
  readonly page: Document
  /** The language that is spoken, each time it is asked. */
  readonly language: () => string
  /** Whether any button of any gamepad is down. */
  readonly isPadDown: () => boolean
  readonly nextFrame: (tick: () => void) => void
  /** Let a run stand still that has begun meanwhile; answers whether it does by this. */
  readonly hold?: () => boolean
  readonly letGo?: () => void
}

interface OpenQuestion {
  readonly answered: Promise<void>
  close(): void
}

/**
 * Takes whoever plays to the whole screen: with the tap they make anyway, or by
 * asking once where there was none, or the browser refused.
 */
export class FullScreenAsk {
  private open: OpenQuestion | null = null
  /** The browser refused even the button for it. */
  private isHopeless = false

  constructor(
    readonly screen: FullScreen,
    private readonly ctx: AskContext,
  ) {}

  /** Somebody taps, clicks or presses a key, and the game begins with it. */
  tapped(): void {
    if (this.screen.isWelcome && !this.isHopeless) void this.enterOrAsk()
  }

  /** The game begins and nobody has pressed anything. Resolves with the answer, or at once where there is nothing to ask. */
  async ask(): Promise<void> {
    if (this.screen.isWelcome && !this.isHopeless) await this.show(false)
  }

  /** The row in the menu: whoever picks it means it, whatever they said before. */
  switchTo(isOn: boolean): void {
    if (isOn) void this.enterOrAsk()
    else this.screen.leave()
  }

  /** There is nothing left to play. */
  close(): void {
    this.open?.close()
  }

  private async enterOrAsk(): Promise<void> {
    if (!(await this.screen.enter())) await this.show(true)
  }

  private show(wasRefused: boolean): Promise<void> {
    this.open ??= this.build(wasRefused)
    return this.open.answered
  }

  private build(wasRefused: boolean): OpenQuestion {
    const { page, isPadDown, nextFrame, hold, letGo } = this.ctx
    const say = (words: keyof typeof FULL_SCREEN_WORDS) =>
      resolveText(FULL_SCREEN_WORDS[words], this.ctx.language(), 'en')
    const make = (tag: string, text = '') => Object.assign(page.createElement(tag), { textContent: text })
    const [style, box, title] = [make('style', STYLE), make('div'), make('h1', say('question'))]
    const [yes, no] = [make('button', say('yes')), make('button', say('no'))]
    const card = make('section')
    card.id = 'full'
    title.id = 'full-title'
    card.tabIndex = -1
    card.setAttribute('role', 'dialog')
    card.setAttribute('aria-modal', 'true')
    card.setAttribute('aria-labelledby', title.id)
    card.lang = this.ctx.language().split('-')[0] === 'de' ? 'de' : 'en'
    box.append(title, make('p', say(wasRefused ? 'byHand' : 'later')), yes, no)
    card.append(style, box)

    const before = page.activeElement as HTMLElement | null
    let isHeld = false
    let isOpen = true
    let answer = (): void => {}
    const answered = new Promise<void>((resolve) => (answer = resolve))
    const close = (): void => {
      if (!isOpen) return
      isOpen = false
      this.open = null
      card.remove()
      before?.focus?.()
      if (isHeld) letGo?.()
      answer()
    }
    const decline = (): void => {
      this.screen.sayNo()
      close()
    }
    yes.addEventListener('click', () => {
      void this.screen.enter().then((isOn) => {
        this.isHopeless = !isOn
        close()
      })
    })
    no.addEventListener('click', decline)
    // The keys belong to the question and not to the game behind it. What was down before may come up there.
    card.addEventListener('keydown', (event) => {
      event.stopPropagation()
      if (event.key === 'Escape') decline()
      if (!event.key.startsWith('Arrow')) return
      event.preventDefault()
      ;(page.activeElement === yes ? no : yes).focus()
    })
    card.addEventListener('focusout', ({ relatedTarget }) => {
      if (relatedTarget && !card.contains(relatedTarget as Node)) setTimeout(() => isOpen && yes.focus())
    })
    page.body.append(card)
    yes.focus()

    // No browser takes a gamepad for a gesture, and nobody shall be stuck here with one in their hands.
    let wasDown = true
    const look = (): void => {
      if (!isOpen) return
      isHeld ||= hold?.() ?? false
      const isDown = isPadDown()
      if (isDown && !wasDown) decline()
      wasDown = isDown
      nextFrame(look)
    }
    look()
    return { answered, close }
  }
}

/** The question on this page. */
export function fullScreenOnPage(language: () => string, run: Pick<AskContext, 'hold' | 'letGo'> = {}): FullScreenAsk {
  return new FullScreenAsk(new FullScreen(window, document, tabShelf()), {
    page: document,
    language,
    // Not there on a page over plain http in Firefox.
    isPadDown: () => (navigator.getGamepads?.() ?? []).some((pad) => pad?.buttons.some(({ pressed }) => pressed)),
    nextFrame: (tick) => requestAnimationFrame(tick),
    ...run,
  })
}

/** The row in the menu of the game, for as long as it can do something. */
export function offerFullScreen(engine: Pick<Engine, 'setFullScreen' | 'events'>, ask: FullScreenAsk): void {
  const { screen } = ask
  const tell = (): void => engine.setFullScreen(screen.state)
  tell()
  screen.onChanged(tell)
  engine.events.on(EngineEvent.FULL_SCREEN_REQUESTED, ({ on }) => ask.switchTo(on))
}

/** `undefined` where the browser keeps nothing for this page. */
function tabShelf(): Storage | undefined {
  try {
    return window.sessionStorage
  } catch {
    return undefined
  }
}
