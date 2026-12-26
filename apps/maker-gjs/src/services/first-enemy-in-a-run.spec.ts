/**
 * What a child does first, really played: a bare game, one new enemy, Play.
 * Needs a canvas, so it runs in the GJS leg only.
 */

import { describe, expect, it } from '@gjsify/unit'
import {
  applyEntityUpsert,
  type EntityDefinition,
  type ObjectPlacement,
  PlacementIdComponent,
  SessionState,
  TouchInputComponent,
} from '@pixelrpg/engine'
import { DOM_AVAILABLE, open } from '@pixelrpg/engine/played-project'

import { createThing } from './new-thing.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore, type ProjectStoreIo } from './project-store.ts'

/** The enemy stands beside the start: without one, a run begins where no enemy sees the hero. */
async function play(tilesAway: number) {
  const game = await open()
  const { engine, data, maps } = game
  for (const map of data.maps) map.type = 'map'
  const store = new ProjectStore({
    writeText: () => true,
    pathInFolder: (folder: string, path: string) => folder + path,
    exists: () => false,
  } as unknown as ProjectStoreIo)
  store.setProject({
    resource: { path: '/tmp/first-enemy-spec/game-project.json', data, spriteSets: new Map(), maps: new Map() },
  } as unknown as LoadedProject)
  const made = createThing(store, [], 'enemy', (msgid) => msgid)!
  const start = { id: 'start', name: 'Start', components: [{ type: 'spawn-point', spawnId: 'player' }] }
  applyEntityUpsert(data, start as unknown as EntityDefinition)
  engine.projectChanged()
  const at = { x: 2, y: 2 }
  const enemy: ObjectPlacement = {
    id: 'plum',
    defId: made.id,
    layerId: 'ground',
    tileX: at.x,
    tileY: at.y + tilesAway,
  }
  maps.room.objectPlacements = [{ id: 'flag', defId: 'start', layerId: 'ground', tileX: at.x, tileY: at.y }, enemy]
  await engine.loadMap('cave')
  await engine.loadMap('room')
  engine.setRuntimeMode(true)
  game.frame(2)
  return {
    ...game,
    hearts: () => engine.getRuntimeSnapshot()?.hp?.hp,
    isThere: () => game.entities().some((e) => e.get(PlacementIdComponent)?.id === 'plum'),
    /** Press the attack button and let go, then wait out the swing. */
    hit() {
      const touch = SessionState.get(game.scene(), TouchInputComponent)!
      touch.attackHeld = true
      game.frame(1)
      touch.attackHeld = false
      game.frame(20)
    },
  }
}

export default async () => {
  await describe('the first enemy in a run', async () => {
    if (!DOM_AVAILABLE) return

    await it('has a hero with hearts who beats it', async () => {
      const game = await play(1)
      expect([game.hearts(), game.isThere()]).toStrictEqual([3, true])
      game.hit()
      expect(game.isThere()).toBe(true)
      game.hit()
      expect(game.isThere()).toBe(false)
    })

    await it('does not come back at once, and leaves time to find the button', async () => {
      const game = await play(1)
      // Three seconds of doing nothing beside it.
      game.frame(188)
      expect((game.hearts() ?? 0) >= 1).toBe(true)
      game.hit()
      game.hit()
      expect(game.isThere()).toBe(false)
      game.frame(400)
      expect(game.isThere()).toBe(false)
    })
  })
}
