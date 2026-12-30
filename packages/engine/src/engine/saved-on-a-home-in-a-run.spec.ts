/**
 * A save from the tile where somebody lives who was out for a walk. After a load they are at
 * home again, so the hero goes one step aside, and nobody says that anything has changed.
 */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor } from 'excalibur'
import { CompanionComponent, MenuStateComponent, PlacementIdComponent } from '../components/index.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { play, SECOND } from './seated-rig.ts'
import { playTwo, settled } from './two-devices-rig.ts'
import { ME, type Tile, tileOf } from './two-heroes-rig.ts'

const HOME: Tile = [3, 3]
const START: Tile = [9, 9]
/** The tiles around {@link HOME}, as far as a step goes. */
const [RIGHT, LEFT, UP, DOWN]: Tile[] = [
  [4, 3],
  [2, 3],
  [3, 2],
  [3, 4],
]

const somebody = (behavior: string, more: readonly unknown[] = []) => ({
  id: 'bob',
  at: HOME,
  components: [{ type: 'movement', tilesPerSec: 2 }, { type: 'npc-route', behavior }, { type: 'collision' }, ...more],
})
/** Open until somebody has locked it, which they have. */
const lockedGate = (at: Tile) => ({
  id: 'gate',
  at,
  components: [{ type: 'visual', spriteSetId: 'none', spriteId: 0 }],
  states: [{ id: 'shut', when: { flag: 'locked' }, components: [{ type: 'collision' }] }],
})

type Game = Awaited<ReturnType<typeof play>>

/** Everybody saves where they stand, and the save is opened. */
async function reopened(game: Game, playerIds: readonly string[] = [ME]) {
  const places: string[] = []
  const off = game.engine.events.on(EngineEvent.SAVE_LOADED, ({ place }) => void places.push(place))
  await game.load(await game.save())
  off.close()
  const menu = SessionState.get(game.scene(), MenuStateComponent)
  return {
    place: places.join(),
    page: menu && topMenuPage(menu).id,
    heroes: playerIds.map((playerId) => tileOf(game.heroOf(playerId))),
  }
}

export default async () => {
  await describe('a save from where somebody lives who walks about', async () => {
    if (!DOM_AVAILABLE) return

    await it('goes on one step aside, without a word', async () => {
      const enemy = [{ type: 'hostile', behaviour: 'chase' }, { type: 'hurtbox' }, { type: 'stats', maxHp: 3 }]
      const walkers = [...['wander', 'route', 'follow'].map((behavior) => somebody(behavior)), somebody('still', enemy)]
      for (const bob of walkers) {
        const game = await play([], { start: START, things: [bob] })
        game.put(ME, HOME)
        expect(await reopened(game)).toStrictEqual({ place: 'saved', page: null, heroes: [RIGHT] })
      }
    })

    await it('takes no step into a wall or through a gate that is locked, and no friend does', async () => {
      const ann = { id: 'ann', at: [8, 8] as Tile, components: [{ type: 'movement' }, { type: 'collision' }] }
      const game = await play([], {
        start: START,
        things: [somebody('wander'), lockedGate(LEFT), ann],
        walls: [RIGHT, UP, [1, 4], [2, 4], [4, 4]],
      })
      game.data.flags?.push({ id: 'locked', name: 'locked', kind: 'yes-no', initial: true, scope: 'game' } as never)
      const [{ id: entityId }] = game.entities().filter((one) => one.get(PlacementIdComponent)?.id === 'ann')
      game.engine.mapEvents?.emit(EngineEvent.FRIEND_JOIN_REQUESTED, { entityId, playerId: ME })
      game.put(ME, HOME)
      expect(await reopened(game)).toStrictEqual({ place: 'saved', page: null, heroes: [DOWN] })
      const [friend] = game.entities().filter((one) => one.isActive && one.has(CompanionComponent))
      expect(['3,4', '3,5']).toContain(tileOf(friend as Actor).join())
    })

    await it('begins at the start of the map, and says so, when there is no room near', async () => {
      const game = await play([], { start: START, things: [somebody('wander')], walls: [RIGHT, LEFT, UP, DOWN] })
      game.put(ME, HOME)
      expect(await reopened(game)).toStrictEqual({ place: 'spawn-point', page: 'arrived', heroes: [START] })
    })

    await it('does so as well for a wall, and for somebody who stands still: nobody knows on which side the hero was', async () => {
      const guarded = await play([], { start: START, things: [somebody('still')] })
      guarded.put(ME, HOME)
      expect(await reopened(guarded)).toStrictEqual({ place: 'spawn-point', page: 'arrived', heroes: [START] })
      const walled = await play([], { start: START, things: [somebody('wander')], walls: [HOME] })
      walled.put(ME, HOME)
      expect(await reopened(walled)).toStrictEqual({ place: 'spawn-point', page: 'arrived', heroes: [START] })
    })

    await it('leaves the others where they were, also on the tile the first would have taken', async () => {
      const game = await play([SECOND], { start: START, things: [somebody('wander')] })
      game.put(ME, HOME)
      game.put(SECOND, RIGHT)
      expect(await reopened(game, [ME, SECOND])).toStrictEqual({ place: 'saved', page: null, heroes: [LEFT, RIGHT] })
      game.put(ME, [6, 6])
      game.put(SECOND, HOME)
      const { place, page, heroes } = await reopened(game, [ME, SECOND])
      expect([place, page, heroes[0]]).toStrictEqual(['saved', null, [6, 6]])
      expect(['3,3', '6,6'].includes(heroes[1].join())).toBe(false)
    })

    await it('is the same on the screen of whoever plays along', async () => {
      const two = await playTwo({ start: START, things: [somebody('wander')] })
      const { leader, guest } = two
      const { engine } = leader.game
      engine.setSaveStore(memorySaves())
      const places: string[] = []
      engine.events.on(EngineEvent.SAVE_LOADED, ({ place }) => void places.push(place))
      engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      const content = await engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      const me = content.file.record.players[ME]
      if (me) Object.assign(me, { tileX: HOME[0], tileY: HOME[1] })
      expect(await engine.loadSave(content.file)).toBe(null)
      await two.pass(1000)
      expect(places).toStrictEqual(['saved'])
      const [mine, theirs] = two.tiles(leader)
      expect(mine).toStrictEqual(RIGHT)
      expect(two.tiles(guest)).toStrictEqual([mine, theirs])
      expect(JSON.stringify(mine) === JSON.stringify(theirs)).toBe(false)
    })
  })
}
