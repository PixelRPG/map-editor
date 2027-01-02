/** Putting the hand and the head of a figure of a real game right, and the way back. GJS only: the node target stubs `gi`. */
import { describe, expect, it, on } from '@gjsify/unit'
import type { SheetPoints } from '@pixelrpg/engine'

import { readDeed, writtenDeed } from '../services/figure-door.ts'
import { openNameOf } from '../services/game-holds.ts'
import type { ProjectStore } from '../services/project-store.ts'
import { FolderDigest } from '../services/folder-digest.ts'
import { benchAt, besideOpenApp, harvestCopy } from './bench.fixture.ts'
import { callTool } from './tool-list.ts'
import type { Workbench } from './workbench.ts'

const PATIENT = { timeout: 30_000 }
const CHILD = 'people-child'

const keep = (bench: Workbench, input: object) => callTool(bench, 'keep_picture', input)
const put = (bench: Workbench, points: object) => keep(bench, { figure: CHILD, points })
const pointsOf = ({ store }: { store: ProjectStore }) => store.resource?.spriteSets.get(CHILD)?.data?.points
const setBy = (store: ProjectStore, points: SheetPoints | undefined) =>
  store.sheets.changePoints(CHILD, pointsOf({ store }), points)

/** Where the game guesses the hand to be from the front, and half the width of a picture. */
async function guessed(bench: Workbench) {
  const { text } = await callTool(bench, 'look_at_pictures', { pictures: [`${CHILD}/down`] })
  const [, row, column] = (/hand at row (\d+), column (\d+)/.exec(text) ?? []).map(Number)
  const middle = (bench.store.resource?.spriteSets.get(CHILD)?.data?.spriteWidth ?? 0) / 2
  const placeAt = (down: number, right: number) => `row ${row + down} column ${column + right}`
  return { row, column, middle, placeAt }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('the hand and the head of a figure of the game', async () => {
      await it(
        'are put right at once, only where they are named, and go back and forth by name',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder, 'full')
          const { row, column, middle, placeAt } = await guessed(bench)
          const first = await put(bench, { left: { head: 'row 4 column 5-10' } })
          expect(first.isRefused ? first.text : '').toBe('')
          const own = pointsOf(bench)
          expect(Object.keys(own ?? {})).toStrictEqual(['left'])

          const { text, pictures } = await put(bench, { down: { hand: placeAt(-2, 1) } })
          expect(text.startsWith(`Hand and head of ${CHILD}. Done as k2; {"undo": "k2"} takes it back.`)).toBe(true)
          expect(text).toContain(
            `down: hand at row ${row - 2}, column ${column + 1} (put right, the game guesses row ${row}, column ${column});`,
          )
          expect(text).toContain('(the guess of the game)')
          expect(text.includes('Somebody had put right before')).toBe(false)
          expect(pictures?.length).toBeGreaterThan(0)
          const both = { ...own, down: { hand: { x: column + 1 - middle, y: row - 1.5 } } }
          expect(pointsOf(bench)).toStrictEqual(both)
          // It is in the files, and no pixel is another one.
          expect(pointsOf(await benchAt(folder))).toStrictEqual(both)

          const back = await keep(bench, { undo: 'k2' })
          expect(pointsOf(bench)).toStrictEqual(own)
          const again = /Done as (k\d+)/.exec(back.text)?.[1]
          await keep(bench, { undo: again })
          expect(pointsOf(bench)).toStrictEqual(both)
        },
        PATIENT,
      )

      await it(
        'say what a person had put there, and bring it back',
        async () => {
          const bench = await benchAt(harvestCopy())
          const { row, column, middle, placeAt } = await guessed(bench)
          const own = { down: { hand: { x: column + 2 - middle, y: row - 2.5 }, head: { x: 0, y: 3 } } }
          await bench.game.change(async () => void setBy(bench.store, own))
          const { text } = await put(bench, { down: { hand: placeAt(0, 1) } })
          expect(text).toContain(
            `Somebody had put right before: down hand (row ${row - 3}, column ${column + 2}). The undo brings that back.`,
          )
          expect(pointsOf(bench)?.down?.head).toStrictEqual(own.down.head)
          await keep(bench, { undo: 'k1' })
          expect(pointsOf(bench)).toStrictEqual(own)
          // Given back to the game, it is the same with the way back.
          expect((await put(bench, { down: { hand: 'guess' } })).text).toContain('Somebody had put right before')
          expect(pointsOf(bench)).toStrictEqual({ down: { head: own.down.head } })
        },
        PATIENT,
      )

      await it(
        'ask to look again where nothing is drawn and where a hat sits low, and do it all the same',
        async () => {
          const bench = await benchAt(harvestCopy())
          const { placeAt } = await guessed(bench)
          const good = await put(bench, { down: { hand: placeAt(0, 1) } })
          expect(good.text.includes('Look again')).toBe(false)
          const { text, isRefused } = await put(bench, {
            down: { hand: 'row 0 column 0' },
            up: { head: 'row 12 column 5-10' },
          })
          expect(isRefused ?? false).toBe(false)
          expect(text).toContain('Look again: on down nothing is drawn where the hand is now.')
          expect(text).toMatch(/Look again: on up the head is \d+ rows below the top of the hair/)
          // Only of what this call names.
          expect((await put(bench, { left: { head: 'row 4 column 5-10' } })).text.includes('on down')).toBe(false)
        },
        PATIENT,
      )

      await it('are refused with the reason, and nothing was changed', async () => {
        const folder = harvestCopy()
        const bench = await benchAt(folder)
        const before = new FolderDigest().of(folder)
        const hand = { down: { hand: 'row 3 column 3' } }
        const refused = async (input: object) => {
          const { text, isRefused } = await keep(bench, input)
          expect(isRefused).toBe(true)
          return text
        }
        expect(await refused({ points: hand })).toContain('figure is missing')
        expect(await refused({ figure: 'nobody', points: hand })).toContain('there is no such figure')
        expect(await refused({ figure: CHILD, points: hand, paper: 'box' })).toContain('does not go with "points"')
        expect(await refused({ figure: CHILD, points: { down: { hand: 'guess' } } })).toContain('already')
        expect(await refused({ figure: CHILD, points: { down: { hand: 'row 99 column 3' } } })).toContain('outside')
        expect(new FolderDigest().of(folder)).toBe(before)
      })
    })

    await describe('the hand and the head while the game is open in the app', async () => {
      const PLACE = { down: { hand: 'row 9 column 4' } }

      await it(
        'are put right there with a message, and either of the two takes it back',
        async () => {
          const { bench, store, said } = await besideOpenApp()
          expect((await put(bench, PLACE)).isRefused ?? false).toBe(false)
          expect(Object.keys(pointsOf({ store }) ?? {})).toStrictEqual(['down'])
          expect(said.length).toBe(1)
          expect(said[0].words).toContain('An assistant changed “Hand and head” of “')
          said[0].undo?.()
          expect(pointsOf({ store })).toBe(undefined)
          expect((await keep(bench, { undo: 'k1' })).isRefused).toBe(true)
          await put(bench, PLACE)
          expect((await keep(bench, { undo: 'k2' })).isRefused ?? false).toBe(false)
          expect(pointsOf({ store })).toBe(undefined)
        },
        PATIENT,
      )

      await it(
        'stay where the person moved them since, but not for what they moved elsewhere',
        async () => {
          const { bench, store, said } = await besideOpenApp()
          await put(bench, PLACE)
          const since = { ...pointsOf({ store }), up: { hand: { x: 5, y: 9.5 } } }
          setBy(store, since)
          expect((await keep(bench, { undo: 'k1' })).isRefused ?? false).toBe(false)
          expect(pointsOf({ store })).toStrictEqual({ up: since.up })
          await put(bench, PLACE)
          const moved = { ...since, down: { hand: { x: 1, y: 9.5 } } }
          setBy(store, moved)
          expect((await keep(bench, { undo: 'k3' })).text).toContain('hand down')
          said.at(-1)?.undo?.()
          expect(said.at(-1)?.words).toBe('Hand or head was moved since, so it stays.')
          expect(pointsOf({ store })).toStrictEqual(moved)
        },
        PATIENT,
      )

      await it('are not put right for a paused assistant, nor taken back for who did not do it', async () => {
        const paused = await besideOpenApp({ isPaused: true })
        expect((await put(paused.bench, PLACE)).text.startsWith('The person has paused the assistant')).toBe(true)
        expect(pointsOf(paused)).toBe(undefined)
        const { door, path, store } = await besideOpenApp()
        const own = { down: { hand: { x: 1, y: 9.5 } } }
        setBy(store, own)
        const far = { down: { hand: { x: 999, y: 9.5 } } }
        const outside = writtenDeed({ do: 'points', spriteSetId: CHILD, points: far })
        expect(await door.answer(outside, openNameOf(path))).toStrictEqual({ problem: { kind: 'size' } })
        const points = { before: { down: { hand: null } }, after: own }
        const made = writtenDeed({ do: 'take-back', step: { spriteSetId: CHILD, points } })
        expect(await door.answer(made, openNameOf(path))).toStrictEqual({ problem: { kind: 'earlier' } })
        expect(pointsOf({ store })).toStrictEqual(own)
      })

      await it('are no deed with a side, a part or a number there is not', async () => {
        const deeds = [
          { spriteSetId: '../x', points: {} },
          { spriteSetId: CHILD, points: { front: { hand: null } } },
          { spriteSetId: CHILD, points: { down: { foot: null } } },
          { spriteSetId: CHILD, points: { down: { hand: { x: '1', y: 2 } } } },
          { spriteSetId: CHILD },
        ].map((deed) => readDeed(JSON.stringify({ do: 'points', ...deed })))
        expect(deeds).toStrictEqual(Array<null>(5).fill(null))
        const good = { do: 'points', spriteSetId: CHILD, points: { down: { hand: null } } } as const
        expect(readDeed(writtenDeed(good))).toStrictEqual(good)
      })
    })
  })
}
