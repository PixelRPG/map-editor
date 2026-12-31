/** A paper in the place of a picture of the game, on a copy of the harvest. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'

import { openNameOf } from '../services/game-holds.ts'
import { benchAt, fakeBus, harvestCopy } from './bench.fixture.ts'
import { callTool } from './tool-list.ts'
import type { Workbench } from './workbench.ts'

const PATIENT = { timeout: 60_000 }
/** Red all over, so nothing of the old picture is left. */
function red(size: string) {
  const [width, height] = size.split('x').map(Number)
  return { size, shapes: [{ colour: 'r', fill: `box row 0-${height - 1} column 0-${width - 1}` }] }
}
const RED = { r: '#d2504f' }
async function draw(bench: Workbench, step: object): Promise<void> {
  const { text, isRefused } = await callTool(bench, 'draw', { colours: RED, ...step })
  expect(isRefused ? text : '').toBe('')
}
const keep = (bench: Workbench, paper: string, instead_of: string) =>
  callTool(bench, 'keep_picture', { paper, instead_of })
const undo = (bench: Workbench, name: string) => callTool(bench, 'keep_picture', { undo: name })
const seenIn = async (folder: string, picture: string) =>
  (await callTool(await benchAt(folder), 'look_at_pictures', { pictures: [picture] })).text
const listOf = (folder: string) => GLib.file_get_contents(`${folder}/spritesets/garden.json`)[1].toString()

export default async () => {
  await on('Gjs', async () => {
    await describe('keep_picture instead of another one', async () => {
      await it(
        'changes a picture of several tiles where it is, says who shows it, and gives the old one back',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const [tree, list] = [await seenIn(folder, 'garden:Tree'), listOf(folder)]
          const [, name, size] = /(garden#\d+), (\d+x\d+)/.exec(tree) ?? []
          await draw(bench, { paper: 'red', ...red(size) })
          const { text, isRefused } = await keep(bench, 'red', 'garden:Tree')
          expect(isRefused ? text : '').toBe('')
          expect(text).toMatch(/^"garden#\d+" looks as on the paper "red", seen \d+ times on \d maps\. Done as k1; /)
          const now = await seenIn(folder, name)
          expect(now).not.toBe(tree)
          expect(now).toContain('#d2504f')
          // Its number, its name and its walls are as they were, and so is every map.
          expect(listOf(folder)).toBe(list)
          expect((await undo(bench, 'k1')).text.startsWith('Taken back: ')).toBe(true)
          expect(await seenIn(folder, name)).toBe(tree)
          await undo(bench, 'k2')
          expect(await seenIn(folder, name)).toBe(now)
        },
        PATIENT,
      )

      await it(
        'leaves alone what somebody drew there since',
        async () => {
          const bench = await benchAt(harvestCopy())
          await draw(bench, { paper: 'red', ...red('16x16') })
          await keep(bench, 'red', 'garden#188')
          await draw(bench, { paper: 'red', colours: { a: '#2b2438' }, dots: { a: 'row 3 column 3' } })
          expect((await keep(bench, 'red', 'garden#188')).isRefused).toBe(false)
          const late = await undo(bench, 'k1')
          expect(late.isRefused).toBe(true)
          expect(late.text).toContain('"garden#188" was drawn on again since "k1"')
          expect((await undo(bench, 'k2')).isRefused).toBe(false)
          expect((await undo(bench, 'k1')).isRefused).toBe(false)
        },
        PATIENT,
      )

      await it('says what does not fit, and keeps nothing then', async () => {
        const folder = harvestCopy()
        const bench = await benchAt(folder)
        await draw(bench, { paper: 'red', ...red('16x16') })
        await draw(bench, { paper: 'both', views: { down: red('16x16'), up: red('16x16') } })
        await draw(bench, { paper: 'same', from: 'garden#188' })
        const why = async (paper: string, old: string) => (await keep(bench, paper, old)).text.split('\n')[0]
        expect(await why('red', 'garden:Tree')).toMatch(
          /is \d+x\d+, and the paper "red" is 16x16\. Begin one with draw/,
        )
        expect(await why('both', 'garden#188')).toContain('"both" is 2 views: down, up')
        expect(await why('red', 'people-child#3')).toContain('one step of a figure')
        expect(await why('red', 'both/up')).toContain('on no sheet of the game')
        expect(await why('same', 'garden#188')).toBe('"garden#188" looks like that already.')
        const more = { paper: 'red', instead_of: 'garden#188', name: 'Red' }
        expect((await callTool(bench, 'keep_picture', more)).text).toContain('name does not go with "instead_of"')
        expect((await undo(bench, 'k1')).text).toContain('There are: none yet, "keep_picture"')
      })

      await it('waits until the game is closed in the app, also to take it back', async () => {
        const [folder, program] = [harvestCopy(), fakeBus()]
        const bench = await benchAt(folder, 'none', program())
        await draw(bench, { paper: 'red', ...red('16x16') })
        await keep(bench, 'red', 'garden#188')
        program().own(openNameOf(`${folder}/game-project.json`) as string)
        for (const { text, isRefused } of [await keep(bench, 'red', 'garden#189'), await undo(bench, 'k1')]) {
          expect(isRefused).toBe(true)
          expect(text).toContain('The game is open in the maker on this computer')
        }
      })
    })
  })
}
