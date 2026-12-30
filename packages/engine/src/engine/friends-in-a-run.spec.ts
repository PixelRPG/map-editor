/**
 * Several friends in one line, in a played project: around corners, when the
 * hero turns back, through doors, out of a save, home one by one, and the one
 * who is too many.
 */

import { describe, expect, it } from '@gjsify/unit'
import { heldViewOf } from '../components/index.ts'
import { startMoveRoute } from '../services/move-route.ts'
import { LINE_IS_FULL, MAX_FRIENDS } from '../services/friend-line.ts'
import type { FriendRecord } from '../format/save-record.ts'
import { EngineEvent } from '../types/index.ts'
import { isActionData } from '../types/data/ActionData.ts'
import type { Facing } from '../types/data/index.ts'
import { ANN, at, type Cast, JOIN, LEAVE, type play, say, together, walk } from './friend-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'

const BEN: FriendRecord = { mapId: 'room', placementId: 'p-ben', entityId: 'ben' }
const CLEO: FriendRecord = { mapId: 'room', placementId: 'p-cleo', entityId: 'cleo' }

type Game = Awaited<ReturnType<typeof play>>

/** Ann, Ben and Cleo came along, in that order; Dan is still where he lives. */
async function threeFriends(cast: Cast = {}): Promise<Game> {
  const game = await together({ crowd: true, ...cast })
  game.talk('p-ben')
  game.talk('p-cleo')
  return game
}

const goodbye = (game: Game, who: { entityId?: number; person?: string } = {}) =>
  game.engine.mapEvents?.emit(EngineEvent.FRIEND_LEAVE_REQUESTED, { playerId: 'local', ...who })
const everybody = (game: Game) => [
  game.friend(),
  ...(game.engine.getRuntimeSnapshot()?.players.local?.moreFriends ?? []),
]

