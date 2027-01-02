/**
 * Things are thrown into water by people at devices of their own: each sees and hears it once, and has the
 * thing at the same place after. Whole engines and a line between them.
 */

import { describe, expect, it } from '@gjsify/unit'
import { FigureLayersComponent, TileTransformComponent } from '../components/index.ts'
import { builtinSoundBank } from '../services/builtin-sounds.ts'
import { AudioSystem } from '../systems/audio.system.ts'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import { EngineEvent } from '../types/index.ts'
import { note, stone, thingsOf } from './carry-rig.ts'
import { carriedOverLine, IDLE } from './carry-over-a-line-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { SECOND } from './seated-rig.ts'
import { type Field, ME } from './two-heroes-rig.ts'

const FRAME_MS = 16
const WATER: Partial<Field> = { start: [1, 9], waterFrom: 5, isDeep: true }

/** `who` stands at (3, 5) with a thing over the head and looks at the water, two tiles away. */
async function atTheShore(who: string, make: typeof note | typeof stone, guests = 1, water = WATER) {
  const run = await carriedOverLine(guests, { ...water, things: [make('thing', [4, 5]), ...(water.things ?? [])] })
  const scenes = () => [run.leader.scene(), ...run.devices.map(({ game }) => game.scene())]
  const heard = scenes().map((scene) => {
    const played: string[] = []
    const player = { play: ({ id }: SoundEntry) => void played.push(id) }
    scene.world.add(new AudioSystem(scene.mapEvents, builtinSoundBank(), player, { config: {} }))
    scene.mapEvents.on(EngineEvent.THING_SPLASHED, ({ tileX, tileY }) => void played.push(`${tileX},${tileY}`))
    return played
  })
  await run.stand(who, [3, 5], 'right')
  const button = make === note ? 'attackHeld' : 'actionHeld'
  if (who !== ME) await run.press(who, button)
  else if (make === note) await run.putDown()
  else run.use(ME)
  await run.pass()
  const splashes = () => heard.map((played) => played.filter((word) => word === 'splash' || word.includes(',')))
  return {
    ...run,
    scenes,
    splashes,
    there: () => scenes().map(thingsOf),
    /** It is thrown, and for so long each device is asked `look` in every frame. */
    async throws(ms: number, look: () => void = () => {}) {
      if (who === ME) run.use(ME)
      else Object.assign(run.device(who).wish, { actionHeld: true })
      for (let passed = 0; passed < ms; passed += FRAME_MS) {
        await run.pass(FRAME_MS)
        look()
        if (passed === 4 * FRAME_MS) for (const { wish } of run.devices) Object.assign(wish, IDLE)
      }
    },
  }
}

