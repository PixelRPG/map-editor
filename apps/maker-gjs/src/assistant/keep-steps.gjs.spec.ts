/** Steps the assistant draws for a picture of the game, on a copy of the harvest. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import { isOwnMovement, type OwnMovement, type SpriteSetData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { stepsInGame } from '../services/steps-in-game.ts'
import { readDeed, writtenDeed } from '../services/figure-door.ts'
import { openNameOf } from '../services/game-holds.ts'
import { movesInGame } from '../services/moves-in-game.ts'
import { movementAt } from '../services/steps-step.ts'
import { benchAt, besideOpenApp, harvestCopy } from './bench.fixture.ts'
import { callTool } from './tool-list.ts'
import type { Pictures } from './tool.ts'

const PATIENT = { timeout: 60_000 }
const CLOCK = 'village#228'
const PLACE = { spriteSetId: 'village', spriteIds: [228, 260, 292], columns: 1 }
/** The pendulum on its other side. */
const SWUNG = { '32': '...nuYYounnNn...', '33': '...nuooounnNn...', '34': '...nuooounnNn...', '35': '...nDuuunnnNn...' }

const fileOf = (folder: string, sheet = 'village') =>
  new TextDecoder().decode(GLib.file_get_contents(`${folder}/spritesets/${sheet}.json`)[1])
const saidIn = (folder: string, id = 228, sheet = 'village') =>
  (JSON.parse(fileOf(folder, sheet)) as SpriteSetData).sprites.find((sprite) => sprite.id === id)?.moves
const ownIn = (folder: string) => saidIn(folder) as OwnMovement

