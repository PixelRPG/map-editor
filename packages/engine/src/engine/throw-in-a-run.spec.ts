/**
 * A hero throws what they carry, in a project that is really played: how far it goes, and what breaks.
 */

import { describe, expect, it } from '@gjsify/unit'
import { FigureLayersComponent, GameSaveStateComponent } from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { carryField, pot, stone } from './carry-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { door, SECOND } from './seated-rig.ts'
import { say } from './talk-rig.ts'
import { ME, type Tile } from './two-heroes-rig.ts'

export default async () => {
  await describe('a throw', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine')
      return
    }
    /** Somebody at the left end of a row, with the stone over the head, looks along it. */
    const thrower = async (ground: Parameters<typeof carryField>[1] = {}, others: string[] = []) => {
      const { things = [], ...rest } = ground
      // Nothing is put where the game begins, so that is elsewhere.
      const game = await carryField(others, { start: [8, 9], ...rest, things: [stone('stone', [2, 4]), ...things] })
      game.fetch('stone', [2, 5], 'right')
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
      const take = () => game.fetch('pot', [2, 5], 'right')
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
}
