/**
 * The drawing tools as an assistant calls them, on a real game on the disk. GJS
 * only: the node target stubs `gi`.
 */
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'

import { FolderDigest } from '../services/folder-digest.ts'
import { benchAt, harvestCopy, templateCopy } from './bench.fixture.ts'
import { toolServer } from './mcp-server.ts'
import { whatIsOn } from './picture-names.ts'
import { callTool, TOOLS } from './tool-list.ts'
import type { Workbench } from './workbench.ts'

const COLOURS = { o: '#2b2438', g: '#6d6a86', y: '#ffd24a', w: '#f6f2f4' }
const FACE = [
  '........ ........',
  ...Array<string>(2).fill('...ooooo ooooo...'),
  ...Array<string>(10).fill('...ogggg ggggo...'),
  '...ooooo ooooo...',
  '...oo... ...oo...',
  '...oo... ...oo...',
]
const withRow = (row: number, text: string) => FACE.map((line, i) => (i === row ? text : line))
/** A figure as a box on two legs: from the front it has eyes, from the side one. */
const FIGURE = {
  paper: 'box',
  colours: COLOURS,
  views: {
    down: { rows: withRow(5, '...oggyg gyggo...') },
    up: { rows: FACE },
    left: { rows: withRow(5, '...oyggg ggggo...') },
  },
}

const textOf = async (bench: Workbench, tool: string, input: unknown) => (await callTool(bench, tool, input)).text
const hasFile = (path: string) => GLib.file_test(path, GLib.FileTest.EXISTS)