/** A copy of the harvest with a paper "tick" that has one step of the clock. */
async function withClock(pictures: Pictures = 'none') {
  const folder = harvestCopy()
  const bench = await benchAt(folder, pictures)
  const draw = async (step: object) => {
    const { text, isRefused } = await callTool(bench, 'draw', step)
    expect(isRefused ? text : '').toBe('')
  }
  const keep = (input: object) => callTool(bench, 'keep_picture', input)
  await draw({ paper: 'tick', views: { '1': { from: CLOCK, set_rows: SWUNG } } })
  return { folder, bench, draw, keep, tick: (more: object = {}) => keep({ paper: 'tick', steps_of: CLOCK, ...more }) }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('keep_picture: steps the assistant drew', async () => {
      await it(
        'lets the clock swing, says what differs, and takes it back',
        async () => {
          const { folder, keep, tick } = await withClock()
          const before = fileOf(folder)
          const { text, isRefused } = await keep({ paper: 'tick', steps_of: 'village:Clock', ms: [600, 500] })
          expect(isRefused ? text : '').toBe('')
          expect(text.startsWith(`"${CLOCK}" moves in the steps of the paper "tick", seen `)).toBe(true)
          expect(text).toContain('Done as k1; {"undo": "k1"} takes it back.')
          expect(text).toContain('0 for 0.6 s, 1 for 0.5 s; 1.1 s for all')
          expect(text).toMatch(/1 differs in \d+ pixels, row 3\d-35 column/)
          expect(text).not.toContain('Look again')
          const { steps } = ownIn(folder)
          expect(steps.map(({ id, duration, rows }) => [id === 'picture', duration, !!rows])).toStrictEqual([
            [true, 600, false],
            [false, 500, true],
          ])
          expect((await keep({ undo: 'k1' })).text.startsWith('Taken back: ')).toBe(true)
          expect(fileOf(folder)).toBe(before)
          expect((await keep({ undo: 'k2' })).isRefused).toBe(false)
          expect(ownIn(folder)).toStrictEqual({ steps })
          expect((await tick()).isRefused).toBe(false)
        },
        PATIENT,
      )

      await it(
        'shows the steps side by side to whoever looks at pictures, and numbers them as the paper does',
        async () => {
          const { draw, tick } = await withClock('small')
          await draw({ paper: 'tick', views: { '2': { from: CLOCK }, '3': { from: 'tick/1' } } })
          const { text, pictures } = await tick({ ms: 300 })
          expect(pictures?.length).toBe(1)
          expect(text).toContain('0 for 0.3 s, 1 for 0.3 s, 2 for 0.3 s, 3 for 0.3 s; 1.2 s for all')
          expect(text).toContain('2 is the same; 3 differs in')
        },
        PATIENT,
      )

      await it(
        'replaces its own steps, also in another conversation, and never those a person drew or drew in',
        async () => {
          const { folder, tick, bench } = await withClock()
          await tick()
          expect((await tick({ ms: 700 })).isRefused).toBe(false)
          const later = await benchAt(folder)
          const again = await callTool(later, 'keep_picture', { paper: 'tick', steps_of: CLOCK, ms: 800 })
          expect(again.isRefused ? again.text : '').toBe('')
          await bench.game.change(async () => {
            const steps = stepsInGame(bench.store, PLACE)
            const [, { id }] = steps?.list() ?? []
            expect(steps?.change(id, { cells: [[5, 40, '#d2504f']] })).not.toBe(null)
          })
          const theirs = fileOf(folder)
          const late = await tick()
          expect(late.isRefused).toBe(true)
          expect(late.text).toContain(
            `Somebody drew steps for "${CLOCK}". Ask the person: if they choose "Stands still"`,
          )
          const undone = await callTool(bench, 'keep_picture', { undo: 'k3' })
          expect(undone.text).toContain(`How "${CLOCK}" moves was changed since "k3"`)
          const built = await callTool(bench, 'build', { why: 'x', changes: [{ picture: CLOCK, moves: 'glitters' }] })
          expect(built.text).toContain(`Somebody drew steps for "${CLOCK}"`)
          expect(fileOf(folder)).toBe(theirs)
        },
        PATIENT,
      )

      await it(
        'lets a ready-made way take the place of its own steps, and the other way round',
        async () => {
          const { folder, bench, keep, tick } = await withClock()
          await tick()
          const built = await callTool(bench, 'build', { why: 'x', changes: [{ picture: CLOCK, moves: 'glitters' }] })
          expect(built.isRefused ? built.text : '').toBe('')
          expect(saidIn(folder)).toStrictEqual({ way: 'glitters' })
          expect((await tick()).text).toContain(
            'They take the place of the ready-made "glitters"; undo brings it back.',
          )
          expect(isOwnMovement(saidIn(folder))).toBe(true)
          await keep({ undo: 'k2' })
          expect(saidIn(folder)).toStrictEqual({ way: 'glitters' })
        },
        PATIENT,
      )

      await it(
        'lets one tile of a pond move by itself, in step with the others, and says that it is only this one',
        async () => {
          const { folder, draw, keep } = await withClock()
          const sheet = JSON.parse(fileOf(folder, 'garden')) as SpriteSetData
          const [water] = Object.values(sheet.terrains?.find(({ name }) => name === 'Pond')?.tiles ?? {})
          const name = `garden#${water}`
          const others = () => fileOf(folder, 'garden').match(/"flows"/g)?.length ?? 0
          const before = others()
          await draw({
            paper: 'ring',
            colours: { w: '#ffffff' },
            views: { '1': { from: name, dots: { w: 'row 7 column 7' } } },
          })
          const { text, isRefused } = await keep({ paper: 'ring', steps_of: name })
          expect(isRefused ? text : '').toBe('')
          expect(text).toContain('Only this tile of "Pond" moves like that')
          expect(others()).toBe(before - 1)
          expect((saidIn(folder, water, 'garden') as OwnMovement).neighbours).toBe('together')
        },
        PATIENT,
      )

      await it(
        'warns of what flashes',
        async () => {
          const { draw, tick } = await withClock()
          const all = (letter: string) => ({
            size: '16x48',
            shapes: [{ colour: letter, fill: 'box row 0-47 column 0-15' }],
          })
          const colours = { w: '#ffffff', k: '#000000' }
          await draw({ paper: 'tick', colours, views: { '1': all('w'), '2': all('k') } })
          expect((await tick({ ms: 100 })).text).toContain('Look again: it flashes ')
          expect((await tick({ ms: 1000 })).text).not.toContain('flashes')
        },
        PATIENT,
      )

      await it(
        'says what does not fit, and keeps nothing then',
        async () => {
          const { folder, bench, draw, tick, keep } = await withClock()
          const before = fileOf(folder)
          const why = async (input: object) => {
            const { text, isRefused } = await keep(input)
            return isRefused ? text : `not refused: ${text}`
          }
          await draw({ paper: 'small', views: { '1': { from: 'garden#188' } } })
          await draw({ paper: 'same', views: { '1': { from: CLOCK } } })
          await draw({ paper: 'named', views: { '1': { from: CLOCK }, last: { from: CLOCK } } })
          await draw({
            paper: 'many',
            views: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`${i + 1}`, { from: 'tick/1' }])),
          })
          const on = (paper: string, steps_of = CLOCK) => why({ paper, steps_of })
          expect(await on('small')).toContain(
            `"${CLOCK}" is 16x48, and step 1 on "small" is 16x16. Begin each with draw`,
          )
          expect(await on('same')).toContain('so nothing would move')
          expect(await on('named')).toContain('"named" has 1, last. The picture itself is step 0')
          expect(await on('many')).toContain('up to "7"')
          expect(await on('tick', 'people-child/left')).toContain('a figure')
          for (const ms of [50, 20_000, 'fast', [600], [600, 600, 600], [600, 1.5]]) {
            expect((await tick({ ms })).text).toContain('ms has to be a whole number from 100 to 10000, or a list of 2')
          }
          expect(await why({ paper: 'tick', steps_of: CLOCK, name: 'x' })).toContain('name does not go with "steps_of"')
          expect(await why({ paper: 'tick', name: 'x', ms: 400 })).toContain('ms goes with "steps_of" only')
          expect(await on('small', 'glasshouse#301')).toContain('Somebody drew steps for "glasshouse#301"')
          expect([fileOf(folder) === before, bench.kept.names()]).toStrictEqual([true, []])
        },
        PATIENT,
      )
    })

    await describe('steps the assistant drew while the game is open in the app', async () => {
      /** The clock in the app, and an assistant with a paper "tick". */
      async function openWithClock(options = {}) {
        const app = await besideOpenApp(options)
        const drawn = await callTool(app.bench, 'draw', {
          paper: 'tick',
          views: { '1': { from: CLOCK, set_rows: SWUNG } },
        })
        expect(drawn.isRefused ? drawn.text : '').toBe('')
        return {
          ...app,
          now: () => movementAt(app.store, PLACE),
          keep: (input: object) => callTool(app.bench, 'keep_picture', input),
          tick: (more: object = {}) => callTool(app.bench, 'keep_picture', { paper: 'tick', steps_of: CLOCK, ...more }),
        }
      }

      await it(
        'are seen there at once with a message, and either of the two takes them back',
        async () => {
          const { said, now, tick, keep } = await openWithClock()
          const first = await tick({ ms: [600, 500] })
          expect(first.isRefused ? first.text : '').toBe('')
          expect(first.text).toContain('Done as k1')
          expect(isOwnMovement(now())).toBe(true)
          expect(said.map(({ words }) => words)).toStrictEqual(['An assistant drew steps for “Clock”'])
          said[0].undo?.()
          expect(now()).toBe(null)
          expect((await keep({ undo: 'k1' })).text).toContain('There is nothing to take back')
          const steps = (await tick(), now())
          expect((await keep({ undo: 'k2' })).isRefused).toBe(false)
          expect(now()).toBe(null)
          expect((await keep({ undo: 'k3' })).isRefused).toBe(false)
          expect(now()).toStrictEqual(steps)
        },
        PATIENT,
      )

      await it(
        'are replaced by the assistant alone, and stay once a person drew in them',
        async () => {
          const { said, now, store, tick, keep } = await openWithClock()
          await tick()
          expect((await tick({ ms: 700 })).isRefused).toBe(false)
          const steps = stepsInGame(store, PLACE)
          expect(steps?.change(steps.list()[1].id, { cells: [[5, 40, '#d2504f']] })).not.toBe(null)
          const theirs = now()
          expect((await tick()).text).toContain(`Somebody drew steps for "${CLOCK}"`)
          expect((await keep({ undo: 'k2' })).text).toContain('was changed since "k2"')
          said.at(-1)?.undo?.()
          expect(said.at(-1)?.words).toBe('The steps were changed since, so they stay.')
          expect(now()).toStrictEqual(theirs)
        },
        PATIENT,
      )

      await it(
        'are refused by the app itself where a person drew some, where it did not do them, and where it was paused',
        async () => {
          const { door, path, store, now, bench } = await openWithClock()
          const ask = (deed: object) => door.answer(JSON.stringify(deed), openNameOf(path))
          stepsInGame(store, PLACE)?.begin()
          const before = now()
          const after = {
            steps: [
              { id: 'picture', duration: 400 },
              { id: 'a', duration: 400, x: 0, y: 0, rows: ['-'] },
            ],
          }
          const moves = { before, after }
          expect(await ask({ do: 'steps', place: PLACE, moves })).toStrictEqual({ problem: { kind: 'earlier' } })
          const step = { place: PLACE, moves: { before: null, after: before } }
          expect(await ask({ do: 'take-back', step })).toStrictEqual({ problem: { kind: 'earlier' } })
          movesInGame(store, PLACE)?.choose({ way: 'still', speed: 'usual' })
          const late = { before: { way: 'bobs' }, after }
          expect(await ask({ do: 'steps', place: PLACE, moves: late })).toStrictEqual({
            problem: { kind: 'changed', names: [] },
          })
          expect(await ask({ do: 'steps', place: { ...PLACE, spriteIds: [228] }, moves })).toStrictEqual({
            problem: { kind: 'earlier' },
          })
          // Some tiles of it, another order, another width, or a tile of something else among them.
          const wrong = [
            { ...PLACE, spriteIds: [228] },
            { ...PLACE, spriteIds: [228, 292, 260] },
            { ...PLACE, columns: 3 },
            { ...PLACE, spriteIds: [228, 260, 203] },
          ]
          for (const place of wrong) {
            const deed = { do: 'steps', place, moves: { before: null, after } }
            expect(await ask(deed)).toStrictEqual({ problem: { kind: 'no-figure' } })
          }
          expect([now(), bench.kept.names()]).toStrictEqual([null, []])
          const paused = await openWithClock({ isPaused: true })
          expect((await paused.tick()).text.startsWith('The person has paused the assistant')).toBe(true)
          expect(paused.now()).toBe(null)
        },
        PATIENT,
      )

      await it('are no deed with a place or a movement there is not', async () => {
        const after = { steps: [{ id: 'picture', duration: 400 }] }
        const good = { do: 'steps', place: PLACE, moves: { before: null, after } } as const
        expect(readDeed(writtenDeed(good))).toStrictEqual(good)
        const back = { do: 'take-back', step: { place: PLACE, moves: good.moves } } as const
        expect(readDeed(writtenDeed(back))).toStrictEqual(back)
        const bad = [
          { place: { spriteSetId: 'village', spriteId: -1 } },
          { place: { spriteSetId: 'village', spriteIds: [], columns: 1 } },
          { place: { ...PLACE, columns: 0 } },
          { place: { ...PLACE, spriteSetId: '../x' } },
          { moves: { after } },
          { moves: { before: null, after: { frames: [{ spriteId: 1, duration: 9 }] } } },
          { moves: null },
        ].map((more) => readDeed(JSON.stringify({ ...good, ...more })))
        expect(bad).toStrictEqual(Array<null>(7).fill(null))
      })
    })
  })
}
