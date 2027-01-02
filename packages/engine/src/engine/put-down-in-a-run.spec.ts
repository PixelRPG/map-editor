/**
 * What is carried is put down by itself, and gives way to others, in a project that is really played.
 * Whatever comes between, it is in one pair of hands or on a tile one gets to.
 */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor } from 'excalibur'
import { SitsOutComponent } from '../components/index.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import type { TileCoord } from '../services/actor-tile.ts'
import { moveAside, standOn } from '../services/carrying.ts'
import { carryField, stone, wallsAround } from './carry-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { door, SECOND, seatsOf } from './seated-rig.ts'
import { ME, type Tile } from './two-heroes-rig.ts'

export default async () => {
  await describe('what is carried is put down by itself', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine')
      return
    }
    const carrying = async (others: string[] = [], ground: Parameters<typeof carryField>[1] = {}) => {
      const { things = [], ...rest } = ground
      const game = await carryField(others, { ...rest, things: [stone('stone', [6, 5]), ...things] })
      const who = others.at(-1) ?? ME
      game.stand(who, [5, 5], 'right')
      game.use(who)
      expect(game.carried(who)).toBe('stone')
      return game
    }

    await it('after a hit', async () => {
      const game = await carrying()
      game.hurt(ME, 1)
      game.frame()
      expect([game.carried(ME), game.tileOfThing('stone'), game.hp(ME)]).toStrictEqual([null, [6, 5], 4])
    })

    await it('when its hero has no hearts left, and when they stop playing', async () => {
      const game = await carrying([SECOND])
      game.heroOf(SECOND).addComponent(new SitsOutComponent(5_000))
      game.frame()
      expect([game.carried(SECOND), game.tileOfThing('stone')]).toStrictEqual([null, [6, 5]])

      const other = await carrying([SECOND])
      other.engine.setSeats(seatsOf())
      other.frame()
      expect([other.find(SECOND), other.tileOfThing('stone')]).toStrictEqual([undefined, [6, 5]])
      expect([other.isSolid([6, 5]), other.recorded('stone')]).toStrictEqual([true, null])
    })

    await it('beside its tile at home, when they are shut in and somebody has left another thing there', async () => {
      const things = [stone('stone', [6, 5]), stone('other', [2, 5])]
      const game = await carryField([], { things, walls: wallsAround([1, 1]) })
      const move = (from: Tile, to: Tile) => {
        game.stand(ME, from, 'right')
        game.use(ME)
        game.stand(ME, to, 'right')
        game.putDown(ME)
      }
      move([5, 5], [7, 7])
      move([1, 5], [5, 5])
      expect([game.tileOfThing('stone'), game.tileOfThing('other')]).toStrictEqual([
        [8, 7],
        [6, 5],
      ])
      game.stand(ME, [7, 7], 'right')
      game.use(ME)
      game.stand(ME, [1, 1], 'right')
      game.hurt(ME, 1)
      game.frame()
      expect([game.carried(ME), game.recorded('stone')]).toStrictEqual([null, [6, 6]])
      expect([game.tileOfThing('stone'), game.tileOfThing('other')]).toStrictEqual([
        [6, 6],
        [6, 5],
      ])
    })

    await it('beside its tile at home, when they are shut in and somebody stands there', async () => {
      const things = [stone('stone', [6, 5])]
      const game = await carryField([SECOND], { things, walls: wallsAround([1, 1]) })
      game.stand(ME, [5, 5], 'right')
      game.use(ME)
      game.stand(ME, [1, 1], 'right')
      game.stand(SECOND, [6, 5], 'down')
      game.hurt(ME, 1)
      game.frame()
      expect([game.carried(ME), game.recorded('stone')]).toStrictEqual([null, [6, 6]])
      expect(game.tileOfThing('stone')).toStrictEqual([6, 6])
    })

    await it('on the shore, before the first stroke', async () => {
      const game = await carrying([], { waterFrom: 8 })
      game.stand(ME, [7, 5], 'right')
      game.walk(ME, [1, 0], 12)
      expect(game.places()[0][0]).toBe(8)
      expect(game.carried(ME)).toBe(null)
      expect((game.tileOfThing('stone') ?? [99])[0] < 8).toBe(true)
    })

    await it('beside a door, never on it, and is there when they come back', async () => {
      const game = await carrying([], { things: [door('door', [3, 5])] })
      game.stand(ME, [4, 5], 'left')
      game.walk(ME, [-1, 0], 14)
      // Before the maps change, so that one sees it stay.
      expect(game.carried(ME)).toBe(null)
      await game.arrived()
      expect([game.scene().mapResource.mapData.id, game.carried(ME)]).toStrictEqual(['cave', null])
      await game.engine.loadMap('room', { keepRuntimeMode: true, spawnOverride: { tileX: 9, tileY: 9 } })
      game.frame(2)
      const at = game.tileOfThing('stone') ?? []
      expect(at).toStrictEqual(game.recorded('stone') ?? [])
      expect(at.join() !== '3,5' && at.join() !== '6,5').toBe(true)
      expect(game.isSolid(at as unknown as Tile)).toBe(true)
    })
  })

  await describe('where a thing was left', async () => {
    if (!DOM_AVAILABLE) return
    const left = async (more: Parameters<typeof carryField>[1] = {}) => {
      const { things = [], ...ground } = more
      const game = await carryField([], { ...ground, things: [stone('stone', [6, 5]), ...things] })
      game.stand(ME, [5, 5], 'right')
      game.use(ME)
      game.stand(ME, [3, 3], 'down')
      return game
    }

    await it('is in a save, also one of somebody who still carries it, and their hands are empty after it', async () => {
      const game = await left()
      const carried = await game.save()
      game.putDown(ME)
      const file = await game.save()
      for (const one of [carried, file]) {
        await game.load(one)
        expect([game.carried(ME), game.tileOfThing('stone'), game.places()[0]]).toStrictEqual([null, [3, 4], [3, 3]])
        expect([game.isSolid([3, 4]), game.isSolid([6, 5])]).toStrictEqual([true, false])
      }
      // Whoever stood on the tile the map has it on stands there again.
      game.stand(ME, [6, 5], 'up')
      await game.load(await game.save())
      expect(game.places()[0]).toStrictEqual([6, 5])
    })

    await it('counts until the author moves it, or puts something else there', async () => {
      const game = await left()
      game.putDown(ME)
      const file = await game.save()
      const placement = game.maps.room.objectPlacements?.find(({ id }) => id === 'stone')
      Object.assign(placement ?? {}, { tileX: 8 })
      await game.load(file)
      expect(game.tileOfThing('stone')).toStrictEqual([8, 5])
      Object.assign(placement ?? {}, { tileX: 6 })
      await game.load(file)
      expect(game.tileOfThing('stone')).toStrictEqual([3, 4])
      const spawn = game.maps.room.objectPlacements?.find(({ id }) => id === 'spawn')
      Object.assign(spawn ?? {}, { tileX: 3, tileY: 4 })
      await game.load(file)
      expect(game.tileOfThing('stone')).toStrictEqual([6, 5])
    })

    await it('is forgotten at home, after Stop on the map, and in a new game', async () => {
      const game = await left()
      game.putDown(ME)
      expect(game.recorded('stone')).toStrictEqual([3, 4])
      game.engine.setRuntimeMode(false)
      game.frame()
      expect(game.tileOfThing('stone')).toStrictEqual([6, 5])
      game.engine.setRuntimeMode(true)
      game.frame(2)
      expect(game.tileOfThing('stone')).toStrictEqual([3, 4])
      await game.engine.restart()
      game.frame(2)
      expect([game.tileOfThing('stone'), game.recorded('stone')]).toStrictEqual([[6, 5], null])
      game.stand(ME, [5, 5], 'right')
      game.use(ME)
      game.look(ME, 'up')
      expect(game.recorded('stone')).toStrictEqual([5, 4])
      game.look(ME, 'right')
      expect(game.recorded('stone')).toBe(null)
    })

    await it('is never where something else belongs, though it is not there now', async () => {
      const ghost = {
        id: 'ghost',
        at: [3, 4] as Tile,
        components: [{ type: 'collision' }, { type: 'presence', when: { type: 'flag-is', flag: 'met' } }],
      }
      const game = await left({ things: [ghost] })
      expect(game.thing('ghost')).toBe(null)
      game.putDown(ME)
      expect(game.tileOfThing('stone')).toStrictEqual([4, 3])
    })
  })

  await describe('the story goes first', async () => {
    if (!DOM_AVAILABLE) return
    const walk: ActionData = {
      id: 'walk',
      type: 'move-route',
      target: 'placement',
      targetPlacementId: 'granny',
      steps: [{ kind: 'walk', dir: 'right', tiles: 4 }],
    }
    const granny = {
      id: 'granny',
      at: [2, 2] as Tile,
      components: [{ type: 'collision' }, { type: 'movement', tilesPerSec: 6 }],
    }
    const scene = (on: string) => ({
      id: 'scene',
      at: [9, 9] as Tile,
      components: [
        { type: 'trigger', on },
        { type: 'actions', actions: [walk] },
      ],
    })

    await it('a thing gives way to whoever a scene leads, off all of their way', async () => {
      const game = await carryField([], {
        things: [granny, scene('walk-onto'), stone('stone', [4, 2]), stone('other', [6, 2])],
      })
      game.step(ME, [9, 9])
      const places = new Set<string>()
      for (let frame = 0; frame < 60; frame++) {
        game.frame()
        places.add(`${game.tileOfThing('stone')}`)
      }
      // Once, and not from tile to tile before their feet.
      expect(places.size).toBe(2)
      expect(game.tileOfThing('granny')).toStrictEqual([6, 2])
      for (const id of ['stone', 'other']) {
        const [x, y] = game.tileOfThing(id) ?? []
        expect([y === 2 && x > 1 && x < 7, game.isSolid([x, y])]).toStrictEqual([false, true])
        expect(game.recorded(id)).toStrictEqual([x, y])
      }
    })

    await it('beside its tile at home, when it is shut in and they come by there, too', async () => {
      const game = await carryField([], { things: [stone('stone', [6, 5])], walls: wallsAround([1, 1]) })
      const map = game.scene().mapResource
      const givesWay = (way: readonly TileCoord[]) => {
        standOn(map, game.thing('stone') as Actor, { tileX: 1, tileY: 1 }, 'ground')
        moveAside(game.scene(), map, { tileX: 1, tileY: 1 }, way)
        return game.tileOfThing('stone')
      }
      expect(givesWay([])).toStrictEqual([6, 5])
      expect(givesWay([{ tileX: 6, tileY: 5 }])).toStrictEqual([6, 6])
    })

    await it('and to somebody on a round who finds no way past it', async () => {
      const waypoints = [
        { tileX: 2, tileY: 2 },
        { tileX: 6, tileY: 2 },
      ]
      const walker = {
        id: 'walker',
        at: [2, 2] as Tile,
        components: [
          { type: 'collision' },
          { type: 'movement', tilesPerSec: 6 },
          { type: 'npc-route', behavior: 'route', waypoints },
        ],
      }
      const game = await carryField([], { things: [walker, stone('stone', [4, 2]), stone('beside', [4, 4])] })
      let isThere = false
      for (let frame = 0; frame < 120 && !isThere; frame++) {
        game.frame()
        isThere = `${game.tileOfThing('walker')}` === '6,2'
      }
      expect(isThere).toBe(true)
      const [x, y] = game.tileOfThing('stone') ?? []
      expect([y === 2 && x > 1 && x < 7, game.isSolid([x, y])]).toStrictEqual([false, true])
      expect([game.recorded('stone'), game.recorded('beside')]).toStrictEqual([[x, y], null])
    })

    await it('and to a hero who comes in where it stands', async () => {
      const game = await carryField([], { things: [stone('stone', [6, 5])] })
      game.put(ME, [6, 5])
      expect(game.tileOfThing('stone')).toStrictEqual([7, 5])
      expect(game.isSolid([6, 5])).toBe(false)
    })
  })
}