export default async () => {
  await describe('a thing thrown into water, over a line', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine')
      return
    }

    await it('is offered by the word of whoever plays along, and sinks once at every device', async () => {
      for (const who of [ME, SECOND]) {
        const run = await atTheShore(who, stone, 2)
        if (who === SECOND) expect(thingsOf(run.device(SECOND).game.scene()).word()).toBe('Throw')
        await run.throws(2000)
        expect([who, run.splashes()]).toStrictEqual([who, [0, 1, 2].map(() => ['splash', '6,5'])])
        expect(run.there().map(({ thing }) => thing('thing'))).toStrictEqual([null, null, null])
        expect(run.differences()).toStrictEqual([])
      }
    })

    await it('is never seen on the shore on its way, where its tile is meanwhile', async () => {
      for (const who of [ME, SECOND]) {
        const run = await atTheShore(who, stone)
        const seen = run.scenes().map(() => 0)
        const jumps: string[] = []
        await run.throws(1200, () => {
          run.there().forEach(({ thing }, i) => {
            const body = thing('thing')
            if (!body?.has(TileTransformComponent) || !body.graphics.isVisible) return
            const move = body.get(FigureLayersComponent)?.move
            if (move?.isThrown) seen[i]++
            else jumps.push(`device ${i}: ${body.pos.x + (move?.x ?? 0)}`)
          })
        })
        expect([who, jumps, seen.every((frames) => frames > 10)]).toStrictEqual([who, [], true])
      }
    })

    await it('has no word at any device while it flies', async () => {
      const run = await atTheShore(SECOND, stone)
      const words = new Set<string | null>()
      let isOver = false
      const [, guest] = run.there()
      await run.throws(1200, () => {
        isOver ||= guest.carried(SECOND) === null
        if (isOver) words.add(guest.word())
      })
      expect([isOver, [...words]]).toStrictEqual([true, [null]])
    })

    await it('swims back at every device when somebody may have to read it', async () => {
      for (const who of [ME, SECOND]) {
        const run = await atTheShore(who, note)
        await run.throws(3000)
        expect([who, run.splashes()]).toStrictEqual([who, [0, 1].map(() => ['splash', '6,5'])])
        expect(run.there().map(({ tileOfThing }) => tileOfThing('thing'))).toStrictEqual([
          [4, 5],
          [4, 5],
        ])
        expect(run.there().map(({ thing }) => thing('thing')?.graphics.isVisible)).toStrictEqual([true, true])
        expect(run.differences()).toStrictEqual([])
      }
    })

    await it('is gone for who comes after it, and on the shore if it swims', async () => {
      for (const make of [stone, note]) {
        const run = await atTheShore(ME, make)
        await run.throws(450)
        await run.comes({ place: 2 })
        await run.pass(2000)
        expect(run.there().map(({ tileOfThing }) => tileOfThing('thing')?.join())).toStrictEqual(
          [0, 1, 2].map(() => (make === note ? '4,5' : undefined)),
        )
        expect(run.differences()).toStrictEqual([])
      }
    })

    await it('goes into a well at every device, and a sign lies before it again', async () => {
      const well: Partial<Field> = { start: [1, 9], wells: [[5, 5]] }
      for (const make of [stone, note]) {
        const run = await atTheShore(SECOND, make, 1, well)
        await run.throws(3000)
        expect(run.splashes()).toStrictEqual([0, 1].map(() => ['splash', '5,5']))
        expect(run.there().map(({ tileOfThing }) => tileOfThing('thing')?.join())).toStrictEqual(
          [0, 1].map(() => (make === note ? '4,5' : undefined)),
        )
        expect(run.differences()).toStrictEqual([])
      }
    })

    await it('goes in right before a well where one can make a wish, for whoever leads and whoever plays along', async () => {
      const wish = [
        { type: 'trigger', on: 'action-button' },
        { type: 'dialogue', lines: ['Plop!'] },
      ]
      const things = [{ id: 'wish', at: [5, 5] as const, components: wish }]
      for (const who of [ME, SECOND]) {
        const run = await atTheShore(who, note, 1, { start: [1, 9], wells: [[5, 5]], things })
        const said: string[] = []
        for (const scene of run.scenes()) scene.mapEvents.on(EngineEvent.TRIGGER_FIRED, () => void said.push(who))
        await run.stand(who, [4, 5], 'right')
        if (who === SECOND) expect(run.there()[1].word()).toMatch(/Throw$/)
        const [led, shown] = run.there()
        let isAhead = false
        await run.throws(3000, () => {
          isAhead ||= shown.carried(who) === null && led.carried(who) !== null
        })
        // Whoever plays along sees their own throw before the one who leads has heard of it.
        expect([who, isAhead]).toStrictEqual([who, who === SECOND])
        expect([who, said, run.splashes()]).toStrictEqual([who, [], [0, 1].map(() => ['splash', '5,5'])])
        expect(run.there().map(({ tileOfThing }) => tileOfThing('thing') !== null)).toStrictEqual([true, true])
        expect(run.differences()).toStrictEqual([])
      }
    })

    await it('leaves nothing behind when the one who leads builds, and plays on', async () => {
      const run = await atTheShore(ME, stone)
      await run.throws(450)
      const left = () => run.scenes().map(({ world }) => world.entities.filter(({ name }) => name === 'splash').length)
      run.engine.setRuntimeMode(false)
      await run.pass(600)
      // The others see the picture of that moment till the game goes on.
      expect([left()[0], run.there()[0].tileOfThing('thing')]).toStrictEqual([0, [4, 5]])
      run.engine.setRuntimeMode(true)
      await run.pass(600)
      expect(left()).toStrictEqual([0, 0])
      expect(run.there().map(({ tileOfThing }) => tileOfThing('thing'))).toStrictEqual([
        [4, 5],
        [4, 5],
      ])
      expect(run.differences()).toStrictEqual([])
    })
  })
}
