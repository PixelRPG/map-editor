/**
 * From "New game" over "New map" to a tile that looks different, on real files
 * in a new directory per case. Every step had its own spec and was right, and
 * still nothing could be painted: the starter's project file names its sprite
 * sets without a `firstGid`, and the new map took them over like that.
 * GJS only: the node target stubs `gi`.
 */

import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { buildTileFillCommand, findTileMapForLayer, type MapData, MapScene, PaintTileCommand } from '@pixelrpg/engine'
import type { Entity, Sprite } from 'excalibur'
import { scaffoldProjectFrom } from './project-scaffold.ts'
import { loadProjectAsAtlas } from './project-loader.ts'
import { MAP_SIZE_PRESETS } from './project-store-maps.ts'
import { ProjectStore } from './project-store.ts'
import { loadStarterPacks } from './starter-pack-catalog.ts'
import { TEMPLATES_ROOT } from './templates.ts'

const GRASS = 5
const WATER = 0
const read = (path: string): MapData => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1]))

async function newGame() {
  const dir = `${GLib.dir_make_tmp('pixelrpg-new-map-XXXXXX')}/game`
  scaffoldProjectFrom(`${TEMPLATES_ROOT}/blank-starter`, dir)
  return { dir, ...(await openGame(dir)) }
}

async function openGame(dir: string) {
  const project = await loadProjectAsAtlas(`${dir}/game-project.json`)
  const store = new ProjectStore()
  store.setProject(project)
  return { project, store }
}

/** The map in a scene, as the canvas would show it. */
async function openMap({ project }: { project: Awaited<ReturnType<typeof loadProjectAsAtlas>> }, mapId: string) {
  const mapResource = await project.resource.loadMap(mapId)
  const entities: Entity[] = []
  const scene = Object.create(MapScene.prototype) as MapScene
  Object.assign(scene, {
    mapResource,
    world: { entityManager: { entities } },
    add: (entity: Entity) => void entities.push(entity),
  })
  mapResource.addToScene(scene)
  const layerId = mapResource.mapData.layers[0].id
  const found = findTileMapForLayer(scene, layerId)
  if (!found) throw new Error('the map has no ground')
  const { tileMap, editor } = found
  /** The id of the tile that is DRAWN on a cell, read back from where its picture was cut. */
  const drawn = (x: number, y: number): number | undefined => {
    const sprite = tileMap.getTile(x, y)?.getGraphics()[0] as Sprite | undefined
    if (!sprite) return undefined
    const set = project.resource.spriteSets.get('roguelike')
    const id = Object.entries(set?.sprites ?? {}).find(
      ([, s]) => s.sourceView.x === sprite.sourceView.x && s.sourceView.y === sprite.sourceView.y,
    )?.[0]
    return id === undefined ? undefined : Number(id)
  }
  const { columns, rows } = mapResource.mapData
  const gid = (id: number) => (mapResource.mapData.spriteSets?.[0].firstGid ?? 1) + id
  return {
    mapResource,
    drawn,
    paint: (tileX: number, tileY: number, id: number) =>
      new PaintTileCommand({ layerId, tileX, tileY, spriteId: gid(id), previousSprites: [] }).apply(scene),
    fill: (id: number) =>
      buildTileFillCommand(editor, mapResource, { columns, rows }, layerId, 0, 0, gid(id))?.apply(scene),
  }
}

const makeMap = (store: ProjectStore): string => {
  const id = store.createMap('Map 2', MAP_SIZE_PRESETS.small, 'Ground', {
    spriteSetId: 'roguelike',
    floorSpriteId: GRASS,
  })
  if (!id) throw new Error('no map was made')
  return id
}

export default async () => {
  await on('Gjs', async () => {
    await describe('painting on a map from "New map" in a new game', async () => {
      await it('shows the painted tile, then the filled ground', async () => {
        const game = await newGame()
        const map = await openMap(game, makeMap(game.store))
        expect(map.drawn(3, 3)).toBe(GRASS)
        map.paint(3, 3, WATER)
        expect(map.drawn(3, 3)).toBe(WATER)
        expect(map.drawn(4, 3)).toBe(GRASS)
        map.fill(WATER)
        expect(map.drawn(19, 13)).toBe(WATER)
      })

      await it('works on a copy of that map too', async () => {
        const game = await newGame()
        const id = makeMap(game.store)
        await openMap(game, id)
        const copy = game.store.duplicateMap(id, 'Copy')
        const map = await openMap(game, copy ?? '')
        map.paint(0, 0, WATER)
        expect(map.drawn(0, 0)).toBe(WATER)
      })

      await it('opens a map that was saved without the first tile id, and paints on it', async () => {
        const { dir, store } = await newGame()
        const path = `${dir}/maps/${makeMap(store)}.json`
        const saved = read(path)
        for (const ref of saved.spriteSets ?? []) delete (ref as { firstGid?: number }).firstGid
        GLib.file_set_contents(path, JSON.stringify(saved))
        const map = await openMap(await openGame(dir), saved.id)
        map.paint(3, 3, WATER)
        expect(map.drawn(3, 3)).toBe(WATER)
      })

      await it('paints with a pack that is put on a map without tiles', async () => {
        const game = await newGame()
        const id = game.store.createMap('Bare', MAP_SIZE_PRESETS.small) ?? ''
        await game.project.resource.loadMap(id)
        const entry = loadStarterPacks().find(({ pack }) => pack.id === 'roguelike')
        if (!entry) throw new Error('no such pack')
        expect(await game.store.addStarterPack(entry.pack, entry.descriptorPath, id)).toBeTruthy()
        const map = await openMap(game, id)
        map.paint(1, 1, WATER)
        expect(map.drawn(1, 1)).toBe(WATER)
      })
    })
  })
}
