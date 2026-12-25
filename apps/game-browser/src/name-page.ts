import { type Engine, EngineEvent, gameNamed, nameText, resolveText, textLanguages } from '@pixelrpg/engine'

/** What the page is named after. */
export type NamedEngine = Pick<Engine, 'events' | 'playLocale' | 'gameProjectResource'>

/** Give the page the name of the loaded game, for the tab and the bookmark, and tell the browser which language is on it. */
export function namePage(engine: NamedEngine, page: { title: string; documentElement: { lang: string } }): void {
  const project = engine.gameProjectResource?.data
  const languages = textLanguages(project)
  const speak = (): void => {
    const locale = engine.playLocale ?? languages.default
    if (project?.name) page.title = resolveText(nameText(gameNamed(project), languages), locale, languages.default)
    page.documentElement.lang = locale
  }
  speak()
  engine.events.on(EngineEvent.PLAYER_OPTIONS_CHANGED, speak)
}
