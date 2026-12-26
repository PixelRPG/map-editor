import type { Engine } from '@pixelrpg/engine'

type Page = Pick<Document, 'hidden' | 'addEventListener'>

/**
 * Whether the page may be gone in a moment. WebKit goes to another address
 * without calling the page hidden, so `pagehide` counts as well. Ask for it
 * before {@link pauseWhenLeft}, whose save has to find it said.
 */
export function pageLeaving(view: Pick<Window, 'addEventListener'>, page: Pick<Document, 'hidden'>): () => boolean {
  let goes = false
  view.addEventListener('pagehide', () => {
    goes = true
  })
  // One that comes back out of the browser's cache.
  view.addEventListener('pageshow', () => {
    goes = false
  })
  return () => goes || page.hidden
}

/**
 * Pause a run when the player is no longer there: the page is hidden, or its
 * keys go to another window. Coming back does not end the pause, the player does.
 * Whoever hides a page may be closing it, and a phone says no more than that
 * it is hidden, so what they did is saved then.
 */
export function pauseWhenLeft(
  engine: Pick<Engine, 'pauseRun' | 'saveOnLeaving'>,
  view: Pick<Window, 'addEventListener'>,
  page: Page,
): void {
  view.addEventListener('blur', () => engine.pauseRun())
  view.addEventListener('pagehide', () => engine.saveOnLeaving())
  page.addEventListener('visibilitychange', () => {
    if (!page.hidden) return
    engine.saveOnLeaving()
    engine.pauseRun()
  })
}
