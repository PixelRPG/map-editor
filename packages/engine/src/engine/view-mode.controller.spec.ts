import { describe, expect, it } from '@gjsify/unit'
import { type Actor, TileMap } from 'excalibur'
import { ActiveLayerComponent, EditorViewModeComponent, PlacementIdComponent } from '../components/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open } from './played-project.ts'

/** A project in the editor, and how often one tile of its map is built from then on. */
async function rig() {
  const game = await open()
  Object.assign(game.engine.excalibur, {
    showDebug() {},
    debug: { tilemap: {}, entity: {}, collider: {}, body: {}, camera: {} },
  })
  const [tile] = game.entities().find((entity) => entity instanceof TileMap)!.tiles
  let built = 0
  const { clearGraphics } = tile
  tile.clearGraphics = () => {
    built++
    clearGraphics.call(tile)
  }
  const thing = () => (game.entities().find((entity) => entity.has(PlacementIdComponent)) as Actor).graphics
  return { ...game, built: () => built, thing }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the view of the editor on a map', async () => {
    await it('is there from the start, so writing it down builds no tile again', async () => {
      const { engine, scene, built } = await rig()
      engine.setObjectsVisible(true)
      expect(SessionState.get(scene(), EditorViewModeComponent)?.objectsVisible).toBe(true)
      expect(built()).toBe(0)
    })

    await it('hides the things and shows them again without a look at the tiles', async () => {
      const { engine, thing, built } = await rig()
      engine.setObjectsVisible(false)
      expect(thing().isVisible).toBe(false)
      engine.setObjectsVisible(true)
      expect(thing().isVisible).toBe(true)
      engine.setShowGrid(true)
      engine.setShowWalls(true)
      expect(built()).toBe(0)
    })

    await it('dims the other layers, tiles and things, and brings them back', async () => {
      const { engine, scene, thing, built } = await rig()
      SessionState.set(scene(), new ActiveLayerComponent('other'))
      engine.setDimInactiveLayers(true)
      expect(thing().opacity < 1).toBe(true)
      expect(built()).toBe(1)
      engine.setDimInactiveLayers(false)
      expect(thing().opacity).toBe(1)
      expect(built()).toBe(2)
    })
  })
}
