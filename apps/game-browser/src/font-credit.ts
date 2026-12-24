import { type Engine, EngineEvent, effectiveLanguages, MENU_WORDS, resolveText, TITLE_PAGE } from '@pixelrpg/engine'

/** What the credit needs of the engine. */
export type CreditedEngine = Pick<Engine, 'events' | 'playLocale' | 'gameProjectResource'>

/**
 * Show the font's credit while the title page is open, and only then: over a
 * game it would cover the action hint and the text box. A project with credits
 * has a "Credits" row on that page, and the font is named there. Its first word is in
 * the language of the run.
 */
export function creditFontOnTitle(
  engine: CreditedEngine,
  credit: Pick<HTMLElement, 'hidden'>,
  word: { textContent: string | null },
): void {
  const say = (): void => {
    const fallback = effectiveLanguages(engine.gameProjectResource?.data?.languages).default
    word.textContent = resolveText(MENU_WORDS.font, engine.playLocale ?? fallback, fallback)
  }
  engine.events.on(EngineEvent.MENU_OPENED, ({ page }) => {
    if (page !== TITLE_PAGE || engine.gameProjectResource?.data?.credits?.length) return
    say()
    credit.hidden = false
  })
  engine.events.on(EngineEvent.MENU_CLOSED, ({ page }) => {
    if (page === TITLE_PAGE) credit.hidden = true
  })
  engine.events.on(EngineEvent.PLAYER_OPTIONS_CHANGED, say)
}
