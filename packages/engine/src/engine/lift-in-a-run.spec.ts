/**
 * A hero lifts a thing and carries it over the head, in a project that is really played: whose press it
 * is, what the buttons do meanwhile, and what one sees.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Buttons } from 'excalibur'
import {
  CarriableComponent,
  FigureLayersComponent,
  PlacementIdComponent,
  TileTransformComponent,
  TriggerFiredComponent,
} from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { EngineEvent } from '../types/index.ts'
import { carriedBy } from '../services/carrying.ts'
import { apart, WHERE } from './apart-rig.ts'
import { carryField, sign, stone, wallsAround } from './carry-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { door, later, SECOND, THIRD } from './seated-rig.ts'
import { say } from './talk-rig.ts'
import { ME } from './two-heroes-rig.ts'

export default async () => {
  await describe('lifting a thing', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine')
      return
    }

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