export default async () => {
  await describe('several friends', async () => {
    if (!DOM_AVAILABLE) return

    await it('walk one behind the other, each onto the tile the one in front has left', async () => {
      const game = await threeFriends()
      expect(everybody(game)).toStrictEqual([ANN, BEN, CLEO])
      await game.go('cave', 0, 0)
      // In the corner is room for one, who is not in the way either.
      expect(game.line()).toStrictEqual(['ann 0,1', 'ben 0,0', 'cleo 0,0'])
      // Out from behind the hero one by one.
      const lines = [
        ['ann 0,0', 'ben 0,0', 'cleo 0,0'],
        ['ann 1,0', 'ben 0,0', 'cleo 0,0'],
        ['ann 2,0', 'ben 1,0', 'cleo 0,0'],
        ['ann 2,1', 'ben 2,0', 'cleo 1,0'],
        ['ann 2,2', 'ben 2,1', 'cleo 2,0'],
      ]
      for (const [i, dir] of (['right', 'right', 'down', 'down', 'right'] as const).entries()) {
        game.steer(dir)
        game.rest()
        expect(game.line()).toStrictEqual(lines[i])
      }
      expect(game.heroAt()).toStrictEqual([3, 2])
    })

    await it('stand around the hero behind a door, never in a wall, on a door or on somebody', async () => {
      const game = await threeFriends({ thingsInCave: true })
      await game.go('cave', 3, 3)
      expect(game.line()).toStrictEqual(['ann 3,4', 'ben 3,3', 'cleo 3,3'])
      // From there they walk in line as ever.
      for (let i = 0; i < 3; i++) game.steer('right', 1)
      game.rest()
      expect([game.heroAt(), game.line()]).toStrictEqual([
        [5, 3],
        ['ann 4,3', 'ben 3,3', 'cleo 3,3'],
      ])
    })

    await it('leave the tiles of the other heroes to them', async () => {
      const game = await threeFriends()
      game.engine.setSeats([
        { playerId: 'local', source: { kind: 'keyboard', part: 'whole' } },
        ...[2, 3, 4].map((n) => ({ playerId: `player-${n}`, source: { kind: 'gamepad', place: n } as const })),
      ])
      await game.go('cave', 3, 3)
      const heroes = game.engine.getRuntimeSnapshot()?.players ?? {}
      const others = [2, 3, 4].map((n) => `${heroes[`player-${n}`]?.tileX},${heroes[`player-${n}`]?.tileY}`)
      expect(new Set(others).size).toBe(3)
      expect(game.line().filter((friend) => others.includes(friend.split(' ')[1]))).toStrictEqual([])
    })

    await it('are never further behind than one more tile while the hero does not stop', async () => {
      const game = await threeFriends()
      await game.go('cave', 0, 0)
      for (const dir of ['right', 'down', 'left', 'up'] as const) {
        game.steer(dir, 4, () => {
          const [hx, hy] = game.heroAt() as number[]
          game.follows().forEach((id, i) => {
            const [x, y] = game.where(id ?? '')[0] as number[]
            expect(Math.abs(x - hx) + Math.abs(y - hy) <= i + 2).toBe(true)
          })
        })
      }
    })

    await it('make room for a hero who turns back and walks through all of them', async () => {
      const game = await threeFriends()
      await game.go('cave', 0, 2)
      game.steer('right', 4)
      game.rest()
      expect(game.line()).toStrictEqual(['ann 3,2', 'ben 2,2', 'cleo 1,2'])
      const lines = [
        ['ann 4,2', 'ben 2,2', 'cleo 1,2'],
        ['ben 3,2', 'ann 4,2', 'cleo 1,2'],
        ['cleo 2,2', 'ben 3,2', 'ann 4,2'],
        ['cleo 1,2', 'ben 2,2', 'ann 3,2'],
      ]
      for (const line of lines) {
        game.steer('left')
        game.rest()
        expect(game.line()).toStrictEqual(line)
      }
    })

    await it('stand each on a tile of their own, wherever the hero has walked', async () => {
      const game = await threeFriends()
      await game.go('cave', 0, 0)
      game.steer('right', 5)
      game.steer('down', 1)
      game.rest()
      // Always the same walk, so that a red one can be looked at.
      let seed = 7
      const next = (n: number) => {
        seed = (seed * 1103515245 + 12345) % 2147483648
        return Math.floor((seed / 2147483648) * n)
      }
      for (let i = 0; i < 80; i++) {
        const [x, y] = game.heroAt() as number[]
        const open = (
          [
            ['left', x > 0],
            ['right', x < 5],
            ['up', y > 0],
            ['down', y < 5],
          ] as [Facing, boolean][]
        ).flatMap(([dir, isOpen]) => (isOpen ? dir : []))
        game.steer(open[next(open.length)])
        if (next(3) > 0) continue
        game.rest()
        const tiles = [game.heroAt(), ...game.follows().map((id) => game.where(id ?? '')[0])].map(String)
        expect([i, new Set(tiles).size, game.follows().length]).toStrictEqual([i, 4, 3])
      }
    })

    await it('come back into the line from where a scene led them, whatever their place', async () => {
      const game = await threeFriends()
      await game.go('cave', 0, 2)
      game.steer('right', 4)
      game.rest()
      startMoveRoute(game.scene(), game.thing('p-ben')[0], [walk('down', 3)])
      game.frame(200)
      expect(game.line()).toStrictEqual(['ann 3,2', 'ben 2,5', 'cleo 1,2'])
      game.steer('up')
      game.frame(200)
      expect([game.heroAt(), game.line()]).toStrictEqual([
        [4, 1],
        ['ann 4,2', 'ben 3,2', 'cleo 2,2'],
      ])
    })

    await it('are all at home again after a new game, and all there out of a save', async () => {
      const game = await threeFriends()
      await game.go('cave')
      const file = await game.save()
      expect(await game.engine.newGame()).toBe(true)
      game.frame(3)
      expect([game.follows(), game.where('p-ben')]).toStrictEqual([[], [[4, 4]]])
      await game.load(file)
      expect(game.line()).toStrictEqual(['ann 2,3', 'ben 3,2', 'cleo 3,4'])
      // Each is in one place only.
      await game.go('room')
      expect(['p-ann', 'p-ben', 'p-cleo'].map((id) => game.where(id).length)).toStrictEqual([1, 1, 1])
    })

    await it('come back out of a save from every map they live on', async () => {
      const game = await together({ crowd: true })
      game.maps.cave.objectPlacements?.push(at('p-dan-2', 0, 5, 'dan'))
      await game.go('cave')
      game.talk('p-dan-2')
      await game.go('room')
      const file = await game.save()
      await game.engine.newGame()
      // As in a game that was just opened: nobody has been to the cave yet.
      game.loadedMaps.delete('cave')
      await game.load(file)
      expect(game.follows()).toStrictEqual(['p-ann', 'p-dan-2'])
    })

    await it('stay in the save while the author has taken one away', async () => {
      const game = await threeFriends()
      const file = await game.save()
      const kept = game.maps.room.objectPlacements
      game.maps.room.objectPlacements = kept?.filter(({ id }) => id !== 'p-ann')
      await game.load(file)
      expect([game.follows(), everybody(game)]).toStrictEqual([
        ['p-ben', 'p-cleo'],
        [ANN, BEN, CLEO],
      ])
      // Ben and Cleo and one more: that is the place that was kept for her.
      game.talk('p-dan')
      expect([game.follows(), everybody(game).map((who) => who?.entityId)]).toStrictEqual([
        ['p-ben', 'p-cleo', 'p-dan'],
        ['ben', 'cleo', 'dan'],
      ])
    })

    await it('are each somebody a condition can ask for', async () => {
      const game = await threeFriends()
      const record = game.engine.getRuntimeSnapshot()
      expect(heldViewOf(record && { players: record.players }).friends).toStrictEqual(['ann', 'ben', 'cleo'])
    })

    await it('are all named on the team page', async () => {
      const game = await threeFriends()
      game.openTeam()
      expect(
        game
          .page()
          .rows.slice(1)
          .map(({ label }) => label),
      ).toStrictEqual(['h1', 'ann', 'ben', 'cleo'])
    })
  })

  await describe('one friend too many', async () => {
    if (!DOM_AVAILABLE) return

    await it('stays, nobody is sent home, and the game says why', async () => {
      const game = await threeFriends()
      expect(game.follows().length).toBe(MAX_FRIENDS)
      game.said.length = 0
      game.talk('p-dan')
      expect(game.said).toStrictEqual([(LINE_IS_FULL as { en: string }).en])
      expect([game.follows(), game.where('p-dan')]).toStrictEqual([['p-ann', 'p-ben', 'p-cleo'], [[2, 4]]])
      game.read()
      goodbye(game, { person: 'ben' })
      game.said.length = 0
      game.talk('p-dan')
      expect([game.said, game.follows()]).toStrictEqual([[], ['p-ann', 'p-cleo', 'p-dan']])
    })

    await it('is nobody who comes along already', async () => {
      const game = await threeFriends()
      game.said.length = 0
      game.talk('p-ann')
      expect(game.said).toStrictEqual([])
    })
  })

  await describe('a goodbye among several', async () => {
    await it('is understood in every shape it has, and in no other', async () => {
      const goodbye = (who: object) => isActionData({ ...LEAVE, ...who })
      const good = [{}, { target: 'this' }, { target: 'person' }, { target: 'person', entityId: '' }]
      const bad = [{ target: 'nobody' }, { target: 'person', entityId: 3 }]
      expect([good.every(goodbye), bad.some(goodbye)]).toStrictEqual([true, false])
    })

    if (!DOM_AVAILABLE) return

    const LEAVES = [
      [LEAVE, []],
      [{ ...LEAVE, target: 'this' }, ['p-ben', 'p-cleo']],
      [{ ...LEAVE, target: 'person', entityId: 'cleo' }, ['p-ann', 'p-ben']],
      [{ ...LEAVE, target: 'person', entityId: '' }, ['p-ann', 'p-ben', 'p-cleo']],
      [{ ...LEAVE, target: 'person', entityId: 'dan' }, ['p-ann', 'p-ben', 'p-cleo']],
    ] as const
    for (const [leave, left] of LEAVES) {
      await it(`with ${JSON.stringify({ ...leave, id: undefined })} leaves ${left.length}`, async () => {
        const game = await threeFriends({ actions: [JOIN, say('bye?'), leave] })
        game.read()
        // Ann came first and said goodbye before the others were asked.
        game.engine.mapEvents?.emit(EngineEvent.FRIEND_LEAVE_REQUESTED, { playerId: 'local' })
        for (const id of ['p-ann', 'p-ben', 'p-cleo']) {
          game.engine.mapEvents?.emit(EngineEvent.FRIEND_JOIN_REQUESTED, {
            entityId: game.thing(id)[0].id,
            playerId: 'local',
          })
        }
        game.talk('p-ann')
        game.read()
        expect([game.follows(), everybody(game).flatMap((who) => who?.placementId ?? [])]).toStrictEqual([left, left])
      })
    }

    await it('closes the line with the next step, and not before', async () => {
      const game = await threeFriends()
      await game.go('cave', 0, 2)
      game.steer('right', 4)
      game.rest()
      goodbye(game, { person: 'ann' })
      game.rest()
      expect([game.where('p-ann'), game.line()]).toStrictEqual([[[3, 2]], ['ben 2,2', 'cleo 1,2']])
      game.steer('right')
      game.rest()
      expect([game.where('p-ann'), game.line()]).toStrictEqual([[[3, 2]], ['ben 4,2', 'cleo 3,2']])
    })
  })
}
