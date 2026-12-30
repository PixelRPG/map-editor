/** Friends of two who play at one device: each hero has a line of their own. */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor } from 'excalibur'
import {
  CompanionComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  SaveSessionComponent,
} from '../components/index.ts'
import { friendsOf } from '../format/save-record.ts'
import type { SaveFile } from '../format/save-file.ts'
import { heroOf } from '../services/heroes.ts'
import { LINE_IS_FULL } from '../services/friend-line.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { startMoveRoute } from '../services/move-route.ts'
import { EngineEvent } from '../types/index.ts'
import type { Seat } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { JOIN, walk } from './friend-rig.ts'
import { ANA, ME, type Tile, tileOf, twoHeroes } from './two-heroes-rig.ts'

const MINE: Seat = { playerId: ME, source: { kind: 'keyboard', part: 'whole' } }
const HERS: Seat = { playerId: ANA, source: { kind: 'gamepad', place: 1 } }

const person = (id: string, at: Tile, actions: readonly unknown[] = [JOIN]) => ({
  id,
  at,
  components: [
    { type: 'movement', tilesPerSec: 6 },
    { type: 'collision' },
    { type: 'trigger', on: 'action-button' },
    { type: 'actions', actions },
  ],
})
const SLIME: Tile = [9, 6]
const slime = {
  id: 'slime',
  at: SLIME,
  components: [
    { type: 'visual', spriteSetId: 'none', spriteId: 0 },
    { type: 'collision' },
    { type: 'stats', maxHp: 1 },
    { type: 'hurtbox' },
    { type: 'hostile', behaviour: 'stationary', aggroTiles: 1, contactDamage: 1, respawn: false },
  ],
}

interface Party {
  readonly me?: Tile
  /** They help in a fight, and there is a slime to fight. */
  readonly helps?: boolean
  /** Ann and Ben can neither be talked to nor be in the way. */
  readonly bare?: boolean
}

/** I am at (2, 2) and Ana is at (8, 8), each with two people beside them who come along when asked. */
async function party({ me = [2, 2], helps = false, bare = false }: Party = {}) {
  const actions = [helps ? { ...JOIN, helps } : JOIN]
  const people = [
    person('ann', [3, 2], actions),
    person('ben', [9, 8], actions),
    person('cleo', [2, 3], actions),
    person('dan', [8, 9], actions),
  ]
  if (bare) for (const { components } of people.slice(0, 2)) components.splice(1)
  const game = await twoHeroes({ me, things: [...people, ...(helps ? [slime] : [])] })
  const { engine } = game
  engine.setSaveStore(memorySaves())
  const said: unknown[] = []
  engine.events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text }) => void said.push(text))
  const friends = () =>
    game
      .entities()
      .filter((body) => body.isActive && body.get(CompanionComponent)?.following)
      .sort((a, b) => (a.get(CompanionComponent)?.place ?? 0) - (b.get(CompanionComponent)?.place ?? 0)) as Actor[]
  const nameOf = (body: Actor) => body.get(PlacementIdComponent)?.id
  const hero = (playerId: string) => heroOf(game.scene(), playerId) as Actor
  return {
    ...game,
    said,
    hero,
    friend: (id: string) => friends().find((body) => nameOf(body) === id) as Actor,
    /** `playerId` asks somebody who stands where they live. */
    asks(playerId: string, id: string) {
      const [x, y] = tileOf(game.thing(id) as Actor)
      game.press(playerId, [x - 1, y])
      game.frame(3)
    },
    /** Whoever goes behind this hero, the first one first. */
    line: (playerId: string) =>
      friends()
        .filter((body) => body.get(CompanionComponent)?.playerId === playerId)
        .map(nameOf),
    /** Who comes along with them by the save record. */
    known: (playerId: string) => {
      const player = game.player(playerId)
      return player ? friendsOf(player).map(({ placementId }) => placementId) : []
    },
    where: (id: string) =>
      friends()
        .filter((body) => nameOf(body) === id)
        .map(tileOf)[0],
    walk(playerId: string, wish: { moveX?: number; moveY?: number }, frames = 40) {
      game.ask(playerId, wish)
      game.frame(frames)
      game.ask(playerId, { moveX: 0, moveY: 0 })
      game.frame(30)
    },
    async go(map: string, tileX = 5, tileY = 5) {
      await engine.loadMap(map, { keepRuntimeMode: true, spawnOverride: { tileX, tileY, facing: 'down' } })
      game.frame(3)
    },
    join: (playerId: string, id: string) => {
      const { id: entityId } = game.thing(id) as Actor
      engine.mapEvents?.emit(EngineEvent.FRIEND_JOIN_REQUESTED, { entityId, playerId })
    },
    async load(file: SaveFile) {
      expect(await engine.loadSave(structuredClone(file))).toBe(null)
      game.frame(3)
    },
    async save(): Promise<SaveFile> {
      engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      const content = await engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      return structuredClone(content.file)
    },
  }
}

const farApart = ([ax, ay]: readonly number[], [bx, by]: readonly number[]) => Math.abs(ax - bx) + Math.abs(ay - by)

