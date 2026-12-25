import { type Engine, EngineEvent, effectiveLanguages } from '@pixelrpg/engine'

/** What the page is named after. */
export type NamedEngine = Pick<Engine, 'events' | 'playLocale' | 'gameProjectResource'>

/** Give the page the name of the loaded game, for the tab and the bookmark, and tell the browser which language is on it. */
export function namePage(engine: NamedEngine, page: { title: string; documentElement: { lang: string } }): void {
  const project = engine.gameProjectResource?.data
  if (project?.name) page.title = project.name
  const speak = (): void => {
    page.documentElement.lang = engine.playLocale ?? effectiveLanguages(project?.languages).default
  }
  speak()
  engine.events.on(EngineEvent.PLAYER_OPTIONS_CHANGED, speak)
}
