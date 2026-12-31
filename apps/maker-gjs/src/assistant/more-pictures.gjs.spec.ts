/** More pictures for a figure of a real game, and the way back. GJS only: the node target stubs `gi`. */
import { describe, expect, it, on } from '@gjsify/unit'
import { type Drawing, drawing, drawingOf, inOneLegend, mirrored, pictureOf } from '@pixelrpg/drawing'
import type { SpriteSetData } from '@pixelrpg/engine'

import { doForFigure, FigureDoor, readDeed, writtenDeed } from '../services/figure-door.ts'
import { writeJsonFile } from '../services/file-io.ts'
import { openNameOf } from '../services/game-holds.ts'
import { loadProjectAsAtlas } from '../services/project-loader.ts'
import { ProjectStore } from '../services/project-store.ts'
import { unnamedPictures } from '../services/sheet-file.ts'
import { benchAt, harvestCopy } from './bench.fixture.ts'
import { callTool } from './tool-list.ts'
import { cellOf, type SheetOfGame, type Workbench } from './workbench.ts'

const PATIENT = { timeout: 30_000 }
const BOY = 'people-flute-boy'
const COLOURS = { k: '#202c22', g: '#60b252', G: '#3a7e42', l: '#a0da74', y: '#f4cc5c', o: '#f8d0ac', n: '#c6823c' }
const FRONT = [
  '................',
  '................',
  '................',
  '....kkkkkkkk....',
  '...klllggggk....',
  '..kllgggggggk...',
  '.kggggggggggGGk.',
  '.kkkyyyyyyyykkk.',
  '.kokyooooooykok.',
  '.kokookookookok.',
  '.kokookookookok.',
  '.kggkooooookgGk.',
  '..kgggggggggGk..',
  '...kgggggggGk...',
  '...knnnnnnnnk...',
  '....kkk.kkk.....',
]
const SIDE = FRONT.map((row, y) => (y >= 8 && y <= 10 ? '.kokookoyyyyk...' : row))

const call = (bench: Workbench, tool: string, input: unknown) => callTool(bench, tool, input)
const boyOf = ({ store }: { store: ProjectStore }) =>
  store.resource?.spriteSets.get(BOY)?.data ?? ({ sprites: [] } as unknown as SpriteSetData)
const namesOf = ({ characterAnimations = [] }: SpriteSetData) => characterAnimations.map(({ id }) => id)

/** The boy with raised arms on a paper, from the front and from the side. */
async function withRaisedArms(bench: Workbench) {
  await call(bench, 'draw', {
    paper: 'raised',
    colours: COLOURS,
    views: { down: { rows: FRONT }, left: { rows: SIDE } },
  })
  return call(bench, 'make_set', { kind: 'carry', paper: 'raised', figure: BOY, name: 'carry' })
}
const keep = (bench: Workbench) => call(bench, 'keep_picture', { paper: 'carry', figure: BOY })
const undo = (bench: Workbench, name: string) => call(bench, 'keep_picture', { undo: name })

