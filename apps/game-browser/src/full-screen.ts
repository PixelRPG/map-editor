/** What the whole screen needs of the page. */
export type ScreenPage = Pick<
  Document,
  'hidden' | 'fullscreenEnabled' | 'fullscreenElement' | 'exitFullscreen' | 'addEventListener'
> & { readonly documentElement: Pick<HTMLElement, 'requestFullscreen'> }

/** And of the window around it. */
export type ScreenView = Pick<Window, 'matchMedia' | 'addEventListener'>

type Shelf = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** That somebody said no, or left: for as long as the tab is open, also when the page is loaded anew. */
export const NO_FULL_SCREEN_KEY = 'pixelrpg.no-full-screen'

/** Nothing of a browser is around the page: it was started from the home screen, or the window itself fills the screen. */
const FILLS_ALREADY = '(display-mode: fullscreen), (display-mode: standalone)'

/**
 * The one place that knows whether this page fills the screen, whether it can,
 * and whether whoever plays wants that. On an iPhone no page can.
 */
export class FullScreen {
  private readonly fillsAlready: MediaQueryList
  private readonly heard = new Set<() => void>()
  /** Where the browser keeps nothing for this page. */
  private saidNo = false
  private isGoing = false
  private wasOn: boolean

  constructor(
    view: ScreenView,
    private readonly page: ScreenPage,
    private readonly shelf?: Shelf,
  ) {
    this.fillsAlready = view.matchMedia(FILLS_ALREADY)
    this.wasOn = this.isOn
    // A page that goes leaves the full screen too, and nobody wanted that.
    view.addEventListener('pagehide', () => (this.isGoing = true))
    view.addEventListener('pageshow', () => (this.isGoing = false))
    page.addEventListener('fullscreenchange', () => this.turned())
    this.fillsAlready.addEventListener('change', () => this.tell())
  }

  get isOn(): boolean {
    return Boolean(this.page.fullscreenElement)
  }

  /** Whether it is on; `undefined` where whoever plays can change nothing about it. */
  get state(): boolean | undefined {
    if (this.isOn) return true
    const { fullscreenEnabled, documentElement } = this.page
    const can = fullscreenEnabled && typeof documentElement.requestFullscreen === 'function'
    return can && !this.fillsAlready.matches ? false : undefined
  }

  /** Whether the page may go there by itself, or ask: it can, and nobody was against it. */
  get isWelcome(): boolean {
    return this.state === false && !this.wasRefused
  }

  /**
   * Only in the moment of a tap, a click or a key, and before anything is waited
   * for. Answers whether it worked; that a browser refuses is no error.
   */
  async enter(): Promise<boolean> {
    this.remember(false)
    try {
      await this.page.documentElement.requestFullscreen({ navigationUI: 'hide' })
      // Chromium tells of it only with its next picture, and whoever leaves before that has left all the same.
      if (this.isOn) this.wasOn = true
      return true
    } catch {
      return false
    }
  }

  leave(): void {
    this.page.exitFullscreen().catch(() => {})
  }

  /** Whoever plays does not want it. */
  sayNo(): void {
    this.remember(true)
  }

  /** Hear when {@link state} may be another one. */
  onChanged(listener: () => void): void {
    this.heard.add(listener)
  }

  private turned(): void {
    // However they left: by the pause menu, by Escape, by a swipe.
    const hasLeft = this.wasOn && !this.isOn
    if (hasLeft && !this.page.hidden && !this.isGoing) this.sayNo()
    this.wasOn = this.isOn
    this.tell()
  }

  private tell(): void {
    for (const listener of this.heard) listener()
  }

  private get wasRefused(): boolean {
    try {
      return this.saidNo || this.shelf?.getItem(NO_FULL_SCREEN_KEY) === 'true'
    } catch {
      return this.saidNo
    }
  }

  private remember(no: boolean): void {
    this.saidNo = no
    try {
      if (no) this.shelf?.setItem(NO_FULL_SCREEN_KEY, 'true')
      else this.shelf?.removeItem(NO_FULL_SCREEN_KEY)
    } catch {
      // Then they are asked again when the page is loaded anew.
    }
  }
}
