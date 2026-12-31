/**
 * The drawing tools as an assistant calls them, on a real game on the disk. GJS
 * only: the node target stubs `gi`.
 */
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'

import { benchAt, harvestCopy } from './bench.fixture.ts'
import { toolServer } from './mcp-server.ts'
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
        await callTool(bench, 'keep_picture', { paper: 'red-carpet', name: 'Red carpet' })
        const { terrains = [], columns } = (await (await benchAt(folder)).sheet('red-carpet'))?.data ?? {}
        expect(columns).toBe(8)
        expect(terrains[0].name).toBe('Red carpet')
        expect(terrains[0].overlay).toBe(true)
      })

      await it('is painted as a whole where it lies over several tiles', async () => {
        const folder = harvestCopy()
        const bench = await benchAt(folder)
        await callTool(bench, 'draw', {
          paper: 'fir',
          size: '32x48',
          shapes: [{ material: 'green', body: 'oval row 2-46 column 2-29' }],
        })
        await callTool(bench, 'keep_picture', { paper: 'fir', name: 'Fir', solid: true })
        const again = await benchAt(folder)
        const { pieces = [], sprites = [] } = (await again.sheet('fir'))?.data ?? {}
        expect(pieces.map(({ columns, rows }) => [columns, rows])).toStrictEqual([[2, 3]])
        expect(sprites.every(({ name }) => name === 'Fir')).toBe(true)
        // One walks behind its crown, and into its trunk.
        expect(sprites.map(({ row, solid }) => [row, solid ?? false])).toStrictEqual(
          sprites.map(({ row }) => [row, row >= (pieces?.[0].above ?? 0)]),
        )
        expect((await textOf(again, 'look_at_pictures', { pictures: ['fir#0'] })).includes('fir#0, 32x48')).toBe(true)
      })

      await it('goes behind the drawings that are there, each view with its name', async () => {
        const folder = harvestCopy()
        const bench = await benchAt(folder)
        await callTool(bench, 'draw', { paper: 'cup', colours: COLOURS, rows: FACE })
        await callTool(bench, 'draw', FIGURE)
        expect(await textOf(bench, 'keep_picture', { paper: 'cup', name: 'Cup' })).toBe(
          'In the game now: "Cup" as own-drawings#0.',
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