/** The game open in the app, and an assistant who gets to it only through the door. */
async function besideOpenApp({ isPaused = false } = {}) {
  const folder = harvestCopy()
  const path = `${folder}/game-project.json`
  const store = new ProjectStore()
  store.setProject(await loadProjectAsAtlas(path))
  const door = new FigureDoor({
    projectPath: () => path,
    isAssistantPaused: () => isPaused,
    do: (deed) => doForFigure(store, deed),
  })
  const names = { own: () => true, release: () => {}, isTakenByOther: (name: string) => name.endsWith('.Open') }
  const bench = await benchAt(folder, 'none', names, (_path, deed) => door.answer(writtenDeed(deed), openNameOf(path)))
  return { bench, store, door, path }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('raised arms for a figure of the game', async () => {
      await it(
        'takes a pose that is on a sheet as a side of a paper, in the letters of the others',
        async () => {
          const bench = await benchAt(harvestCopy())
          const pose = async (id: number) => drawingOf(cellOf((await bench.sheet('people-child')) as SheetOfGame, id))
          const first = { 'carry-down': { from: 'people-child#15' } }
          const begun = await call(bench, 'draw', { paper: 'poses', colours: { k: '#123456' }, views: first })
          expect(begun.isRefused ? begun.text : '').toBe('')
          const more = {
            'carry-up': { from: 'people-child#12', mirror: 'sideways' },
            'carry-left': { from: 'poses/carry-down' },
          }
          const { text, isRefused } = await call(bench, 'draw', { paper: 'poses', views: more })
          expect(isRefused ? text : '').toBe('')
          const views = bench.papers.find('poses')?.views ?? {}
          const same = (one: Drawing, other: Drawing) =>
            expect(pictureOf(one).data).toStrictEqual(pictureOf(other).data)
          same(views['carry-down'], await pose(15))
          same(views['carry-up'], mirrored(await pose(12)))
          same(views['carry-left'], await pose(15))
          expect(views['carry-up'].colours).toStrictEqual(views['carry-down'].colours)
          expect(views['carry-up'].colours.k).toBe('#123456')
          const again = await call(bench, 'draw', { paper: 'poses', views: first })
          expect(again.isRefused).toBe(true)
          expect(again.text).toContain('views.carry-down.from begins a new view, and this one is there.')
          const kept = await call(bench, 'keep_picture', { paper: 'poses', figure: BOY })
          expect(kept.isRefused ? kept.text : '').toBe('')
          expect(namesOf(boyOf(bench))).toContain('carry-up')
        },
        PATIENT,
      )

      await it(
        'come out on its own legs as the ones somebody drew by hand',
        async () => {
          const bench = await benchAt(harvestCopy())
          const child = (await bench.sheet('people-child')) as SheetOfGame
          const drawnFor = (id: string) => {
            const frames = child.data.characterAnimations?.find((one) => one.id === id)?.frames ?? []
            return frames.map(({ spriteId }) => drawingOf(cellOf(child, spriteId)))
          }
          const views = { up: drawnFor('carry-up')[0], left: drawnFor('carry-left')[0] }
          bench.papers.put(bench.papers.next({ name: 'raised', kind: 'picture', views }, null))
          await call(bench, 'make_set', { kind: 'carry', paper: 'raised', figure: 'people-child', name: 'carry' })
          const made = bench.papers.find('carry')?.views ?? {}
          for (const way of ['up', 'left']) {
            const [one, , other] = drawnFor(`carry-walk-${way}`)
            for (const [step, byHand] of [one, other].entries()) {
              const [mine, theirs] = inOneLegend([made[`carry-walk-${way}-${step + 1}`], byHand])
              expect(mine.rows).toStrictEqual(theirs.rows)
            }
          }
        },
        PATIENT,
      )

      await it('leave out a right side that is the left one in a mirror, and views that look as always', async () => {
        const bench = await benchAt(harvestCopy())
        await withRaisedArms(bench)
        const left = bench.papers.find('raised')?.views.left ?? drawing(['.'], {})
        await call(bench, 'draw', { paper: 'usual', from: `${BOY}/standing` })
        const { up } = bench.papers.find('usual')?.views ?? {}
        const views = { ...bench.papers.find('raised')?.views, right: mirrored(left), up }
        bench.papers.put(bench.papers.next({ name: 'raised', kind: 'picture', views }, bench.papers.find('raised')))
        const { text } = await call(bench, 'make_set', { kind: 'carry', paper: 'raised', figure: BOY, name: 'carry' })
        expect(Object.keys(bench.papers.find('carry')?.views ?? {})).toStrictEqual([
          ...['carry-down', 'carry-walk-down-1', 'carry-walk-down-2'],
          ...['carry-left', 'carry-walk-left-1', 'carry-walk-left-2'],
        ])
        expect(text.includes('The right side is the left one in a mirror.')).toBe(true)
        expect(text.includes('Not drawn: up.')).toBe(true)
        const high = ['................', '...k........k...', ...FRONT.slice(2)]
        await call(bench, 'draw', { paper: 'high', colours: COLOURS, views: { down: { rows: high } } })
        const over = { kind: 'carry', paper: 'high', figure: 'people-child', name: 'high-carry' }
        expect((await call(bench, 'make_set', over)).text.includes('carry-down begins 2 higher')).toBe(true)
        const same = { kind: 'carry', paper: 'usual', figure: BOY, name: 'usual-carry' }
        expect((await call(bench, 'make_set', same)).text.includes('shows nobody with raised arms')).toBe(true)
      })

      await it(
        'go behind the pictures that are there, and out again, and in once more',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const before = structuredClone(boyOf(bench))
          await withRaisedArms(bench)
          const kept = await keep(bench)
          expect(kept.text.split('\n')[0]).toBe(
            `New pictures for ${BOY}: carry-down, carry-walk-down, carry-left, carry-walk-left. ` +
              'Done as k1; {"undo": "k1"} takes it back.',
          )
          const after = boyOf(await benchAt(folder))
          expect(after.sprites.slice(0, before.sprites.length)).toStrictEqual(before.sprites)
          expect(after.characterAnimations?.slice(0, 8)).toStrictEqual(before.characterAnimations)
          const walk = after.characterAnimations?.find(({ id }) => id === 'carry-walk-down')?.frames
          expect(walk?.map(({ spriteId }) => spriteId)).toStrictEqual([13, 12, 14, 12])

          expect((await undo(bench, 'k1')).text.startsWith('Taken back: New pictures for')).toBe(true)
          const again = boyOf(await benchAt(folder))
          expect(again.sprites).toStrictEqual(before.sprites)
          expect(again.characterAnimations).toStrictEqual(before.characterAnimations)
          expect((await undo(bench, 'k2')).isRefused).toBe(false)
          expect(boyOf(await benchAt(folder)).characterAnimations).toStrictEqual(after.characterAnimations)
        },
        PATIENT,
      )

      await it(
        'go over no picture that is on the sheet without a number',
        async () => {
          const folder = harvestCopy()
          const file = `${folder}/spritesets/${BOY}.json`
          const bench = await benchAt(folder)
          const before = structuredClone(boyOf(bench))
          await withRaisedArms(bench)
          await keep(bench)
          // As a sheet from elsewhere: all is drawn, and only the first twelve are named.
          const { columns, rows } = boyOf(await benchAt(folder))
          writeJsonFile(file, { ...before, columns, rows })
          await keep(bench)
          expect(
            boyOf(await benchAt(folder))
              .sprites.slice(12)
              .map(({ id }) => id),
          ).toStrictEqual([18, 19, 20, 21, 22, 23])
          const huge = { ...before, columns: 1e9, rows: 1e9 }
          expect(unnamedPictures(new Uint8Array(), huge).size).toBe(0)
        },
        PATIENT,
      )

      await it('are refused where there are some, in another size, and under a name the game never shows', async () => {
        const bench = await benchAt(harvestCopy())
        await withRaisedArms(bench)
        await keep(bench)
        expect((await keep(bench)).text.includes('has pictures for carry-down, carry-walk-down')).toBe(true)
        const said = async (view: string, rows: string[]) => {
          const paper = `p-${view}`
          await call(bench, 'draw', { paper, colours: COLOURS, views: { [view]: { rows } } })
          return (await call(bench, 'keep_picture', { paper, figure: BOY })).text
        }
        expect(
          (await said('carry-up', [...FRONT, ...FRONT])).includes('are 16x16, and "p-carry-up/carry-up" is 16x32'),
        ).toBe(true)
        const strange = await said('arms-up', FRONT)
        expect(strange.includes('"arms-up"') && strange.includes('carry-walk-down')).toBe(true)
        const named = await call(bench, 'keep_picture', { paper: 'carry', name: 'Arms' })
        expect(named.text.startsWith('figure is missing')).toBe(true)
      })
    })

    await describe('raised arms while the game is open in the app', async () => {
      await it(
        'are there at once, and either of the two takes them back',
        async () => {
          const { bench, store } = await besideOpenApp()
          const before = namesOf(boyOf({ store }))
          await withRaisedArms(bench)
          expect((await keep(bench)).isRefused).toBe(false)
          expect(namesOf(boyOf({ store })).slice(before.length)).toStrictEqual([
            ...['carry-down', 'carry-walk-down', 'carry-left', 'carry-walk-left'],
          ])
          expect((await undo(bench, 'k1')).isRefused).toBe(false)
          expect(namesOf(boyOf({ store }))).toStrictEqual(before)
          expect((await undo(bench, 'k1')).text.startsWith('There is nothing to take back')).toBe(true)
        },
        PATIENT,
      )

      await it(
        'stay when the person drew on them or something shows them',
        async () => {
          const { bench, store } = await besideOpenApp()
          await withRaisedArms(bench)
          await keep(bench)
          const place = { spriteSetId: BOY, spriteId: 12 }
          const names = namesOf(boyOf({ store }))
          store.pictures.change(place, { cells: [[0, 0, '#d2504f']] })
          expect((await undo(bench, 'k1')).text.startsWith('The same was changed again since "k1": carry-down')).toBe(
            true,
          )
          store.pictures.undo(place)
          const looks = { type: 'visual', ...place }
          store.upsertEntity({ ...store.entities()[0], id: 'statue', name: 'Statue', components: [looks] }, 'cast')
          expect((await undo(bench, 'k1')).text.startsWith('The pictures are still needed by Statue.')).toBe(true)
          expect(namesOf(boyOf({ store }))).toStrictEqual(names)
        },
        PATIENT,
      )

      await it('are not taken from a paused assistant, for another game, or over what is there', async () => {
        const { bench, store } = await besideOpenApp({ isPaused: true })
        const before = namesOf(boyOf({ store }))
        await withRaisedArms(bench)
        expect((await keep(bench)).text.startsWith('The person has paused the assistant')).toBe(true)
        const { door, path } = await besideOpenApp()
        const deed = writtenDeed({ do: 'add', pictures: { spriteSetId: BOY, animations: [], pictures: [] } })
        expect(await door.answer(deed, 'org.pixelrpg.maker.Game.other.Open')).toStrictEqual({
          problem: { kind: 'closed' },
        })
        expect(await door.answer(deed, openNameOf(path))).toStrictEqual({ problem: { kind: 'size' } })
        const [idle] = boyOf({ store }).characterAnimations ?? []
        const own = { spriteSetId: BOY, before: [], after: [idle], added: [idle.frames[0].spriteId], looks: [''] }
        const made = writtenDeed({ do: 'take-back', step: own })
        expect(await door.answer(made, openNameOf(path))).toStrictEqual({ problem: { kind: 'earlier' } })
        const [walk] = boyOf({ store }).characterAnimations ?? []
        const step = { spriteSetId: BOY, before: [walk], after: [], added: [], looks: [] }
        expect(readDeed(writtenDeed({ do: 'take-back', step }))).toBeNull()
        expect(
          ['', '[]', '{"do":"add"}', '{"do":"add","pictures":{"spriteSetId":"../x"}}'].map(readDeed),
        ).toStrictEqual(Array<null>(4).fill(null))
        expect(namesOf(boyOf({ store }))).toStrictEqual(before)
      })
    })
  })
}
