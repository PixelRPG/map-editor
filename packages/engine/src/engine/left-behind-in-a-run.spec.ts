/** What is seen where a thing was taken away (`carriable.leaves`), in a project that is really played. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Rectangle, type Scene } from 'excalibur'
import { GameSaveStateComponent, LeftBehindComponent, TileTransformComponent } from '../components/index.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { HOLE } from '../services/hole-picture.ts'
import { SessionState } from '../utils/session-state.ts'
import { carryField, pot, stone } from './carry-rig.ts'
import { leftBehindOn } from './left-behind-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { type Field, ME, type Tile } from './two-heroes-rig.ts'

const TILE = 16
const NOTE = { type: 'dialogue', lines: ['Mind the geese'] }

type Thing = NonNullable<Field['things']>[number]
type Part = { readonly type: string }

/** `thing`, and what its "Can be carried" says besides. */
const leaving = ({ components, ...thing }: Thing, leaves: object): Thing => ({
  ...thing,
  components: (components as readonly Part[]).map((one) => (one.type === 'carriable' ? { ...one, ...leaves } : one)),
})
const sign = (leaves: object = { leaves: 'hole' }, ...more: readonly Part[]) =>
  leaving(stone('sign', [6, 5], NOTE, ...more), leaves)

const bodiesOf = (scene: Scene) =>
  scene.world.entities.filter((one): one is Actor => one.has(LeftBehindComponent) && one.isActive)

/** Somebody at (5, 5) who looks at the thing on (6, 5). */
async function before(things: Thing[], ground: Partial<Field> = {}) {
  const [molehill, tree] = [1, 2].map((tiles) => new Rectangle({ width: TILE, height: tiles * TILE }))
  const floor = { data: { id: 'floor', sprites: [] }, sprites: { 1: molehill, 2: tree }, animations: {} }
  const game = await carryField([], { ...ground, things, sheets: { floor: floor as unknown as SpriteSetResource } })
  game.stand(ME, [5, 5], 'right')
  return {
    ...game,
    left: () => leftBehindOn(game.scene()),
    /** Its picture, which is one. */
    body: () => bodiesOf(game.scene())[0] as Actor | undefined,
    lift(from: Tile = [5, 5]) {
      game.stand(ME, from, 'right')
      game.putDown(ME)
    },
    async visit() {
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      game.frame(2)
      const there = leftBehindOn(game.scene())
      await game.engine.loadMap('room', { keepRuntimeMode: true, spawnOverride: { tileX: 8, tileY: 8 } })
      game.frame(2)
      return there
    },
  }
}

