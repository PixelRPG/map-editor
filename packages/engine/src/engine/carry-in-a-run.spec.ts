/**
 * A hero lifts a thing, carries it over the head and puts it down, in a project that is really
 * played. Whatever comes between, it is in one pair of hands or on a tile one gets to.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Buttons } from 'excalibur'
import {
  CarriableComponent,
  FigureLayersComponent,
  GameSaveStateComponent,
  PlacementIdComponent,
  SitsOutComponent,
  TileTransformComponent,
  TriggerFiredComponent,
} from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import type { TileCoord } from '../services/actor-tile.ts'
import { carriedBy, moveAside, standOn } from '../services/carrying.ts'
import { apart, WHERE } from './apart-rig.ts'
import { carryField, pot, stone } from './carry-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { door, later, SECOND, seatsOf, THIRD } from './seated-rig.ts'
import { say } from './talk-rig.ts'
import { ME, type Tile } from './two-heroes-rig.ts'

const sign = (at: Tile, id = 'sign') => ({
  id,
  at,
  components: [
    { type: 'collision' },
    { type: 'trigger', on: 'action-button' },
    { type: 'actions', actions: [say('hello')] },
  ],
})
/** All tiles around these, so that nobody gets out. */
const wallsAround = (...open: readonly Tile[]): Tile[] => {
  const isOpen = (x: number, y: number) => open.some(([ox, oy]) => ox === x && oy === y)
  const found = open.flatMap(([x, y]) => [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy): Tile => [x + dx, y + dy])))
  return found.filter(([x, y]) => !isOpen(x, y))
}

