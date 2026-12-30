import { type Engine, EngineEvent, effectiveLanguages, MENU_WORDS, resolveText } from '@pixelrpg/engine'

/** How long the player looks at nothing before the page says why. */
export const PATIENCE_MS = 4000

/** What is needed of the engine. */
export type DrawnEngine = Pick<Engine, 'events' | 'mapEvents' | 'pauseRun' | 'playLocale' | 'gameProjectResource'>

/** The page around the picture. The message stands there, because the game's own windows cannot be drawn. */
export interface PicturePage {
  readonly canvas: { readonly style: Pick<CSSStyleDeclaration, 'visibility'> }
  readonly box: Pick<HTMLElement, 'hidden'>
  readonly text: { textContent: string | null }
  readonly button: { textContent: string | null }
}

/**
 * Hold the run while the browser has taken the picture away. When it gives it
 * back, the game goes on drawing and the player goes on from the pause. When
 * it does not, the page says so and offers to reload. Time in the background
 * does not count: there the picture often comes back only with the player.
 */
export function waitForPicture(
  engine: DrawnEngine,
  page: PicturePage,
  document: Pick<Document, 'hidden' | 'addEventListener'>,
  patience = PATIENCE_MS,
): void {
  let lost = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const say = (): void => {
    const fallback = effectiveLanguages(engine.gameProjectResource?.data?.languages).default
    const locale = engine.playLocale ?? fallback
    page.text.textContent = resolveText(MENU_WORDS.pictureGone, locale, fallback)
    page.button.textContent = resolveText(MENU_WORDS.reload, locale, fallback)
    page.box.hidden = false
    // Reloading goes on from the last save, so the game may make one of this moment.
    engine.mapEvents?.emit(EngineEvent.SAVE_POINT_REACHED, {})
  }
  const wait = (): void => {
    clearTimeout(timer)
    if (lost && !document.hidden && page.box.hidden) timer = setTimeout(say, patience)
  }
  engine.events.on(EngineEvent.GRAPHICS_LOST, () => {
    lost = true
    // A browser may paint a lost canvas white, with a broken picture on it.
    page.canvas.style.visibility = 'hidden'
    engine.pauseRun()
    wait()
  })
  engine.events.on(EngineEvent.GRAPHICS_RESTORED, () => {
    lost = false
    page.canvas.style.visibility = ''
    clearTimeout(timer)
    page.box.hidden = true
  })
  document.addEventListener('visibilitychange', wait)
}