export default async () => {
  await describe('the friends of two who play', async () => {
    if (!DOM_AVAILABLE) return

    await it('go behind whoever asked them, each in a line of their own', async () => {
      const game = await party()
      game.asks(ANA, 'ben')
      game.asks(ME, 'ann')
      game.asks(ANA, 'dan')
      expect([game.line(ME), game.line(ANA)]).toStrictEqual([['ann'], ['ben', 'dan']])
      expect([game.known(ME), game.known(ANA)]).toStrictEqual([['ann'], ['ben', 'dan']])
      const ann = game.where('ann')
      game.walk(ANA, { moveX: -1 })
      const [hx, hy] = tileOf(game.hero(ANA))
      expect(hx < 6).toBe(true)
      // One behind the other to her right, and nobody of mine has moved.
      expect([game.where('ben'), game.where('dan')]).toStrictEqual([
        [hx + 1, hy],
        [hx + 2, hy],
      ])
      expect(game.where('ann')).toStrictEqual(ann)
      game.walk(ME, { moveY: 1 })
      expect(farApart(game.where('ann'), tileOf(game.hero(ME)))).toBe(1)
    })

    await it('are three at most for all who play, and whoever is one too many says so to anybody', async () => {
      const game = await party()
      for (const id of ['ann', 'cleo']) game.asks(ME, id)
      game.asks(ANA, 'ben')
      game.asks(ANA, 'dan')
      expect([game.line(ME), game.line(ANA)]).toStrictEqual([['ann', 'cleo'], ['ben']])
      expect(game.said).toStrictEqual([LINE_IS_FULL])
      expect(game.known(ANA)).toStrictEqual(['ben'])
      // The list asks first, but it is not the only one who may ask.
      game.join(ANA, 'dan')
      expect([game.line(ANA), game.known(ANA)]).toStrictEqual([['ben'], ['ben']])
    })

    await it('stay with the one they came along with, whoever asks them again', async () => {
      const game = await party()
      game.asks(ANA, 'ben')
      game.asks(ME, 'ben')
      expect([game.line(ME), game.line(ANA)]).toStrictEqual([[], ['ben']])
      const { id: entityId } = game.friend('ben')
      game.engine.mapEvents?.emit(EngineEvent.FRIEND_JOIN_REQUESTED, { entityId, playerId: ME, helps: true })
      expect(game.player(ANA)?.friend?.helps).toBe(true)
      expect([game.known(ME), game.known(ANA)]).toStrictEqual([[], ['ben']])
    })

    await it('go home for whoever says so: one of them, or all', async () => {
      const game = await party()
      game.asks(ME, 'ann')
      for (const id of ['ben', 'dan']) game.asks(ANA, id)
      game.engine.mapEvents?.emit(EngineEvent.FRIEND_LEAVE_REQUESTED, { playerId: ME, person: 'ben' })
      expect([game.line(ME), game.line(ANA)]).toStrictEqual([['ann'], ['dan']])
      expect([game.known(ME), game.known(ANA)]).toStrictEqual([['ann'], ['dan']])
      game.engine.mapEvents?.emit(EngineEvent.FRIEND_LEAVE_REQUESTED, { playerId: ANA })
      expect([game.line(ME), game.line(ANA)]).toStrictEqual([[], []])
      expect([game.known(ME), game.known(ANA)]).toStrictEqual([[], []])
      // And may come along with somebody else then.
      game.asks(ME, 'dan')
      expect([game.line(ME), game.known(ME), game.known(ANA)]).toStrictEqual([['dan'], ['dan'], []])
    })

    await it('come through a door each with their hero, and nobody stands on somebody', async () => {
      const game = await party()
      game.asks(ME, 'ann')
      for (const id of ['ben', 'dan']) game.asks(ANA, id)
      await game.go('cave')
      expect([game.line(ME), game.line(ANA)]).toStrictEqual([['ann'], ['ben', 'dan']])
      const all = [game.hero(ME), game.hero(ANA)].map(tileOf).concat(['ann', 'ben', 'dan'].map(game.where))
      expect(new Set(all.map(String)).size).toBe(5)
      expect(farApart(game.where('ann'), tileOf(game.hero(ME)))).toBe(1)
      expect(farApart(game.where('ben'), tileOf(game.hero(ANA)))).toBe(1)
      await game.go('room')
      // Their places at home are empty while they are here with somebody.
      const bodies = game.entities().filter((body) => body.isActive && body.get(PlacementIdComponent)?.id === 'ben')
      expect(bodies.length).toBe(1)
    })

    await it('go on with the first hero when their player stops, and stay there', async () => {
      const game = await party()
      game.asks(ME, 'ann')
      for (const id of ['ben', 'dan']) game.asks(ANA, id)
      game.engine.setSeats([MINE])
      game.frame(2)
      expect([game.line(ME), game.known(ME), game.known(ANA)]).toStrictEqual([
        ['ann', 'ben', 'dan'],
        ['ann', 'ben', 'dan'],
        [],
      ])
      expect(farApart(game.where('ben'), tileOf(game.hero(ME)))).toBe(1)
      expect(['ann', 'ben', 'dan'].map((id) => game.friend(id).get(CompanionComponent)?.place)).toStrictEqual([0, 1, 2])
      game.walk(ME, { moveX: 1 })
      const [x, y] = tileOf(game.hero(ME))
      expect(['ann', 'ben', 'dan'].map(game.where)).toStrictEqual([
        [x - 1, y],
        [x - 2, y],
        [x - 3, y],
      ])
      game.engine.setSeats([MINE, HERS])
      game.frame(2)
      expect([game.line(ME).length, game.line(ANA)]).toStrictEqual([3, []])
    })

    await it('are led to the end by a scene, though their player stops in the middle of it', async () => {
      const game = await party()
      game.asks(ANA, 'ben')
      const from = game.where('ben')
      startMoveRoute(game.scene(), game.friend('ben'), [walk('up', 3)])
      game.frame(3)
      game.engine.setSeats([MINE])
      game.frame(2)
      expect(farApart(game.where('ben'), from) <= 1).toBe(true)
      game.frame(90)
      expect(game.line(ME)).toStrictEqual(['ben'])
      expect(game.where('ben')).toStrictEqual([from[0], from[1] - 3])
      game.walk(ME, { moveY: -1 })
      expect(farApart(game.where('ben'), tileOf(game.hero(ME)))).toBe(1)
    })

    await it('are with the same heroes in a loaded save, and with the first where one plays alone', async () => {
      const game = await party()
      game.asks(ME, 'ann')
      game.asks(ANA, 'ben')
      const file = await game.save()
      await game.load(file)
      expect([game.line(ME), game.line(ANA)]).toStrictEqual([['ann'], ['ben']])
      expect(farApart(game.where('ben'), tileOf(game.hero(ANA)))).toBe(1)
      game.engine.setSeats([MINE])
      await game.load(file)
      expect([game.line(ME), game.known(ME), game.known(ANA)]).toStrictEqual([['ann', 'ben'], ['ann', 'ben'], []])
    })

    await it('fight beside the hero they walk with, whose the last blow is then', async () => {
      const game = await party({ helps: true })
      const beaten: unknown[] = []
      game.engine.events.on(
        EngineEvent.ENTITY_DEFEATED,
        (event) => void beaten.push('playerId' in event && event.playerId),
      )
      game.asks(ME, 'ann')
      game.frame(200)
      // I am far away, and so is Ann.
      expect(beaten).toStrictEqual([])
      game.asks(ANA, 'ben')
      game.frame(200)
      expect(beaten).toStrictEqual([ANA])
      expect([game.line(ME), game.line(ANA)]).toStrictEqual([['ann'], ['ben']])
    })

    await it('hit from a tile where no hero is, theirs or another', async () => {
      const hitsFrom = async (me: Tile) => {
        const game = await party({ me, helps: true })
        const from: (readonly number[])[] = []
        game.engine.events.on(EngineEvent.ENTITY_DEFEATED, () => void from.push(game.where('ben')))
        game.asks(ANA, 'ben')
        game.frame(200)
        return from[0]
      }
      const [x, y] = await hitsFrom([2, 2])
      const other = await hitsFrom([x, y])
      expect([farApart(other, SLIME) <= 2, farApart(other, [x, y]) > 0]).toStrictEqual([true, true])
    })

    await it('stand on a tile each, though both heroes have the same one behind them', async () => {
      const game = await party({ bare: true })
      game.join(ME, 'ann')
      game.join(ANA, 'ben')
      const file = await game.save()
      const { players } = file.record
      Object.assign(players[ME], { tileX: 5, tileY: 5, facing: 'left' })
      Object.assign(players[ANA], { tileX: 7, tileY: 5, facing: 'right' })
      await game.load(file)
      expect(new Set([game.where('ann'), game.where('ben')].map(String)).size).toBe(2)
      expect([game.line(ME), game.line(ANA)]).toStrictEqual([['ann'], ['ben']])
    })

    await it('come out of a save though their home is a map nobody has been to', async () => {
      const game = await party()
      game.asks(ANA, 'ben')
      await game.go('cave')
      const file = await game.save()
      const { loader } = game.engine as unknown as { loader: { resource: { maps: Map<string, unknown> } } }
      loader.resource.maps.delete('room')
      await game.load(file)
      expect(game.line(ANA)).toStrictEqual(['ben'])
    })

    await it('keep the pace of their hero and of nobody else', async () => {
      const game = await party()
      game.asks(ANA, 'ben')
      Object.assign(game.hero(ME).get(PlayerActorComponent) ?? {}, { speedPxPerSec: 4 })
      game.ask(ANA, { moveX: -1 })
      game.frame(40)
      const [x] = tileOf(game.hero(ANA))
      expect(x < 6).toBe(true)
      expect(farApart(game.where('ben'), tileOf(game.hero(ANA))) <= 2).toBe(true)
    })

    await it('are a reason to save, whoever asked them', async () => {
      const game = await party()
      const isDue = () => SessionState.get(game.scene(), SaveSessionComponent)?.momentDue
      const before = isDue()
      game.asks(ANA, 'ben')
      expect([before, isDue()]).toStrictEqual([false, true])
    })
  })
}