export default async () => {
  await describe('what stays behind a thing somebody took away', async () => {
    if (!DOM_AVAILABLE) return

    await it('is a hole on its tile as long as it is not there, and nobody is stopped by it', async () => {
      const game = await before([sign()])
      expect(game.left()).toStrictEqual([])
      game.lift()
      expect([game.carried(ME), game.left(), game.isSolid([6, 5])]).toStrictEqual(['sign', ['sign 6,5'], false])
      game.stand(ME, [3, 3], 'down')
      game.putDown(ME)
      expect([game.tileOfThing('sign'), game.left()]).toStrictEqual([[3, 4], ['sign 6,5']])
      game.put(ME, [5, 5])
      game.walk(ME, [1, 0], 40)
      expect((game.places()[0][0] ?? 0) > 5).toBe(true)
    })

    await it('is covered when the thing is put there again, and is there anew the next time', async () => {
      const game = await before([sign()])
      game.lift()
      game.putDown(ME)
      expect([game.tileOfThing('sign'), game.left()]).toStrictEqual([[6, 5], []])
      game.lift()
      expect(game.left()).toStrictEqual(['sign 6,5'])
    })

    await it('is covered by another thing that is put there, and seen again without it', async () => {
      const game = await before([sign(), stone('stone', [2, 8])])
      game.lift()
      game.stand(ME, [3, 3], 'down')
      game.putDown(ME)
      game.stand(ME, [1, 8], 'right')
      game.use(ME)
      game.stand(ME, [5, 5], 'right')
      game.putDown(ME)
      expect([game.tileOfThing('stone'), game.left()]).toStrictEqual([[6, 5], []])
      game.use(ME)
      expect([game.carried(ME), game.left()]).toStrictEqual(['stone', ['sign 6,5']])
    })

    await it('lies on the ground: below everybody and everything', async () => {
      const game = await before([sign(), stone('stone', [8, 8])], { areSorted: true })
      const others = [game.heroOf(ME), game.thing('stone') as Actor, game.thing('sign') as Actor]
      game.lift()
      const hole = game.body() as Actor
      for (const one of others) expect(hole.z < one.z).toBe(true)
      expect([hole.graphics.current?.width, hole.graphics.current?.height]).toStrictEqual([TILE, TILE])
      expect([hole.pos.x, hole.pos.y]).toStrictEqual([6.5 * TILE, 5.5 * TILE])
      expect(hole.has(TileTransformComponent)).toBe(false)
    })

    await it('is nothing where nobody chose anything, nor for a word of a newer app or a picture not picked yet', async () => {
      for (const leaves of [{}, { leaves: 'nothing' }, { leaves: 'glitter' }, { leaves: 'picture' }]) {
        const game = await before([sign(leaves)])
        game.lift()
        expect([game.carried(ME), game.left()]).toStrictEqual(['sign', []])
      }
    })

    await it('can be a picture of their own, and a high one stands on its tile', async () => {
      for (const [spriteId, height, middle] of [
        [1, TILE, 5.5],
        [2, 2 * TILE, 5],
      ]) {
        const game = await before([sign({ leaves: 'picture', spriteSetId: 'floor', spriteId })])
        game.lift()
        const body = game.body() as Actor
        expect([body.graphics.current?.height, body.pos.y]).toStrictEqual([height, middle * TILE])
      }
      const gone = await before([sign({ leaves: 'picture', spriteSetId: 'gone', spriteId: 1 })])
      gone.lift()
      expect([gone.carried(ME), gone.left()]).toStrictEqual(['sign', []])
    })

    await it('is there on the next visit and after a load, and gone after Stop', async () => {
      const game = await before([sign()])
      const whole = await game.save()
      game.lift()
      game.stand(ME, [3, 3], 'down')
      game.putDown(ME)
      const moved = await game.save()
      expect(await game.visit()).toStrictEqual([])
      expect(game.left()).toStrictEqual(['sign 6,5'])
      await game.load(whole)
      game.frame(2)
      expect(game.left()).toStrictEqual([])
      await game.load(moved)
      game.frame(2)
      expect(game.left()).toStrictEqual(['sign 6,5'])
      game.engine.setRuntimeMode(false)
      game.frame(2)
      expect(bodiesOf(game.scene())).toStrictEqual([])
    })

    await it('is in no save: the record is the same with it and without', async () => {
      const records = []
      for (const leaves of [{}, { leaves: 'hole' }]) {
        const game = await before([sign(leaves)])
        game.lift()
        game.putDown(ME)
        game.lift()
        records.push(JSON.stringify(SessionState.get(game.scene(), GameSaveStateComponent)?.record))
      }
      expect(records[1]).toBe(records[0])
    })

    await it('is where a pot stood that broke, until it is whole again at home, and for good once it is empty', async () => {
      const game = await before([leaving(pot('pot', [2, 5]), { leaves: 'hole' })])
      const smash = () => {
        game.stand(ME, [1, 5], 'right')
        game.use(ME)
        game.use(ME)
        game.frame(40)
      }
      smash()
      expect([game.thing('pot'), game.left()]).toStrictEqual([null, ['pot 2,5']])
      await game.visit()
      expect([game.tileOfThing('pot'), game.left()]).toStrictEqual([[2, 5], []])
      smash()
      game.step(ME, (game.tileOfThing('drop:pot') ?? [0, 0]) as unknown as Tile)
      game.frame(2)
      await game.visit()
      expect([game.thing('pot'), game.left()]).toStrictEqual([null, ['pot 2,5']])
    })

    await it('is not for a thing that is not there because of its own condition', async () => {
      const presence = { type: 'presence', when: { type: 'flag-is', flag: 'fair' } } as Part
      const both = [sign({ leaves: 'hole' }, presence), leaving(pot('pot', [2, 5], presence), { leaves: 'hole' })]
      const game = await before(both)
      expect([game.thing('sign'), game.thing('pot'), game.left()]).toStrictEqual([null, null, []])
    })
  })

  await describe('the picture of the hole', async () => {
    await it('is one small tile, darkest in the middle, with an edge that lets the ground through', async () => {
      const { rows, colours } = HOLE
      expect(rows.map((row) => row.length)).toStrictEqual(Array.from({ length: TILE }, () => TILE))
      const letters = new Set(rows.join('').replaceAll('.', ''))
      expect([...letters].sort()).toStrictEqual(Object.keys(colours).sort())
      const alpha = (letter: string) => Number.parseInt(colours[letter].slice(7), 16)
      const edge = rows.flatMap((row) => [row.replaceAll('.', '')[0], row.replaceAll('.', '').at(-1)]).filter(Boolean)
      for (const letter of edge) expect(alpha(letter as string) < 128).toBe(true)
      expect(alpha('k') > 230).toBe(true)
    })
  })
}