export default async () => {
  await on('Gjs', async () => {
    await describe('the drawing tools of the assistant', async () => {
      await it('tell the same with pictures and without, and send none to who cannot see', async () => {
        const [blind, seeing] = [await benchAt(harvestCopy()), await benchAt(harvestCopy(), 'full')]
        for (const [tool, input] of [
          ['look_at_pictures', {}],
          ['look_at_pictures', { pictures: ['people-child/standing'] }],
          ['look_at_pictures', { words: ['table'] }],
          ['draw', FIGURE],
          ['make_set', { kind: 'walk', paper: 'box', name: 'box-walk' }],
        ] as const) {
          const [words, both] = [await callTool(blind, tool, input), await callTool(seeing, tool, input)]
          expect(words.isRefused).toBe(false)
          expect(words.text).toBe(both.text)
          expect(words.pictures ?? []).toStrictEqual([])
          if (Object.keys(input).length > 0) expect(both.pictures?.length).toBeGreaterThan(0)
        }
      })

      await it('count the pictures without a name of a large sheet, and write out those of a small one', async () => {
        const sprites = (...ids: number[]) => ids.map((id) => ({ id, row: 0, col: id }))
        const on = (...ids: number[]) =>
          whatIsOn({
            id: 'attic',
            data: { sprites: [{ id: 0, name: 'Tree', row: 0, col: 0 }, ...sprites(...ids)] } as never,
          })
        expect(on(1, 2, 3, 7)).toBe('On attic are: Tree 0; without a name 1-3, 7.')
        expect(on(1, 3, 5, 7, 9, 12, 13)).toBe('On attic are: Tree 0; without a name 7 between 1 and 13.')
        const data = {
          sprites: [
            { id: 4, tags: ['ladder'] },
            { id: 5, tags: ['ladder'] },
            { id: 8, tags: ['rock', 'water'] },
            { id: 9 },
          ],
        }
        expect(whatIsOn({ id: 'attic', data: data as never })).toBe(
          'On attic are: without a name, by the words of the sheet, each to take as "attic#4": ladder 4-5, rock/water 8; without a name 9.',
        )
        const chest = whatIsOn({ id: 'chest', data: { sprites: [] } as never })
        expect(chest).toBe('chest has no pictures.')
      })

      await it('show it on a map of the game, and say what is near', async () => {
        const bench = await benchAt(harvestCopy(), 'full')
        const { text, pictures = [] } = await callTool(bench, 'draw', { ...FIGURE, on_map: ['village', 10, 12] })
        expect(text.includes('On village at 10,12. Near it: ')).toBe(true)
        // The grid, the look beside the hero, the map.
        expect(pictures.length).toBe(3)
        const { isRefused } = await callTool(bench, 'draw', { ...FIGURE, on_map: ['village'] })
        expect(isRefused).toBe(true)
      })

      await it('send one small picture to who wants small ones', async () => {
        const { pictures = [] } = await callTool(await benchAt(harvestCopy(), 'small'), 'draw', FIGURE)
        expect(pictures.length).toBe(1)
        expect(pictures[0].width <= 512).toBe(true)
      })

      await it('give a letter one colour in all views, also when a later one adds a colour', async () => {
        const bench = await benchAt(harvestCopy())
        await callTool(bench, 'draw', FIGURE)
        const text = await textOf(bench, 'draw', {
          paper: 'box',
          views: { up: { shapes: [{ colour: 'red 3', fill: 'dots row 7 column 6-9' }] } },
        })
        expect(text.startsWith('Paper "box", revision 2')).toBe(true)
        const { down, up } = bench.papers.find('box')?.views ?? {}
        expect(down.colours).toStrictEqual(up.colours)
        expect(Object.keys(up.colours).length).toBe(5)
        expect(down.rows[5]).toBe('...oggyggyggo...')
        expect(await textOf(bench, 'draw', { paper: 'box', views: { up: { colours: { a: '#fff' } } } })).toBe(
          'views.up.colours is in the wrong place: a letter is the same colour in all views. ' +
            'Write colours beside "views".\nNothing was changed.',
        )
      })

      await it('take rows as they were read, and refuse one that slipped', async () => {
        const bench = await benchAt(harvestCopy())
        const text = await textOf(bench, 'draw', { paper: 'one', colours: COLOURS, rows: FACE })
        const rows = text.split('\n').filter((line) => /^ *\d+\| /.test(line))
        expect(rows.length).toBe(16)
        const again = await callTool(bench, 'draw', { paper: 'two', colours: COLOURS, rows })
        expect(again.isRefused).toBe(false)
        expect(bench.papers.find('two')?.views).toStrictEqual(bench.papers.find('one')?.views)
        expect(await textOf(bench, 'draw', { paper: 'two', set_rows: { 4: rows[5] } })).toBe(
          `This is row 4, but 5| stands in front of it: ${rows[5].trim()}\nNothing was changed.`,
        )
      })

      await it('take the size of a new picture from its rows, if those fill whole tiles', async () => {
        const bench = await benchAt(harvestCopy())
        const post = Array<string>(32).fill('.....ooo ooo.....')
        const draw = (paper: string, rows: readonly string[]) =>
          textOf(bench, 'draw', { paper, colours: COLOURS, rows })
        expect(await draw('post', post)).toContain('post, 16x32')
        expect(await draw('short', post.with(3, '.....ooo ooo....'))).toContain(
          'Row 3 has 15 letters, not 16 (1 too few)',
        )
        expect(await draw('tall', [...FACE, FACE[0]])).toContain('17 rows, not 16')
        expect(await draw('none', [])).toContain('at least one row')
      })

      await it('tell only the hints the last step brought', async () => {
        const bench = await benchAt(harvestCopy())
        await callTool(bench, 'draw', { paper: 'one', colours: COLOURS, rows: FACE })
        const speck = await textOf(bench, 'draw', { paper: 'one', dots: { w: 'row 6 column 6' } })
        expect(speck.includes('1 pixel all alone among others: row 6, column 6.')).toBe(true)
        const next = await textOf(bench, 'draw', { paper: 'one', dots: { y: 'row 9 column 8' } })
        expect(next.includes('1 pixel all alone among others: row 9, column 8.')).toBe(true)
        expect(next.includes('row 6, column 6')).toBe(false)
        expect(next.includes('look_at_pictures tells all hints there are.')).toBe(true)
        const all = await textOf(bench, 'look_at_pictures', { pictures: ['one'] })
        expect(all.includes('row 6, column 6; row 9, column 8')).toBe(true)
      })

      await it('show what lies underneath, and warn of a colour that vanishes on it', async () => {
        const bench = await benchAt(harvestCopy())
        await callTool(bench, 'draw', FIGURE)
        const text = await textOf(bench, 'draw', {
          paper: 'belt',
          under: 'box',
          colours: { a: '#716e8a' },
          views: { down: { dots: { a: 'row 8 column 4-11' } }, left: { dots: { a: 'row 8 column 4-11' } } },
        })
        expect(text.includes(' 8| ...,aaaa aaaa,...   ...ogggg ggggo...')).toBe(true)
        expect(text.includes('a is hard to see on what lies underneath: row 8, column 5')).toBe(true)
        // Its own side lies below each view: the eye of the left one is at the edge.
        expect(text.includes(' 5| ...,,,,, ,,,,,...   ...oyggg ggggo...')).toBe(true)
      })

      await it('say where the game sees head, hand and feet of a figure, also of one underneath', async () => {
        const bench = await benchAt(harvestCopy())
        const text = await textOf(bench, 'draw', FIGURE)
        const lines = text.split('\n').filter((line) => line.startsWith('As a figure'))
        expect(lines).toStrictEqual([
          'As a figure: head from row 1, column 3-12; hand at row 12, column 3; feet on row 15.',
          'As a figure: head from row 1, column 3-12; hand at row 12, column 12, behind the body; feet on row 15.',
          'As a figure: head from row 1, column 3-12; hand at row 12, column 3; feet on row 15.',
        ])
        const hat = await textOf(bench, 'draw', {
          paper: 'hat',
          under: 'box',
          colours: COLOURS,
          views: { up: { dots: { w: 'row 1 column 5-9' } } },
        })
        expect(
          hat.includes('As a figure underneath: head from row 1, column 3-12; hand at row 12, column 12, behind'),
        ).toBe(true)
        expect(
          (await textOf(bench, 'draw', { paper: 'cup', colours: COLOURS, rows: FACE })).includes('As a figure'),
        ).toBe(false)
      })

      await it('put right where the hand and the head of a new figure are, up to the game', async () => {
        const bench = await benchAt(harvestCopy())
        await callTool(bench, 'draw', FIGURE)
        const points = { down: { hand: 'row 9 column 2', head: 'row 3 column 5-10' }, left: { hand: 'row 8 column 1' } }
        const text = await textOf(bench, 'draw', { paper: 'box', points })
        expect(text).toContain(
          'As a figure: head from row 3, column 3-12 (put right, the game guesses row 1, column 3-12); ' +
            'hand at row 9, column 2 (put right, the game guesses row 12, column 3); feet on row 15.',
        )
        // The side nobody said anything about.
        expect(text).toContain('As a figure: head from row 1, column 3-12; hand at row 12, column 12, behind the body;')
        const set = { down: { hand: { x: -6, y: 9.5 }, head: { x: 0, y: 3 } }, left: { hand: { x: -7, y: 8.5 } } }
        expect(bench.papers.find('box')?.points).toStrictEqual(set)

        await callTool(bench, 'make_set', { kind: 'walk', paper: 'box', name: 'box-walk' })
        const back = await textOf(bench, 'draw', { paper: 'box-walk', points: { down: { head: 'guess' } } })
        expect(back).toContain('box-walk/down-0, 16x16')
        expect(back.includes('down-1')).toBe(false)
        expect(back).toContain('head from row 1, column 3-12; hand at row 9, column 2 (put right,')
        const kept = await textOf(bench, 'keep_picture', { paper: 'box-walk', name: 'Box' })
        expect(kept).toContain('sheet box-walk')
        const data = bench.store.resource?.spriteSets.get('box-walk')?.data
        expect(data?.points).toStrictEqual({ down: { hand: set.down.hand }, left: set.left })
        // A new figure drawn on this one has its hand in the same place.
        await callTool(bench, 'draw', { paper: 'second', from: 'box-walk/standing' })
        expect(bench.papers.find('second')?.points).toStrictEqual(data?.points)
        const plain = await textOf(bench, 'keep_picture', { paper: 'box', name: 'Three boxes' })
        expect(plain).toContain('Where its hand and head are is not kept')
      })

      await it('take back where a hand is with the step that said it', async () => {
        const bench = await benchAt(harvestCopy())
        await callTool(bench, 'draw', FIGURE)
        await callTool(bench, 'draw', { paper: 'box', points: { down: { hand: 'row 9 column 2' } } })
        await callTool(bench, 'draw', { paper: 'box', points: { down: { hand: 'row 8 column 2' } } })
        expect(await textOf(bench, 'draw', { paper: 'box', undo: 1 })).toContain('hand at row 9, column 2 (put right')
        await callTool(bench, 'draw', { paper: 'box', undo: 1 })
        expect(bench.papers.find('box')?.points).toBe(undefined)
      })

      await it('go back on a paper from before there were such places', async () => {
        const folder = harvestCopy()
        const bench = await benchAt(folder)
        await callTool(bench, 'draw', FIGURE)
        await callTool(bench, 'draw', { paper: 'box', views: { down: { dots: { w: 'row 6 column 6' } } } })
        const path = `${folder}/papers/box.json`
        const paper = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1]))
        const [{ views }] = paper.before
        GLib.file_set_contents(path, JSON.stringify({ ...paper, before: [views] }))
        await callTool(bench, 'draw', { paper: 'box', undo: 1 })
        expect(bench.papers.find('box')?.views).toStrictEqual(views)
      })

      await it('only try it on a figure that is there, and say what puts it into the game', async () => {
        const folder = harvestCopy()
        const bench = await benchAt(folder, 'full')
        const before = new FolderDigest().of(folder)
        const child = { pictures: ['people-child/standing'] }
        const { text: now } = await callTool(bench, 'look_at_pictures', child)
        const [, row, column] = (/hand at row (\d+), column (\d+);/.exec(now) ?? []).map(Number)
        const points = { down: { hand: `row ${row - 2} column ${column + 1}` } }
        const { text, pictures } = await callTool(bench, 'look_at_pictures', { ...child, points })
        const call = JSON.stringify({ figure: 'people-child', points })
        expect(text).toContain(`Only tried, nothing was changed. keep_picture ${call} puts it into the game.`)
        expect(text).toContain(`hand at row ${row - 2}, column ${column + 1} (put right, the game guesses row ${row},`)
        expect(pictures?.length).toBe(2)
        const same = { down: { hand: 'guess' } }
        expect(await textOf(bench, 'look_at_pictures', { ...child, points: same })).toContain('where they are already.')
        expect(new FolderDigest().of(folder)).toBe(before)
      })

      await it('tell what somebody put right on a sheet, also for a side that is a mirror', async () => {
        const folder = harvestCopy()
        const path = `${folder}/spritesets/people-child.json`
        const sheet = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1]))
        const left = (id: string) => sheet.characterAnimations.find((one: { id: string }) => one.id === `${id}-left`)
        sheet.characterAnimations = sheet.characterAnimations.map((one: { id: string }) => {
          const [state, way] = one.id.split('-')
          const frames = left(state).frames.map((frame: object) => ({ ...frame, mirrored: true }))
          return way === 'right' ? { ...one, frames } : one
        })
        sheet.points = { left: { hand: { x: -4, y: 10.5 } } }
        GLib.file_set_contents(path, JSON.stringify(sheet))
        const bench = await benchAt(folder)
        const text = await textOf(bench, 'look_at_pictures', { pictures: ['people-child/standing'] })
        const right = { right: { hand: 'row 9 column 9' } }
        const { text: refused } = await callTool(bench, 'keep_picture', { figure: 'people-child', points: right })
        expect(refused).toContain('has "right", which is left in a mirror. Say it of left.')
        const middle = sheet.spriteWidth / 2
        expect(text).toContain(`hand at row 10, column ${middle - 4} (put right`)
        expect(text).toContain(`hand at row 10, column ${middle + 3} (put right`)
      })

      await it('refuse a place that is none', async () => {
        const bench = await benchAt(harvestCopy())
        await callTool(bench, 'draw', FIGURE)
        const refused = async (points: unknown, tool = 'draw', more: object = { paper: 'box' }) => {
          const { text, isRefused } = await callTool(bench, tool, { ...more, points })
          expect(isRefused).toBe(true)
          return text
        }
        expect(await refused({ right: { hand: 'row 1 column 1' } })).toContain(
          'has "right". There are: down, up, left.',
        )
        expect(await refused({ down: { hand: 'row 9 column 16' } })).toContain(
          'points.down.hand is outside of the picture: it has the rows 0-15 and the columns 0-15.',
        )
        expect(await refused({ down: { hand: 'row 9 column 2-3' } })).toContain('has to be one pixel')
        expect(await refused({ down: { head: 'row 2-3 column 4' } })).toContain(
          'points.down.head has to be "row 1 column 4-11" or "guess", not "row 2-3 column 4".',
        )
        expect(await refused({ down: {} })).toContain('points.down has to name hand or head.')
        expect(await refused({ down: { feet: 'row 2 column 4' } })).toContain('There is no "points.down.feet".')
        const look = 'look_at_pictures'
        expect(await refused({ down: { hand: 'guess' } }, look, {})).toContain('needs "pictures"')
        expect(await refused({ down: { hand: 'guess' } }, look, { pictures: ['box'] })).toContain('set with draw')
        await callTool(bench, 'draw', { paper: 'belt', under: 'box', views: { down: { size: '16x16' } } })
        expect(await refused({ down: { hand: 'guess' } }, 'draw', { paper: 'belt' })).toContain(
          'this paper lies on box',
        )
        expect(
          await refused({ down: { hand: 'guess' } }, 'draw', { paper: 'dot', rows: FACE, colours: COLOURS }),
        ).toContain('is for a figure')
      })

      await it('store nothing of a step that is refused', async () => {
        const bench = await benchAt(harvestCopy())
        for (const input of [
          { paper: 'x', rows: ['..'] },
          { paper: 'x', shapes: [{ material: 'green', body: 'oval row 0-99999999 column 0-9' }] },
          { paper: 'x', on_map: ['nowhere', 1, 1] },
          { paper: 'x', under: 'nobody' },
          { paper: 'x', size: '32x32', under: 'people-child' },
          { paper: 'x', rwos: [] },
          { paper: 'x', dots: { a: 'row 1 column 1' } },
        ]) {
          const { isRefused, text } = await callTool(bench, 'draw', input)
          expect(isRefused).toBe(true)
          expect(text.endsWith('Nothing was changed.')).toBe(true)
        }
        expect(bench.papers.names()).toStrictEqual([])
      })

      await it('take steps back, and refuse a step on a state somebody has changed since', async () => {
        const bench = await benchAt(harvestCopy())
        await callTool(bench, 'draw', { paper: 'one', colours: COLOURS, rows: FACE })
        await callTool(bench, 'draw', { paper: 'one', revision: 1, mirror: 'upside-down' })
        expect((await callTool(bench, 'draw', { paper: 'one', revision: 1, turn: 1 })).isRefused).toBe(true)
        await callTool(bench, 'draw', { paper: 'one', undo: 1 })
        const { revision, views } = bench.papers.find('one') ?? {}
        expect(revision).toBe(3)
        expect(views?.picture.rows).toStrictEqual(FACE.map((row) => row.replace(' ', '')))
        expect((await callTool(bench, 'draw', { paper: 'one', undo: 5 })).isRefused).toBe(true)
      })
    })

    await describe('a paper that is kept', async () => {
      await it('makes a figure of a walk, with the steps it had on the paper', async () => {
        const folder = harvestCopy()
        const bench = await benchAt(folder)
        await callTool(bench, 'draw', FIGURE)
        const steps = await textOf(bench, 'make_set', { kind: 'walk', paper: 'box', name: 'box-walk' })
        expect(steps.includes('box-walk/up-1 is box-walk/up-0 moved 1 up, and then differs in')).toBe(true)
        expect((await callTool(bench, 'keep_picture', { paper: 'box-walk', name: 'Box' })).isRefused).toBe(false)
        const again = await benchAt(folder)
        const sheet = await again.sheet('box-walk')
        expect(sheet?.data.kind).toBe('character')
        expect(sheet?.data.characterAnimations?.map(({ id }) => id).length).toBe(8)
        const left = await textOf(again, 'look_at_pictures', { pictures: ['box-walk/standing'] })
        expect(left.includes('box-walk/right, 16x16')).toBe(true)
      })

      await it('makes a brush of a ground', async () => {
        const folder = harvestCopy()
        const bench = await benchAt(folder)
        const full = (size: number) => ({
          size: `${size}x${size}`,
          shapes: [{ colour: 'red 3', fill: 'box row 0-31 column 0-31' }],
        })
        const { isRefused } = await callTool(bench, 'draw', {
          paper: 'carpet',
          views: {
            inside: { shapes: [{ colour: 'red 3', fill: 'box row 0-15 column 0-15' }] },
            patch: { ...full(32), shapes: [{ colour: 'red 3', fill: 'box row 2-29 column 2-29' }] },
          },
        })
        expect(isRefused).toBe(false)
        await callTool(bench, 'make_set', { kind: 'ground', paper: 'carpet', name: 'red-carpet' })
        const kept = await textOf(bench, 'keep_picture', { paper: 'red-carpet', name: 'Red carpet' })
        expect(kept).toContain('to paint it say "own-grounds:Red carpet"')
        // The next one lies below it, and a name is there once.
        await callTool(bench, 'keep_picture', { paper: 'red-carpet', name: 'Red carpet', solid: true })
        const {
          terrains = [],
          columns,
          sprites = [],
        } = (await (await benchAt(folder)).sheet('own-grounds'))?.data ?? {}
        expect(columns).toBe(8)
        expect(terrains.map(({ name, overlay }) => [name, overlay])).toStrictEqual([
          ['Red carpet', true],
          ['Red carpet 2', true],
        ])
        expect(sprites.filter(({ solid }) => solid).length).toBe(47)
      })

      await it('makes a brush of one tile and the name of an edge', async () => {
        const folder = harvestCopy()
        const bench = await benchAt(folder)
        const shapes = [{ colour: 'red 3', fill: 'box row 0-15 column 0-15' }]
        await callTool(bench, 'draw', { paper: 'lava', views: { inside: { shapes } } })
        const ask = { kind: 'ground', paper: 'lava', name: 'hot' }
        const bare = await callTool(bench, 'make_set', ask)
        expect([bare.isRefused, bare.text.includes('Add an "edge"')]).toStrictEqual([true, true])
        const made = await callTool(bench, 'make_set', { ...ask, edge: 'stones' })
        expect([made.isRefused, made.text.includes('47 pieces on 128x96 pixels')]).toStrictEqual([false, true])
        await callTool(bench, 'keep_picture', { paper: 'hot', name: 'Lava' })
        const { terrains = [] } = (await (await benchAt(folder)).sheet('own-grounds'))?.data ?? {}
        expect([terrains[0].name, terrains[0].overlay, Object.keys(terrains[0].tiles).length]).toStrictEqual([
          'Lava',
          true,
          47,
        ])
        const walk = await callTool(bench, 'make_set', { ...ask, kind: 'walk', name: 'feet', edge: 'line' })
        expect(walk.text).toContain('is for "ground"')
      })

      await it('tells the large pictures of a sheet by name, and their tiles nowhere else', async () => {
        const starter = await textOf(await benchAt(templateCopy('blank-starter')), 'look_at_pictures', {
          sheet: 'roguelike',
        })
        const [, there, buildings, colours, large] = starter.split('\n')
        expect(buildings).toContain(
          'Gable house from 4x5, grows by 2 wider or 1 taller, with a door (wall in sand, grey, light blue or brown; roof in ',
        )
        expect(colours).toContain('How their colours look')
        expect(large).toContain('#583 Tree 1x2, #584 Autumn tree 1x2, ')
        expect(large).toContain(', #1210 Beige pointed roof 2x3, ')
        // One tile high, it is no large one.
        expect(there).toContain('; Tree 526-531')
        expect(there).not.toContain('Autumn tree')
        const garden = await textOf(await benchAt(harvestCopy()), 'look_at_pictures', { sheet: 'garden' })
        expect(garden).toMatch(/ Red house from 6x6 \(#\d+\), grows by 2 wider[,.;]/)
      })

      await it('is painted as a whole where it lies over several tiles', async () => {
        const folder = harvestCopy()
        const bench = await benchAt(folder)
        await callTool(bench, 'draw', {
          paper: 'fir',
          size: '32x48',
          shapes: [{ material: 'green', body: 'oval row 2-46 column 2-29' }],
        })
        const kept = await textOf(bench, 'keep_picture', { paper: 'fir', name: 'Fir', solid: true })
        expect(kept).toContain('"Fir" is in the game, as own-pieces#0. To paint it say "own-pieces:Fir": "garden" has')
        expect(kept).toContain(' One paints it on a map as a whole, 2x3 tiles.')
        const again = await benchAt(folder)
        const { pieces = [], sprites = [] } = (await again.sheet('own-pieces'))?.data ?? {}
        expect(pieces.map(({ columns, rows }) => [columns, rows])).toStrictEqual([[2, 3]])
        expect(sprites.every(({ name }) => name === 'Fir')).toBe(true)
        // One walks behind its crown, and into its trunk.
        expect(sprites.map(({ row, solid }) => [row, solid ?? false])).toStrictEqual(
          sprites.map(({ row }) => [row, row >= (pieces?.[0].above ?? 0)]),
        )
        expect((await textOf(again, 'look_at_pictures', { pictures: ['own-pieces#0'] })).includes('#0, 32x48')).toBe(
          true,
        )

        // The next one goes beside it, and no sheet is made for it.
        const sheets = again.store.resource?.spriteSets.size
        await callTool(again, 'draw', {
          paper: 'post',
          size: '16x32',
          shapes: [{ colour: 'red 3', fill: 'box row 0-31 column 0-15' }],
        })
        expect(await textOf(again, 'keep_picture', { paper: 'post', name: 'Post' })).toContain('as own-pieces#2. One')
        expect(again.store.resource?.spriteSets.size).toBe(sheets)
      })

      await it('is in the way only on the tiles one names: the pillars of an arch', async () => {
        const folder = harvestCopy()
        const bench = await benchAt(folder)
        const arch = { paper: 'arch', size: '48x48', shapes: [{ colour: 'grey 3', fill: 'box row 0-47 column 0-47' }] }
        await callTool(bench, 'draw', arch)
        const keep = (solid: unknown) => textOf(bench, 'keep_picture', { paper: 'arch', name: 'Arch', solid })
        expect(await keep('row 0 column 1')).toContain('row 0 is above the hero, who walks behind there')
        expect(await keep('row 2 column 0 3')).toContain('names row 2 column 3, and this picture has rows 0 to 2 and')
        await keep('row 1 column 0 row 2 column 0 2')
        const sprites = (await (await benchAt(folder)).sheet('own-pieces'))?.data?.sprites ?? []
        expect(sprites.flatMap(({ col, row, solid }) => (solid ? [[row, col]] : []))).toStrictEqual([
          [1, 0],
          [2, 0],
          [2, 2],
        ])
      })

      await it('is named in the credits once, without a licence, where the sheet does not say who made it', async () => {
        const folder = harvestCopy()
        const bench = await benchAt(folder)
        await callTool(bench, 'draw', { paper: 'cup', colours: COLOURS, rows: FACE })
        const before = bench.store.credits()
        const keep = (more: object) => textOf(bench, 'keep_picture', { paper: 'cup', name: 'Cup', ...more })
        expect((await keep({ sheet: 'garden' })).includes('credits')).toBe(false)
        expect(bench.store.credits()).toStrictEqual(before)
        expect(await keep({})).toContain('no licence: none is written down')
        expect((await keep({})).includes('credits')).toBe(false)
        const after = (await benchAt(folder)).store.credits()
        expect(after.slice(0, -1)).toStrictEqual(before)
        // Its words are in the language of the app.
        const { name = '', ...line } = after.at(-1) ?? {}
        expect(line).toStrictEqual({ id: 'drawn-with-ai', role: 'art' })
        expect(/\b(AI|KI)\b/.test(name)).toBe(true)
        // Deleted by the person, it stays away, also from another sheet and after the game was opened anew.
        const later = await benchAt(folder)
        await later.game.change(async () => later.store.setCredits(before))
        await callTool(later, 'draw', {
          paper: 'wall',
          size: '32x32',
          shapes: [{ colour: 'grey 3', fill: 'box row 0-31 column 0-31' }],
        })
        expect((await textOf(later, 'keep_picture', { paper: 'wall', name: 'Wall' })).includes('credits')).toBe(false)
        expect((await benchAt(folder)).store.credits()).toStrictEqual(before)
      })

      await it('goes as a whole on a sheet that is there, beside the one before if there is room', async () => {
        const folder = harvestCopy()
        const bench = await benchAt(folder)
        const fir = (paper: string, size: string) =>
          callTool(bench, 'draw', { paper, size, shapes: [{ colour: 'green 3', fill: 'box row 0-31 column 0-15' }] })
        await fir('fir', '32x48')
        await fir('post', '16x32')
        await fir('hedge', '128x32')
        const before = (await bench.sheet('garden'))?.data
        const columns = before?.columns ?? 0
        const free = Math.max(...(before?.sprites ?? []).map(({ id }) => id)) + 1
        const [col, row] = [free % columns, Math.floor(free / columns)]
        // So both have room beside what is there.
        expect(col <= columns - 3).toBe(true)
        const keep = (paper: string, name: string, sheet = 'garden') =>
          callTool(bench, 'keep_picture', { paper, name, sheet, solid: true })
        expect((await keep('fir', 'Fir tree')).text).toContain(`"Fir tree" is in the game, as garden#${free}. One`)
        expect((await keep('post', 'Post')).text).toContain(`as garden#${free + 2}. One`)
        const wide = await keep('hedge', 'Hedge', 'child-apron')
        expect(wide.isRefused).toBe(true)
        expect(wide.text).toContain('is "child-apron" with 3 tiles in a row, and this picture has 8')

        const after = (await (await benchAt(folder)).sheet('garden'))?.data
        expect([after?.columns, after?.rows]).toStrictEqual([columns, row + 3])
        expect(after?.sprites.slice(0, before?.sprites.length)).toStrictEqual(before?.sprites)
        expect(after?.pieces?.slice(before?.pieces?.length)).toStrictEqual([
          { col, row, columns: 2, rows: 3, above: 1 },
          { col: col + 2, row, columns: 1, rows: 2, above: 1 },
        ])
        const post = after?.sprites.filter(({ name }) => name === 'Post').map(({ row: at, solid }) => [at - row, solid])
        expect(post).toStrictEqual([
          [0, undefined],
          [1, true],
        ])
      })

      await it('says what else a new sheet needs in a game that comes along with the maker', async () => {
        const games = GLib.dir_make_tmp('pixelrpg-games-XXXXXX')
        GLib.rename(harvestCopy(), `${games}/harvest`)
        const bench = await benchAt(`${games}/harvest`)
        await callTool(bench, 'draw', { paper: 'cup', colours: COLOURS, rows: FACE })
        const keep = (more: object) => textOf(bench, 'keep_picture', { paper: 'cup', name: 'Cup', ...more })
        GLib.file_set_contents(`${games}/starter-packs.json`, '{}')
        expect((await keep({ sheet: 'garden' })).includes('starter-packs')).toBe(false)
        expect(await keep({})).toContain('a new sheet needs a place in games/starter-packs.json')
        expect((await keep({})).includes('starter-packs')).toBe(false)
      })

      await it('goes behind the drawings that are there, each view with its name', async () => {
        const folder = harvestCopy()
        const bench = await benchAt(folder)
        await callTool(bench, 'draw', { paper: 'cup', colours: COLOURS, rows: FACE })
        await callTool(bench, 'draw', FIGURE)
        expect(await textOf(bench, 'keep_picture', { paper: 'cup', name: 'Cup' })).toBe(
          'In the game now: "Cup" as own-drawings#0. The credits of the game say from now on that ' +
            'pictures are drawn with an AI, and no licence: none is written down.',
        )
        expect(await textOf(bench, 'keep_picture', { paper: 'box', name: 'Box' })).toBe(
          'In the game now: "Box down" as own-drawings#1, "Box up" as own-drawings#2, "Box left" as own-drawings#3.',
        )
        // Also at once, by whoever has just drawn it.
        const cup = await textOf(bench, 'look_at_pictures', { pictures: ['own-drawings#0', 'own-drawings#1'] })
        expect(cup.includes('own-drawings#1 differs from own-drawings#0 in 2 pixels: row 5 column 6-9.')).toBe(true)
        const again = await benchAt(folder)
        expect((await again.sheet('own-drawings'))?.data.sprites.map(({ name }) => name)).toStrictEqual([
          'Cup',
          'Box down',
          'Box up',
          'Box left',
        ])
        expect(hasFile(`${folder}/spritesets/own-drawings.png`)).toBe(true)
      })
    })

    await describe('the tools over MCP', async () => {
      await it('say what they take, without a word about pictures one can look at', async () => {
        for (const { description, input } of TOOLS) {
          expect(/\b(PNG|image|screenshot|see the)\b/i.test(description + JSON.stringify(input))).toBe(false)
        }
      })

      await it('do calls one after the other, and answer a wrong one as such', async () => {
        const [here, there] = InMemoryTransport.createLinkedPair()
        await toolServer(await benchAt(harvestCopy(), 'small'), '1').connect(here)
        const client = new Client({ name: 'spec', version: '1' })
        await client.connect(there)
        const { tools } = await client.listTools()
        expect(tools.filter(({ annotations }) => !annotations?.readOnlyHint).map(({ name }) => name)).toStrictEqual([
          'build',
          'keep_picture',
        ])
        const draw = (dots: object) =>
          client.callTool({ name: 'draw', arguments: { paper: 'a', colours: COLOURS, dots } })
        const answers = await Promise.all([
          draw({ o: 'row 1 column 1' }),
          draw({ q: 'row 1 column 1' }),
          draw({ w: 'row 2 column 2' }),
        ])
        const heads = answers.map(({ content }) => (content as { text: string }[])[0].text.split('\n')[0])
        expect(heads).toStrictEqual([
          'Paper "a", revision 1, not in the game yet.',
          'No colour belongs to "q" in dots.q. There are: o g y w.',
          'Paper "a", revision 2, not in the game yet.',
        ])
        expect(answers.map(({ isError }) => isError)).toStrictEqual([false, true, false])
        expect((answers[0].content as { type: string }[]).map(({ type }) => type)).toStrictEqual(['text', 'image'])
        await client.close()
      })
    })
  })
}
