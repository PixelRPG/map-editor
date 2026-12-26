/**
 * The blank starter ships with working names ("Untitled Project", "Blank
 * Scene") in English. A new game gets friendly ones in the app's language,
 * written once: from then on they are the person's own words.
 */

import GLib from '@girs/glib-2.0'
import { type GameProjectData, type MapData, resolveText, SHIPPED_CREDITS } from '@pixelrpg/engine'
import { uiLanguage } from '@pixelrpg/gjs/ui-locale'
import { gettext as _ } from 'gettext'
import { newProjectId } from './new-project-id.ts'

function rewrite<T>(path: string, change: (data: T) => void): void {
  const data = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1])) as T
  change(data)
  GLib.file_set_contents(path, `${JSON.stringify(data, null, 2)}\n`)
}

/** What the pictures and sounds of the starter are called in the credits, in the language of the app. */
export const creditNames = (language = uiLanguage()): Record<string, string> =>
  Object.fromEntries(
    Object.entries(SHIPPED_CREDITS).map(([id, words]) => [id, resolveText({ ...words }, language, 'en')]),
  )

/** Make the freshly copied blank starter in `dir` a game of its own, called like its folder. */
export function nameNewGame(dir: string, credits = creditNames()): void {
  const file = (path: string) => GLib.build_filenamev([dir, path])
  const name = GLib.path_get_basename(dir)
  const entities: Record<string, string> = { scientist: _('Hero'), sign: _('Sign'), start: _('Start') }
  // A player reads it beside a saved game, so it is a place and nothing about the making of it.
  const mapName = _('Meadow')
  try {
    rewrite<GameProjectData>(file('game-project.json'), (project) => {
      project.id = newProjectId()
      project.name = name
      project.properties = { ...project.properties, gameTitle: name, description: _('My own game') }
      for (const map of project.maps) map.name = mapName
      for (const category of project.mapCategories ?? []) category.name = _('World')
      for (const entity of project.entityLibrary ?? []) entity.name = entities[entity.id] ?? entity.name
      for (const credit of project.credits ?? []) credit.name = credits[credit.id] ?? credit.name
    })
    rewrite<MapData>(file('maps/blank-scene.json'), (map) => {
      map.name = mapName
      for (const layer of map.layers) layer.name = _('Ground')
    })
    rewrite<{ name: string }>(file('spritesets/scientist.json'), (set) => {
      set.name = _('Hero')
    })
  } catch (error) {
    // The game still opens, under the names it was shipped with.
    console.warn(`[NewGame] Could not name the game in ${dir}:`, error)
  }
}