export default async () => {
  await describe('lifting a thing', async () => {
    if (!DOM_AVAILABLE) return

    await it('takes it off its tile and over the head, and puts it on the tile in front', async () => {
      const game = await carryField([], { things: [stone('stone', [6, 5])] })
      game.stand(ME, [5, 5], 'right')
      expect(game.isSolid([6, 5])).toBe(true)
      expect(game.word()).toBe('Lift')
      game.use(ME)
      expect([game.carried(ME), game.tileOfThing('stone'), game.isSolid([6, 5])]).toStrictEqual(['stone', null, false])
      expect(game.word()).toBe('Throw')

      game.stand(ME, [3, 3], 'down')
      game.putDown(ME)
      expect([game.carried(ME), game.tileOfThing('stone')]).toStrictEqual([null, [3, 4]])
      expect([game.isSolid([3, 4]), game.isSolid([6, 5])]).toStrictEqual([true, false])
      expect(game.word()).toBe('Lift')
      expect([game.thing('stone')?.pos.x, game.thing('stone')?.pos.y]).toStrictEqual([56, 72])
    })

    await it('is only for what one looks at, and then it is that and not a sign beside', async () => {
      const game = await carryField([], { things: [stone('stone', [6, 5]), sign([5, 4])] })
      game.stand(ME, [5, 5], 'down')
      expect(game.word()).toBe('Look')
      game.look(ME, 'right')
      expect(game.word()).toBe('Lift')
      game.use(ME)
      expect(game.carried(ME)).toBe('stone')
    })

    await it('leaves a thing whose button does something else what it was', async () => {
      const told = stone('stone', [6, 5], { type: 'actions', actions: [say('heavy')] })
      const game = await carryField([], { things: [told] })
      game.stand(ME, [5, 5], 'right')
      expect(game.word()).toBe('Look')
      game.use(ME)
      expect(game.carried(ME)).toBe(null)
    })

    await it('goes again and again, also where the author wanted it once', async () => {
      const once = stone('stone', [6, 5])
      const trigger = { type: 'trigger', on: 'action-button', once: true }
      const game = await carryField([], { things: [{ ...once, components: [trigger, { type: 'carriable' }] }] })
      game.stand(ME, [5, 5], 'right')
      for (let times = 0; times < 2; times++) {
        game.use(ME)
        expect(game.carried(ME)).toBe('stone')
        game.putDown(ME)
        expect(game.tileOfThing('stone')).toStrictEqual([6, 5])
      }
      expect(game.thing('stone')?.has(TriggerFiredComponent)).toBe(false)
    })

    await it('is for one of two who press at once, and each has a thing of their own', async () => {
      const game = await carryField([SECOND], { things: [stone('one', [6, 5]), stone('two', [3, 3])] })
      game.stand(ME, [5, 5], 'right')
      game.stand(SECOND, [7, 5], 'left')
      game.use(ME)
      game.use(SECOND)
      expect([game.carried(ME), game.carried(SECOND)]).toStrictEqual(['one', null])
      game.stand(SECOND, [4, 3], 'left')
      game.use(SECOND)
      expect([game.carried(ME), game.carried(SECOND)]).toStrictEqual(['one', 'two'])
    })

    await it('does nothing while the game system is off, and the thing stands where the map has it', async () => {
      const game = await carryField([], { things: [stone('stone', [6, 5])] })
      game.stand(ME, [5, 5], 'right')
      game.use(ME)
      game.look(ME, 'up')
      const file = await game.save()
      if (game.data.gameSystems) game.data.gameSystems.carrying = { enabled: false }
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      game.frame(2)
      await game.load(file)
      expect(game.thing('stone')?.has(CarriableComponent)).toBe(false)
      expect([game.tileOfThing('stone'), game.isSolid([6, 5])]).toStrictEqual([[6, 5], true])
    })
  })

  await describe('while one carries', async () => {
    if (!DOM_AVAILABLE) return

    await it('the button is for whoever is in front, and not for whoever is near', async () => {
      const game = await carryField([], { things: [stone('stone', [6, 5]), sign([3, 5])] })
      game.stand(ME, [5, 5], 'right')
      game.use(ME)
      game.stand(ME, [4, 5], 'left')
      expect(game.word()).toBe('Look')
      game.use(ME)
      expect(game.carried(ME)).toBe('stone')
      game.look(ME, 'down')
    })

    await it('beside a sign it is thrown', async () => {
      const game = await carryField([], { things: [stone('stone', [6, 5]), sign([3, 5])] })
      game.stand(ME, [5, 5], 'right')
      game.use(ME)
      game.stand(ME, [4, 5], 'down')
      expect(game.word()).toBe('Throw')
      game.use(ME)
      expect(game.tileOfThing('stone')).toStrictEqual([4, 8])
    })

    await it('there is no swing: the attack button puts it down, once', async () => {
      const game = await carryField([SECOND], { things: [stone('stone', [6, 5])] })
      const swings: string[] = []
      game.engine.events.on(EngineEvent.ATTACK_SWUNG, ({ playerId }) => void swings.push(playerId))
      game.stand(SECOND, [5, 5], 'right')
      // Held since before the lift it is no press.
      game.press(SECOND, [Buttons.Face3])
      game.frame(30)
      const before = swings.length
      game.use(SECOND)
      game.frame(30)
      expect(game.carried(SECOND)).toBe('stone')
      game.press(SECOND, [])
      game.frame(2)
      game.press(SECOND, [Buttons.Face3])
      game.frame(40)
      expect([game.carried(SECOND), game.tileOfThing('stone')]).toStrictEqual([null, [6, 5]])
      expect([before, swings.length]).toStrictEqual([1, 1])
    })

    await it('it stays in the hands where there is no room for it, and the button says nothing', async () => {
      // A room of two tiles: one for me, one for the stone. Somebody else comes into its place.
      const game = await carryField([SECOND], {
        start: [5, 5],
        things: [stone('stone', [6, 5])],
        walls: wallsAround([5, 5], [6, 5]),
      })
      game.stand(ME, [5, 5], 'right')
      game.stand(SECOND, [5, 5], 'down')
      game.use(ME)
      game.stand(SECOND, [6, 5], 'left')
      expect(game.word()).toBe(null)
      game.use(ME)
      expect(game.carried(ME)).toBe('stone')
      // Meanwhile the record has it where the map does: somebody can lift it there.
      expect(game.recorded('stone')).toBe(null)
      game.stand(SECOND, [5, 5], 'down')
      game.use(ME)
      expect(game.tileOfThing('stone')).toStrictEqual([6, 5])
    })

    await it('nobody is shut in between two: it goes over the other one', async () => {
      const game = await carryField([], {
        things: [stone('one', [6, 5]), stone('two', [8, 8])],
        walls: wallsAround([5, 5], [6, 5], [7, 5]).filter(([x, y]) => x !== 8 || y !== 5),
      })
      game.stand(ME, [7, 8], 'right')
      game.use(ME)
      game.stand(ME, [5, 5], 'right')
      expect(game.word()).toBe('Put down')
      game.use(ME)
      expect([game.carried(ME), game.tileOfThing('two')]).toStrictEqual([null, [7, 5]])
      expect(game.word()).toBe('Lift')
    })

    await it('nobody ends up inside it who had a foot on its tile', async () => {
      for (const [facing, axis] of [
        ['right', 'x'],
        ['left', 'x'],
        ['down', 'y'],
        ['up', 'y'],
      ] as const) {
        const game = await carryField([], { things: [stone('stone', [8, 8])] })
        game.stand(ME, [8, 7], 'down')
        game.use(ME)
        game.stand(ME, [5, 5], facing)
        const hero = game.heroOf(ME)
        const middle = hero.pos[axis]
        const toward = facing === 'right' || facing === 'down' ? 1 : -1
        hero.pos[axis] += toward * 7
        game.frame()
        game.putDown(ME)
        const there = { right: [6, 5], left: [4, 5], down: [5, 6], up: [5, 4] }[facing]
        expect(game.tileOfThing('stone')).toStrictEqual(there)
        const half = axis === 'x' ? 6 : 4
        expect([facing, (hero.pos[axis] - middle) * toward <= 8 - half + 0.1]).toStrictEqual([facing, true])
      }
    })

    await it('two who look at the same tile do not both count on it', async () => {
      const game = await carryField([SECOND], { things: [stone('one', [2, 3]), stone('two', [9, 3])] })
      game.stand(ME, [2, 2], 'down')
      game.stand(SECOND, [9, 2], 'down')
      game.use(ME)
      game.use(SECOND)
      game.stand(ME, [4, 6], 'right')
      game.stand(SECOND, [6, 6], 'left')
      expect(game.recorded('one')).toStrictEqual([5, 6])
      expect(game.recorded('two')?.join() === '5,6').toBe(false)
    })
  })

  await describe('a throw', async () => {
    if (!DOM_AVAILABLE) return
    /** Somebody at the left end of a row, with the stone over the head, looks along it. */
    const thrower = async (ground: Parameters<typeof carryField>[1] = {}, others: string[] = []) => {
      const { things = [], ...rest } = ground
      // Nothing is put where the game begins, so that is elsewhere.
      const game = await carryField(others, { start: [8, 9], ...rest, things: [stone('stone', [2, 4]), ...things] })
      game.stand(ME, [2, 5], 'up')
      game.use(ME)
      game.stand(ME, [2, 5], 'right')
      return game
    }
    const lands = async (...args: Parameters<typeof thrower>) => {
      const game = await thrower(...args)
      game.use(ME)
      return [game.carried(ME), game.tileOfThing('stone')?.join() ?? null]
    }

    await it('goes three tiles, and the thing can be lifted there again', async () => {
      const game = await thrower()
      const thrown: unknown[] = []
      game.engine.events.on(EngineEvent.THING_THROWN, (event) => void thrown.push(event))
      game.use(ME)
      expect([game.carried(ME), game.tileOfThing('stone')]).toStrictEqual([null, [5, 5]])
      // From the first moment on, so a save or a door in between loses nothing.
      expect([game.recorded('stone'), game.isSolid([5, 5])]).toStrictEqual([[5, 5], true])
      expect(thrown).toStrictEqual([{ playerId: ME, placementId: 'stone', steps: 3 }])
      game.stand(ME, [4, 5], 'right')
      game.use(ME)
      expect(game.carried(ME)).toBe(null)
      game.frame(30)
      game.use(ME)
      expect(game.carried(ME)).toBe('stone')
    })

    await it('ends before a wall, water, the edge, somebody and anything that goes off', async () => {
      const granny = { id: 'granny', at: [5, 5] as Tile, components: [{ type: 'collision' }, { type: 'movement' }] }
      const list = {
        id: 'list',
        at: [4, 5] as Tile,
        components: [
          { type: 'trigger', on: 'walk-onto' },
          { type: 'actions', actions: [say('hello')] },
        ],
      }
      expect(await lands({ walls: [[4, 5]] })).toStrictEqual([null, '3,5'])
      expect(await lands({ waterFrom: 5 })).toStrictEqual([null, '4,5'])
      expect(await lands({ size: [4, 10], start: [0, 9] })).toStrictEqual([null, '3,5'])
      expect(await lands({ things: [granny] })).toStrictEqual([null, '4,5'])
      expect(await lands({ things: [list] })).toStrictEqual([null, '3,5'])
      expect(await lands({ things: [door('door', [5, 5])] })).toStrictEqual([null, '4,5'])
    })

    await it('goes past a friend, never onto them, and does them no harm', async () => {
      for (const [at, there] of [
        [[4, 5], '5,5'],
        [[5, 5], '4,5'],
        [[3, 5], '5,5'],
      ] as const) {
        const game = await thrower({}, [SECOND])
        game.stand(SECOND, [at[0], at[1]], 'left')
        const hearts = game.hp(SECOND)
        game.use(ME)
        game.frame(30)
        expect([`${game.tileOfThing('stone')}`, game.hp(SECOND)]).toStrictEqual([there, hearts])
      }
    })

    await it('needs room: before a wall the button puts it down beside them', async () => {
      const game = await thrower({ walls: [[3, 5]] })
      expect(game.word()).toBe('Put down')
      game.use(ME)
      expect([game.carried(ME), game.tileOfThing('stone')]).toStrictEqual([null, [2, 4]])
    })

    await it('is seen in the air with a shadow below, and then it lies there', async () => {
      const game = await thrower()
      game.frame(30)
      game.use(ME)
      // First the shadow would lie on whoever throws.
      game.frame(3)
      const seen = () => game.thing('stone')?.get(FigureLayersComponent)
      expect([(seen()?.move?.x ?? 0) < -20, seen()?.layers.shadow !== undefined]).toStrictEqual([true, true])
      game.frame(40)
      expect(seen()).toBeUndefined()
    })
  })

  await describe('a thing that breaks', async () => {
    if (!DOM_AVAILABLE) return
    const holder = async (...more: readonly { readonly type: string }[]) => {
      const { components, ...it } = pot('pot', [2, 4])
      const isReplaced = ({ type }: { readonly type: string }) => more.some((one) => one.type === type)
      const thing = { ...it, components: [...components.filter((one) => !isReplaced(one as never)), ...more] }
      const game = await carryField([], { start: [8, 9], things: [thing, stone('stone', [9, 9])] })
      const take = () => {
        game.stand(ME, [2, 5], 'up')
        game.use(ME)
        game.stand(ME, [2, 5], 'right')
      }
      take()
      const comeBack = async () => {
        await game.engine.loadMap('cave', { keepRuntimeMode: true })
        game.frame(2)
        await game.engine.loadMap('room', { keepRuntimeMode: true, spawnOverride: { tileX: 8, tileY: 8 } })
        game.frame(2)
      }
      const world = () => SessionState.get(game.scene(), GameSaveStateComponent)
      return {
        ...game,
        take,
        comeBack,
        apples: () => world()?.players[ME]?.bag.apple ?? 0,
        isGoneForGood: () => world()?.world.removedThings,
        inside: () => game.tileOfThing('drop:pot'),
      }
    }

    await it('is in pieces where it lands, and what was in it lies there to be taken', async () => {
      const game = await holder()
      const said: unknown[] = []
      game.engine.events.on(EngineEvent.THING_BROKE, (event) => void said.push(event))
      game.use(ME)
      expect([game.tileOfThing('pot'), game.inside(), said.length]).toStrictEqual([[5, 5], null, 0])
      game.frame(30)
      expect([game.thing('pot'), game.inside()]).toStrictEqual([null, [5, 5]])
      expect([said, game.isSolid([5, 5]), game.recorded('pot')]).toStrictEqual([[{ placementId: 'pot' }], false, null])
      game.step(ME, [5, 5])
      game.frame(2)
      expect([game.apples(), game.inside(), game.isGoneForGood()]).toStrictEqual([1, null, ['pot']])
      await game.comeBack()
      expect([game.thing('pot'), game.inside()]).toStrictEqual([null, null])
    })

    await it('loses nothing: whole again at home, with it, for who comes back or loads without having taken it', async () => {
      const game = await holder()
      game.use(ME)
      game.frame(30)
      const file = await game.save()
      await game.comeBack()
      const isWhole = () => [game.tileOfThing('pot'), game.inside(), game.isGoneForGood()]
      expect(isWhole()).toStrictEqual([[2, 4], null, []])
      await game.load(file)
      expect(isWhole()).toStrictEqual([[2, 4], null, []])
      game.take()
      game.use(ME)
      game.frame(30)
      expect(game.inside()).toStrictEqual([5, 5])
      game.engine.setRuntimeMode(false)
      game.frame()
      expect(isWhole().slice(0, 2)).toStrictEqual([[2, 4], null])
    })

    await it('is in a save of any moment, or what was in it is, never both and never none', async () => {
      const game = await holder()
      game.use(ME)
      const files: SaveFile[] = []
      for (let frame = 0; frame < 30; frame++) {
        files.push(await game.save())
        game.frame()
      }
      expect(game.inside()).toStrictEqual([5, 5])
      game.step(ME, [5, 5])
      for (let frame = 0; frame < 3; frame++) {
        files.push(await game.save())
        game.frame()
      }
      const found = files.map(({ record }) => {
        const [isGone, apples] = [record.world.removedThings.includes('pot'), record.players[ME]?.bag.apple ?? 0]
        expect(apples).toBe(isGone ? 1 : 0)
        return apples
      })
      expect([found[0], found.at(-1)]).toStrictEqual([0, 1])
      // In the air it is where it lands, whole and with everything in it.
      await game.load(files[3])
      expect([game.tileOfThing('pot'), game.inside(), game.apples()]).toStrictEqual([[5, 5], null, 0])
      await game.load(files[files.length - 1])
      expect([game.thing('pot'), game.inside(), game.apples()]).toStrictEqual([null, null, 1])
    })

    await it('leaves what was in it where one can take it, though somebody needs the tile meanwhile', async () => {
      const game = await holder()
      game.use(ME)
      expect(game.tileOfThing('pot')).toStrictEqual([5, 5])
      // They come in right there while it is in the air.
      game.put(ME, [5, 5])
      game.frame(30)
      const at = game.inside()
      expect([game.thing('pot'), at === null, `${at}` === '5,5']).toStrictEqual([null, false, false])
      const [x, y] = at ?? [0, 0]
      expect(game.isSolid([x, y])).toBe(false)
      game.step(ME, [x, y])
      game.frame(2)
      expect([game.apples(), game.isGoneForGood()]).toStrictEqual([1, ['pot']])
    })

    await it('stays in pieces till then, though it is only there under a condition', async () => {
      const presence = { type: 'presence', when: { type: 'not', of: { type: 'flag-is', flag: 'met' } } }
      const game = await holder(presence)
      game.use(ME)
      game.frame(30)
      expect(game.thing('pot')).toBe(null)
      // Whatever changes in the record, somebody looks who is there.
      game.stand(ME, [8, 9], 'right')
      game.use(ME)
      game.frame(5)
      expect([game.carried(ME), game.thing('pot')]).toStrictEqual(['stone', null])
      await game.comeBack()
      expect(game.tileOfThing('pot')).toStrictEqual([2, 4])
    })

    await it('is whole again where it broke, when somebody has put another thing on its tile at home', async () => {
      const game = await holder({ type: 'carriable', breaks: true } as { type: string })
      const bringStoneTo = (at: Tile, facing: 'up' | 'right') => {
        game.use(ME)
        game.stand(ME, at, facing)
        game.putDown(ME)
      }
      game.putDown(ME)
      game.stand(ME, [9, 8], 'down')
      bringStoneTo([2, 5], 'up')
      expect([game.tileOfThing('stone'), game.tileOfThing('pot')]).toStrictEqual([
        [2, 4],
        [3, 5],
      ])
      game.stand(ME, [2, 5], 'right')
      game.use(ME)
      game.use(ME)
      game.frame(30)
      expect([game.thing('pot'), game.recorded('pot')]).toStrictEqual([null, [5, 5]])
      // Nothing is to be seen there, and still it is kept for the pot.
      game.stand(ME, [2, 5], 'up')
      bringStoneTo([4, 5], 'right')
      const lies = game.tileOfThing('stone')
      expect(lies?.join() === '5,5').toBe(false)
      await game.comeBack()
      expect([game.tileOfThing('stone'), game.tileOfThing('pot')]).toStrictEqual([lies, [5, 5]])
    })

    await it('leaves nothing in the record once what was in it is taken, wherever it broke', async () => {
      const game = await holder()
      game.putDown(ME)
      game.stand(ME, [9, 8], 'down')
      game.use(ME)
      game.stand(ME, [2, 5], 'up')
      game.putDown(ME)
      game.stand(ME, [2, 5], 'right')
      game.use(ME)
      game.use(ME)
      game.frame(30)
      expect([game.recorded('pot'), game.inside()]).toStrictEqual([
        [5, 5],
        [5, 5],
      ])
      game.step(ME, [5, 5])
      game.frame(2)
      expect([game.apples(), game.isGoneForGood(), game.recorded('pot')]).toStrictEqual([1, ['pot'], null])
    })

    await it('is whole when somebody puts it down gently', async () => {
      const game = await holder()
      game.putDown(ME)
      game.frame(30)
      expect([game.tileOfThing('pot'), game.inside()]).toStrictEqual([[3, 5], null])
    })

    await it('can be empty, and holds nothing as long as it does not break', async () => {
      const empty = await holder({ type: 'carriable', breaks: true } as { type: string })
      empty.use(ME)
      empty.frame(30)
      expect([empty.thing('pot'), empty.inside(), empty.isGoneForGood()]).toStrictEqual([null, null, []])
      const firm = await holder({ type: 'carriable', dropItemId: 'apple' } as { type: string })
      firm.use(ME)
      firm.frame(30)
      expect([firm.tileOfThing('pot'), firm.inside()]).toStrictEqual([[5, 5], null])
    })
  })

  await describe('what is carried is put down by itself', async () => {
    if (!DOM_AVAILABLE) return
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

  await describe('on a map beside the screen', async () => {
    if (!DOM_AVAILABLE) return

    await it('a door is for whoever goes through it: the others there carry on', async () => {
      const { cave, frame, steer, setOff, there, loader } = await apart({
        others: [SECOND, THIRD],
        canCarry: true,
        things: [stone('one', [2, 9]), stone('two', [9, 9]), door('up', [WHERE[0], WHERE[1] - 2], 'room', [8, 8])],
      })
      setOff('one', SECOND)
      setOff('two', THIRD)
      frame(2)
      const [second, third] = [there(SECOND), there(THIRD)]
      expect([carriedBy(second) !== null, carriedBy(third) !== null]).toStrictEqual([true, true])
      steer(SECOND, [0, -1])
      frame(30)
      steer(SECOND, [0, 0])
      for (let i = 0; i < 40 && loader.isChanging; i++) await later()
      frame(2)
      expect([carriedBy(second), carriedBy(third) !== null]).toStrictEqual([null, true])
      const standing = cave.world.entities.filter(
        (one) => one.has(CarriableComponent) && one.has(TileTransformComponent),
      )
      expect(standing.map((one) => one.get(PlacementIdComponent)?.id)).toStrictEqual(['one'])
    })

    await it('and so is one on the screen, whether the screen goes along or stays', async () => {
      for (const goes of [ME, SECOND]) {
        const { cave, frame, setOff, there, loader, scene } = await apart({
          canCarry: true,
          things: [stone('one', [2, 9]), stone('two', [9, 9])],
        })
        const takes = async (playerId: string, targetMapId: string, from: MapScene) => {
          const door = { targetMapId, targetTileX: 8, targetTileY: 8, playerId }
          from.mapEvents.emit(EngineEvent.TELEPORT_REQUESTED, door)
          for (let i = 0; i < 60 && loader.isChanging; i++) await later()
          frame(2)
        }
        await takes(ME, 'cave', scene() as MapScene)
        setOff('one', ME)
        setOff('two', SECOND)
        frame(2)
        const [mine, second] = [there(ME), there(SECOND)]
        const carried = () => [mine, second].map((hero) => carriedBy(hero)?.get(PlacementIdComponent)?.id)
        expect(carried()).toStrictEqual(['one', 'two'])
        await takes(goes, 'room', cave as MapScene)
        expect([goes, ...carried()]).toStrictEqual(goes === ME ? [ME, undefined, 'two'] : [SECOND, 'one', undefined])
        const left = goes === ME ? 'one' : 'two'
        const thing = cave.world.entities.find((one) => one.get(PlacementIdComponent)?.id === left)
        expect([thing?.has(TileTransformComponent), thing?.isActive]).toStrictEqual([true, true])
      }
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

  await describe('what one sees', async () => {
    if (!DOM_AVAILABLE) return

    await it('it is drawn on the figure while it is carried, and by itself again after', async () => {
      const game = await carryField([], { things: [stone('stone', [6, 5])] })
      game.stand(ME, [5, 5], 'right')
      const thing = game.thing('stone')
      if (!thing) throw new Error('no stone')
      game.use(ME)
      game.frame(30)
      const layers = () => Object.keys(game.heroOf(ME).get(FigureLayersComponent)?.layers ?? {})
      expect([thing.graphics.isVisible, layers().includes('carried')]).toStrictEqual([false, true])
      game.putDown(ME)
      expect([thing.graphics.isVisible, layers()]).toStrictEqual([true, []])
      // On its way down it is not yet where it stands.
      expect(thing.get(FigureLayersComponent)?.move).toBeDefined()
      game.frame(30)
      expect(thing.get(FigureLayersComponent)).toBeUndefined()
    })
  })
}
