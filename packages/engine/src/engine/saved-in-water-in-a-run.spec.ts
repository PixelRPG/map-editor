/**
 * A save of somebody who swims, opened again. Deep water is a wall to everybody else, and
 * whoever puts a hero there asks before the first frame whether they can stand there.
 */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor, Scene } from 'excalibur'
import {
  CompanionComponent,
  GroundEffectComponent,
  MenuStateComponent,
  PlacementIdComponent,
} from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import { heroOf } from '../services/heroes.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { play, plate, SECOND, THIRD } from './seated-rig.ts'
import { GUEST, playTwo, settled } from './two-devices-rig.ts'
import { ME, type Tile, tileOf } from './two-heroes-rig.ts'

const POND = { waterFrom: 4, isDeep: true, start: [2, 5] } as const

type Game = Awaited<ReturnType<typeof play>>

/** The page that is open over the run. */
const pageOn = (scene: Scene): string | null => {
  const menu = SessionState.get(scene, MenuStateComponent)
  return menu && topMenuPage(menu).id
}

/** Open the save, and what is there in the very first frame. */
async function reopened(game: Game, file: SaveFile, playerIds: readonly string[] = [ME]) {
  const places: string[] = []
  const off = game.engine.events.on(EngineEvent.SAVE_LOADED, ({ place }) => void places.push(place))
  await game.load(file)
  off.close()
  return {
    place: places.join(),
    page: pageOn(game.scene()),
    heroes: playerIds.map((playerId) => stateOf(game.heroOf(playerId))),
  }
}

/** Where a hero is, how deep, and how much of them is drawn. */
const stateOf = (hero: Actor) => [
  ...tileOf(hero),
  hero.get(GroundEffectComponent)?.sunkPx ?? null,
  hero.graphics.current?.height,
]

export default async () => {
  await describe('a save of somebody who swims', async () => {
    if (!DOM_AVAILABLE) return

    await it('goes on in the same water, without a word that anything has changed', async () => {
      const game = await play([], POND)
      const whole = game.heroOf(ME).graphics.current?.height
      game.put(ME, [7, 5])
      const swims = stateOf(game.heroOf(ME))
      expect(swims.slice(0, 3)).toStrictEqual([7, 5, 8])
      expect(swims[3] === whole).toBe(false)
      const file = await game.save()
      // From the water itself, from the land, and from another map.
      expect(await reopened(game, file)).toStrictEqual({ place: 'saved', page: null, heroes: [swims] })
      game.put(ME, [1, 1])
      expect(await reopened(game, file)).toStrictEqual({ place: 'saved', page: null, heroes: [swims] })
      await game.engine.loadMap('cave', { keepRuntimeMode: true, spawnOverride: { tileX: 1, tileY: 1 } })
      game.frame()
      expect(await reopened(game, file)).toStrictEqual({ place: 'saved', page: null, heroes: [swims] })
    })

    await it('still says so when there is a wall now', async () => {
      const game = await play([], POND)
      game.put(ME, [7, 5])
      const file = await game.save()
      const player = file.record.players[ME]
      if (player) player.tileX = 40
      const { place, page } = await reopened(game, file)
      expect([place, page]).toStrictEqual(['spawn-point', 'arrived'])
    })

    await it('has the others in the water too, each on their own tile', async () => {
      const game = await play([SECOND, THIRD], { ...POND, screen: { width: 384, height: 384 } })
      const at: [string, Tile][] = [
        [ME, [7, 5]],
        [SECOND, [8, 6]],
        [THIRD, [2, 6]],
      ]
      for (const [playerId, tile] of at) game.put(playerId, tile)
      const all = at.map(([playerId]) => stateOf(game.heroOf(playerId)))
      const file = await game.save()
      expect(await reopened(game, file, [ME, SECOND, THIRD])).toStrictEqual({ place: 'saved', page: null, heroes: all })
    })

    await it('has a friend who comes along swim with the hero from the first frame on', async () => {
      const ann = {
        id: 'ann',
        at: [2, 3] as Tile,
        components: [{ type: 'visual', spriteSetId: 'none', spriteId: 0 }, { type: 'movement' }, { type: 'collision' }],
      }
      const game = await play([], { ...POND, things: [ann] })
      const friend = () => game.entities().find((one) => one.isActive && one.has(CompanionComponent)) as Actor
      const [{ id: entityId }] = game.entities().filter((one) => one.get(PlacementIdComponent)?.id === 'ann')
      game.engine.mapEvents?.emit(EngineEvent.FRIEND_JOIN_REQUESTED, { entityId, playerId: ME })
      game.put(ME, [7, 5])
      const { place, page } = await reopened(game, await game.save())
      expect([place, page]).toStrictEqual(['saved', null])
      // Beside the hero is water as well, so they come up from the same tile.
      expect(stateOf(friend()).slice(0, 3)).toStrictEqual([7, 5, 8])
    })

    await it('has whoever plays along at another device there, on both screens', async () => {
      const two = await playTwo(POND)
      const { leader, guest } = two
      const { engine } = leader.game
      engine.setSaveStore(memorySaves())
      const places: string[] = []
      engine.events.on(EngineEvent.SAVE_LOADED, ({ place }) => void places.push(place))
      const walkIn = { moveX: 1 }
      leader.wish = guest.wish = walkIn
      await two.pass(1500)
      leader.wish = guest.wish = {}
      await two.pass(600)
      const before = two.tiles(leader)
      expect(before.map((tile) => (tile?.[0] ?? 0) > 5)).toStrictEqual([true, true])
      engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      const content = await engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      expect(await engine.loadSave(content.file)).toBe(null)
      await two.pass(1000)
      expect(places).toStrictEqual(['saved'])
      expect([two.tiles(leader), two.tiles(guest)]).toStrictEqual([before, before])
      const swims = [leader, guest].flatMap((device) =>
        [ME, GUEST].map((playerId) => heroOf(device.game.scene(), playerId)?.get(GroundEffectComponent)?.sunkPx),
      )
      expect(swims).toStrictEqual([8, 8, 8, 8])
      expect([leader, guest].map(({ game }) => pageOn(game.scene()))).toStrictEqual([null, null])
    })
  })

  await describe('a save of two at a gate that is open for as long as one stands on the plate', async () => {
    if (!DOM_AVAILABLE) return

    await it('has the one still in the gate, and the other still on the plate', async () => {
      const gate = {
        id: 'gate',
        at: [6, 4] as Tile,
        components: [{ type: 'collision' }],
        states: [{ id: 'open', when: { flag: 'plate-down' }, components: [{ type: 'collision', blocking: false }] }],
      }
      const game = await play([SECOND], { things: [gate, ...plate([3, 3])] })
      game.data.flags?.push({ id: 'plate-down', name: 'plate', kind: 'yes-no', initial: false, scope: 'game' } as never)
      for (const [onPlate, inGate] of [
        [ME, SECOND],
        [SECOND, ME],
      ]) {
        game.put(onPlate, [3, 3])
        game.step(onPlate, [3, 3])
        game.frame(2)
        game.put(inGate, [6, 4])
        const file = await game.save()
        const { place, page } = await reopened(game, file)
        expect([place, page, tileOf(game.heroOf(onPlate)), tileOf(game.heroOf(inGate))]).toStrictEqual([
          'saved',
          null,
          [3, 3],
          [6, 4],
        ])
      }
    })
  })
}
