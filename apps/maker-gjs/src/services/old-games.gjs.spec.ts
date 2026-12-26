/**
 * A game an older app wrote, opened and saved here on real files: what is
 * written is the old game. That it also plays is said in `old-games.spec.ts`
 * of the engine. GJS only: the node target stubs `gi`.
 */

import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { changedPaths, type GameFiles, OLD_GAMES } from '@pixelrpg/engine/old-games'
import { MapPersistenceController } from './map-persistence-controller.ts'
import { loadProjectAsAtlas } from './project-loader.ts'
import { ProjectStore } from './project-store.ts'

function put(files: GameFiles): string {
  const dir = GLib.dir_make_tmp('pixelrpg-old-game-XXXXXX')
  for (const sub of ['maps', 'spritesets']) GLib.mkdir_with_parents(`${dir}/${sub}`, 0o755)
  for (const [path, file] of Object.entries(files)) GLib.file_set_contents(`${dir}/${path}`, JSON.stringify(file))
  return dir
}

function read(dir: string, paths: readonly string[]): GameFiles {
  const text = (path: string) => new TextDecoder().decode(GLib.file_get_contents(`${dir}/${path}`)[1])
  return Object.fromEntries(paths.map((path) => [path, JSON.parse(text(path))]))
}

interface LaterProject {
  entityLibrary: { id: string; components: { type: string; actions?: unknown[] }[]; states?: unknown[] }[]
  items: unknown[]
  tasks: unknown[]
  gameSystems: object
}
interface LaterMap {
  layers: object[]
}

/** The same game with something of every kind that a later version may add. */
function fromLater(files: GameFiles): GameFiles {
  const later = structuredClone(files)
  const project = later['game-project.json'] as LaterProject
  const map = later['maps/blank-scene.json'] as LaterMap
  const weather = { type: 'weather', is: 'rain' }
  const chest = project.entityLibrary.find(({ id }) => id === 'chest')
  chest?.components.find(({ type }) => type === 'actions')?.actions?.unshift({ id: 'f', type: 'play-film', film: 'x' })
  if (chest) chest.states = [...(chest.states ?? []), { id: 'wet', when: weather, components: [] }]
  project.entityLibrary.find(({ id }) => id === 'coin')?.components.push({ type: 'sparkle' })
  project.items.push({ id: 'rocket', name: 'Rocket', kind: 'vehicle' })
  project.tasks.unshift({ id: 'later', title: 'Later', doneWhen: weather })
  Object.assign(project, { weather: { days: [1, 2] }, gameSystems: { ...project.gameSystems, weather: { on: 3 } } })
  Object.assign(map, { weather: 'rain' })
  Object.assign(map.layers[0], { tint: 'blue' })
  Object.assign(later['spritesets/my-drawings.json'] as object, { shine: true })
  // A map that does not open here is left as it is.
  Object.assign(later['maps/cave.json'] as object, { zones: [{ id: 'z', name: 'Pond', shape: 'circle' }] })
  return later
}

/** What {@link openAndSave} changes itself: the older place of the name goes with it. */
const RENAMED = ['game-project.json name', 'game-project.json properties.gameTitle']

/** Open the game, and change something in the project and on every map. */
async function openAndSave(dir: string): Promise<string[]> {
  const project = await loadProjectAsAtlas(`${dir}/game-project.json`)
  const store = new ProjectStore()
  const failed: string[] = []
  store.on('notice', ({ kind }) => void failed.push(kind))
  store.setProject(project)
  store.renameProject('Another name')
  const maps = new MapPersistenceController({
    getMapResource: (id) => project.resource.getMapResource(id) ?? null,
    projectPath: () => project.projectPath,
    isStroking: () => false,
    collectPaintedTiles() {},
    showSaveFailed: (_part, mapId) => void failed.push(mapId),
    sendMapEditorDataChange() {},
  })
  for (const id of project.resource.maps.keys()) maps.persistAtlasPosition(id, 8, 9)
  return failed
}

export default async () => {
  await on('Gjs', async () => {
    for (const { day, files, moved } of OLD_GAMES) {
      await describe(`a game of ${day}, saved again`, async () => {
        await it('has on the disk all that was in it', async () => {
          const paths = Object.keys(files)
          const dir = put(files)
          expect(await openAndSave(dir)).toStrictEqual([])
          const once = read(dir, paths)
          // The file of a sheet is written when somebody edits it.
          const here = moved.filter((path) => !path.startsWith('spritesets/'))
          expect(changedPaths(files, once)).toStrictEqual([...here, ...RENAMED].sort())
          await openAndSave(dir)
          expect(read(dir, paths)).toStrictEqual(once)
        })
      })
    }

    await describe('a game of a newer app', async () => {
      await it('opens, and keeps what this one does not know', async () => {
        const newer = fromLater(OLD_GAMES[OLD_GAMES.length - 1].files)
        const paths = Object.keys(newer)
        const dir = put(newer)
        expect(await openAndSave(dir)).toStrictEqual([])
        expect(changedPaths(newer, read(dir, paths))).toStrictEqual(RENAMED)
      })
    })

    await describe('the movements of an old cast', async () => {
      await it('are in the file of their sheet once the project no longer has them', async () => {
        const dir = put(OLD_GAMES[0].files)
        await openAndSave(dir)
        const { 'spritesets/scientist.json': sheet } = read(dir, ['spritesets/scientist.json'])
        const { characterAnimations } = sheet as { characterAnimations?: { id: string; frames: unknown[] }[] }
        const walk = characterAnimations?.find(({ id }) => id === 'walk-up')
        expect(walk?.frames).toStrictEqual([1, 2, 3, 4].map((spriteId) => ({ spriteId, duration: 200 })))
      })
    })
  })
}
