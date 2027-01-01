/**
 * From "New game" over "New map" to a tile that looks different, on real files
 * in a new directory per case. Every step had its own spec and was right, and
 * still nothing could be painted: the starter's project file names its sprite
 * sets without a `firstGid`, and the new map took them over like that.
 * GJS only: the node target stubs `gi`.
 */

import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import {
  buildEraseCommand,
  buildTerrainPaintCommand,
  buildTileFillCommand,
  buildTilePaintCommand,
  findTileMapForLayer,
  type MapData,
  MapScene,
  PaintTileCommand,
  type SpriteSetData,
} from '@pixelrpg/engine'
import type { Entity, Sprite } from 'excalibur'
import { scaffoldProjectFrom } from './project-scaffold.ts'
import { loadProjectAsAtlas } from './project-loader.ts'
import { MAP_SIZE_PRESETS } from './project-store-maps.ts'
import { ProjectStore } from './project-store.ts'
import { loadStarterPacks, loadTilesetPacks, sheetOfPack } from './starter-pack-catalog.ts'
import { choicesOfPacks } from '../widgets/world/tileset-choice.ts'
import { NEW_GAME_BRUSH_TILE, TEMPLATES_ROOT } from './templates.ts'

const GRASS = 5
const WATER = 0
/** A full tile, a corner of a flower bed. */
const RED_FLOWERS = 342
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
    const set = project.resource.spriteSets.get(mapResource.mapData.spriteSets?.[0].id ?? '')
    const id = Object.entries(set?.sprites ?? {}).find(
      ([, s]) => s.sourceView.x === sprite.sourceView.x && s.sourceView.y === sprite.sourceView.y,
    )?.[0]
    return id === undefined ? undefined : Number(id)
  }
  const { columns, rows } = mapResource.mapData
  const gid = (id: number) => (mapResource.mapData.spriteSets?.[0].firstGid ?? 1) + id
  const at = (tileX: number, tileY: number) => ({
    editor,
    mapResource,
    layerId,
    tileX,
    tileY,
    bounds: { columns, rows },
  })
  return {
    mapResource,
    drawn,
    /** How many tiles lie on a cell: more than one means the ground is still under the top one. */
    stack: (x: number, y: number) => tileMap.getTile(x, y)?.getGraphics().length ?? 0,
    pencil: (x: number, y: number, id: number) =>
      buildTilePaintCommand(editor, layerId, x, y, gid(id), mapResource).apply(scene),
    brush: (x: number, y: number, terrainId: string) =>
      buildTerrainPaintCommand({ ...at(x, y), terrain: { spriteSetId: 'roguelike', terrainId } })?.apply(scene),
    erase: (x: number, y: number) => buildEraseCommand(at(x, y))?.apply(scene),
    paint: (tileX: number, tileY: number, id: number) =>
      new PaintTileCommand({ layerId, tileX, tileY, spriteId: gid(id), previousSprites: [] }).apply(scene),
    fill: (id: number) =>
      buildTileFillCommand(editor, mapResource, { columns, rows }, layerId, 0, 0, gid(id))?.apply(scene),
  }
}

const choiceOfPackNamed = (id: string) => choicesOfPacks(new Set()).find((choice) => choice.id === id)

const makeMap = (store: ProjectStore): string => {
  const id = store.maps.createMap('Map 2', MAP_SIZE_PRESETS.small, 'Ground', {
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

      await it('gives the meadow back under everything that is erased', async () => {
        const game = await newGame()
        for (const id of ['blank-scene', makeMap(game.store)]) {
          const map = await openMap(game, id)
          const isMeadow = () => {
            for (let y = 0; y < 14; y++) for (let x = 0; x < 20; x++) if (map.drawn(x, y) !== GRASS) return false
            return true
          }
          map.pencil(2, 2, RED_FLOWERS)
          map.brush(2, 2, 'path')
          // The rim of the path shows the grass, though the flowers had replaced it.
          expect(map.stack(2, 2)).toBe(2)
          map.brush(6, 6, 'water')
          map.brush(10, 6, 'grass')
          map.pencil(12, 3, RED_FLOWERS)
          for (let y = 0; y < 14; y++) for (let x = 0; x < 20; x++) map.erase(x, y)
          expect(isMeadow()).toBe(true)
          expect(map.stack(2, 2)).toBe(1)
        }
      })

      await it('starts with flowers the meadow shows around, which can be walked over', async () => {
        const { mapResource } = await openMap(await newGame(), 'blank-scene')
        const set = mapResource.getSpriteSetResource('roguelike')?.data
        expect(set?.sprites.find(({ id }) => id === NEW_GAME_BRUSH_TILE)?.solid ?? false).toBe(false)
        const map = await openMap(await newGame(), 'blank-scene')
        map.pencil(2, 2, NEW_GAME_BRUSH_TILE)
        // A picture with a ground of its own would leave a square of another green.
        expect(map.stack(2, 2)).toBe(2)
      })

      await it('works on a copy of that map too', async () => {
        const game = await newGame()
        const id = makeMap(game.store)
        await openMap(game, id)
        const copy = game.store.maps.duplicateMap(id, 'Copy')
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

      await it('lies on the ground of a pack the game did not have, whichever it is', async () => {
        const grounds = choicesOfPacks(new Set()).map(({ id }) => id)
        expect(grounds.length).toBe(7)
        for (const { pack, descriptorPath } of loadTilesetPacks().filter(({ pack }) => grounds.includes(pack.id))) {
          const game = await newGame()
          await game.store.comingSheets.addPack(pack, descriptorPath, null)
          const ground = choiceOfPackNamed(pack.id)?.ground
          if (ground === undefined) throw new Error(`${pack.id} has no ground`)
          const id = game.store.maps.createMap('Map 2', MAP_SIZE_PRESETS.small, 'Ground', {
            spriteSetId: pack.id,
            floorSpriteId: ground,
          })
          const map = await openMap(game, id ?? '')
          expect([pack.id, map.drawn(3, 3)]).toStrictEqual([pack.id, ground])
        }
      })

      await it('gets the forest that comes along beside an own picture called forest', async () => {
        const { store } = await newGame()
        const forest = loadTilesetPacks().find(({ pack }) => pack.id === 'forest')
        if (!forest) throw new Error('no such pack')
        const data = { ...sheetOfPack(forest), id: 'forest', name: 'forest' } as SpriteSetData
        const own = await store.comingSheets.import({
          data,
          sourcePath: forest.descriptorPath.replace('.json', '.png'),
        })
        expect(own?.id).toBe('forest-2')
        expect(await store.comingSheets.addPack(forest.pack, forest.descriptorPath, null)).toStrictEqual({
          spriteSetId: 'forest',
        })
      })

      await it('paints with a pack that is put on a map without tiles', async () => {
        const game = await newGame()
        const id = game.store.maps.createMap('Bare', MAP_SIZE_PRESETS.small) ?? ''
        await game.project.resource.loadMap(id)
        const entry = loadStarterPacks().find(({ pack }) => pack.id === 'roguelike')
        if (!entry) throw new Error('no such pack')
        expect(await game.store.comingSheets.addPack(entry.pack, entry.descriptorPath, id)).toBeTruthy()
        const map = await openMap(game, id)
        map.paint(1, 1, WATER)
        expect(map.drawn(1, 1)).toBe(WATER)
      })
    })
  })
}
