/** The game that people at random build, on disk, and somebody who has it open. */

import GLib from '@girs/glib-2.0'
import { GameProjectResource, type MapData, type SpriteSetData, TERRAIN_MASKS } from '@pixelrpg/engine'
import { dice } from '@pixelrpg/engine/dice'
import { open as playedProject } from '@pixelrpg/engine/played-project'
import { textureOf } from '@pixelrpg/gjs/drawing-picture'

import type { DeletedParts } from './deleted-parts.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore } from './project-store.ts'
import type { Side } from './two-games.test-data.ts'

/** Grass, waves, and behind them the shore: one tile for every way a cell can have water beside it. */
const [GRASS, WAVES, SHORE] = [1, 4, 8]
export const LAND = 'terrain'

function land(): SpriteSetData {
  const water = Object.fromEntries(TERRAIN_MASKS.map((mask, i) => [String(mask), SHORE + i]))
  const sprites = Array.from({ length: 64 }, (_, id) => ({ id, col: id % 8, row: Math.floor(id / 8) }))
  return {
    version: '1.0.0',
    id: LAND,
    name: 'Land',
    image: { id: 'image', path: 'terrain.png', type: 'image' },
    ...{ spriteWidth: 16, spriteHeight: 16, columns: 8, rows: 8, sprites },
    terrains: [{ id: 'water', name: 'Water', tiles: water, members: [WAVES] }],
  } as unknown as SpriteSetData
}

/** Grass to the left, water to the right, so that a new edge has something to go on with. */
function withLand(map: MapData): MapData {
  const cells = Array.from({ length: map.columns * map.rows }, (_, i) => [i % map.columns, Math.floor(i / map.columns)])
  const sprites = cells.map(([x, y]) => ({ x, y, spriteSetId: LAND, spriteId: x < 3 ? GRASS : WAVES }))
  return {
    ...map,
    floor: { layerId: 'ground', spriteSetId: LAND, spriteId: GRASS },
    spriteSets: [{ id: LAND, path: '../spritesets/terrain.json', type: 'spriteset', firstGid: 1 }],
    layers: map.layers.map((layer) => ({ ...layer, sprites })),
  }
}

export interface Person {
  readonly side: Side
  readonly store: ProjectStore
}

/** A game on disk, so that a map made meanwhile can be read. Its sheet is a small one, or `sheet`. */
export async function gameOnDisk(
  sheet: SpriteSetData = land(),
  png = picture(dice(1), 128),
): Promise<GameProjectResource> {
  const { data, maps } = await playedProject()
  const folder = GLib.dir_make_tmp('pixelrpg-random-XXXXXX')
  for (const name of ['maps', 'spritesets']) GLib.mkdir_with_parents(`${folder}/${name}`, 0o755)
  const write = (path: string, value: object) => GLib.file_set_contents(`${folder}/${path}`, JSON.stringify(value))
  for (const [id, map] of Object.entries(maps)) write(`maps/${id}.json`, withLand(map))
  // The file of a sheet can have another name in it than the project has for the sheet.
  write('spritesets/terrain.json', { ...sheet, id: 'land', image: land().image })
  GLib.file_set_contents(`${folder}/spritesets/terrain.png`, png)
  write('game-project.json', {
    ...data,
    spriteSets: [{ id: LAND, path: './spritesets/terrain.json', type: 'spriteset', firstGid: 1 }],
  })
  const resource = new GameProjectResource(`${folder}/game-project.json`, { preloadAllMaps: true })
  await resource.load()
  return resource
}

/** A picture of its own for every call. */
export function picture(random: () => number, width: number, height = width): Uint8Array {
  const data = Uint8Array.from({ length: width * height * 4 }, (_, at) => (at % 4 === 3 ? 255 : random() * 256))
  return textureOf({ data, width, height }).save_to_png_bytes().get_data() as Uint8Array
}

/** One of the players with a real store, for the game their side has open now. */
export function personOf(side: Side, deleted?: DeletedParts): Person {
  const store = new ProjectStore(undefined, deleted)
  const project = { resource: side.resource, projectPath: side.resource?.path, editHistories: side.histories }
  store.setProject(project as unknown as LoadedProject)
  store.liveEngine = () => side.engine
  // As the window does it.
  store.on('maps-changed', ({ added }) => void (added && side.resource?.loadMap(added)))
  return { side, store }
}
