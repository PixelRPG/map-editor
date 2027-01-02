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
import { unreadOnMaps } from './unread-on-maps.ts'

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
  entityLibrary: { id: string; name: string; components: { type: string; actions?: unknown[] }[]; states?: unknown[] }[]
  maps: { id: string; name: string; path: string }[]
  items: unknown[]
  tasks: unknown[]
  gameSystems: object
}
interface LaterMap {
  layers: object[]
  objectPlacements?: object[]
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
  const cave = later['maps/cave.json'] as LaterMap
  const at = { layerId: cave.layers.map((layer) => (layer as { id: string }).id)[0], tileX: 1, tileY: 1 }
  cave.layers.unshift({ id: 'sky', name: 'Sky', visible: true, plane: 'sky', sprites: 'AAEC' })
  const things = [
    { ...at, id: 'jukebox', inline: { id: 'j', name: 'Jukebox', components: [{ type: 'jukebox' }] } },
    { ...at, id: 'bird', layerId: 'sky', defId: 'chest' },
  ]
  cave.objectPlacements = [...things, ...(cave.objectPlacements ?? [])]
  const zones = [{ id: 'z', name: 'Pond', shape: 'circle' }]
  Object.assign(cave, { zones, music: { playlist: ['a', 'b'] }, floor: { blend: [] } })
  // A map without a size cannot open here, and is left as it is.
  const hills = { ...structuredClone(files['maps/cave.json'] as object), id: 'hills', columns: 'without-end' }
  project.maps.push({ ...project.maps[0], id: 'hills', name: 'Hills', path: './maps/hills.json' })
  return { ...later, 'maps/hills.json': hills }
}

const chestName = (files: GameFiles) =>
  (files['game-project.json'] as LaterProject).entityLibrary.find(({ id }) => id === 'chest')?.name ?? ''

/** What {@link openAndSave} changes itself: the older place of the name goes with it. */
const RENAMED = ['game-project.json name', 'game-project.json properties.gameTitle']

/** Open the game, and change something in the project and on every map. `unread` gets what it opened without. */
async function openAndSave(dir: string, unread: string[] = []): Promise<string[]> {
  const project = await loadProjectAsAtlas(`${dir}/game-project.json`)
  const store = new ProjectStore()
  const failed: string[] = []
  store.on('notice', ({ kind }) => void failed.push(kind))
  store.setProject(project)
  store.renameProject('Another name')
  unread.push(...project.resource.missingMaps().map(({ mapId }) => mapId))
  for (const { mapId, names } of unreadOnMaps(project.resource.data, store.mapDatas())) unread.push(mapId, ...names)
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
        const unread: string[] = []
        expect(await openAndSave(dir, unread)).toStrictEqual(['of-newer-maker'])
        expect(unread).toStrictEqual(['hills', 'cave', 'Sky', 'Pond', 'Jukebox', chestName(newer), '', ''])
        const written = read(dir, paths)
        expect(changedPaths(newer, written)).toStrictEqual(RENAMED)
        expect((written['maps/cave.json'] as LaterMap).layers[0]).toStrictEqual(
          (newer['maps/cave.json'] as LaterMap).layers[0],
        )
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
