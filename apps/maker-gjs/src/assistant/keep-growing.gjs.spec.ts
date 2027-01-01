/** Buildings and fences an assistant draws, on a copy of the harvest. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { buildingsIn, type MapData, pictureOfBuilding } from '@pixelrpg/engine'

import { changeOf } from '../services/proposals.ts'
import { benchAt, harvestCopy } from './bench.fixture.ts'
import { callTool } from './tool-list.ts'
import type { Workbench } from './workbench.ts'

const PATIENT = { timeout: 60_000 }
const COLOURS = { w: '#c9b27c', r: '#a8483a', d: '#3b2a1e' }

/** A paper of whole tiles in one colour, with a door in column 1 of the lowest row. */
const hut = (columns: number, rows: number, colour = 'w') => ({
  paper: 'hut',
  size: `${columns * 16}x${rows * 16}`,
  colours: COLOURS,
  shapes: [
    { colour, fill: `box row 0-${rows * 16 - 1} column 0-${columns * 16 - 1}` },
    { colour: 'd', fill: `box row ${rows * 16 - 12}-${rows * 16 - 1} column 20-27` },
  ],
})
const GROWS = { wider: 'column 2', taller: 'row 2', door: 'column 1 row 3' }

const PANE = {
  paper: 'pane',
  size: '16x16',
  colours: { b: '#203050' },
  shapes: [{ colour: 'b', fill: 'box row 4-11 column 4-11' }],
}
/** The hut with a roof over its upper two rows of tiles. */
const roofed = (wall = COLOURS.w) => {
  const { shapes, ...paper } = hut(4, 4)
  const roof = { colour: 'r', fill: 'box row 0-31 column 0-63' }
  return { ...paper, colours: { ...COLOURS, w: wall }, shapes: [...shapes, roof] }
}
const LOOKS = {
  ...GROWS,
  windows: { paper: 'pane', row: 'row 2' },
  colours: { roof: { blue: { r: '#3050a0' } } },
}

async function openGame() {
  const folder = harvestCopy()
  const bench = await benchAt(folder)
  const call = async (tool: string, input: object, on_: Workbench = bench) => {
    const { text, isRefused } = await callTool(on_, tool, input)
    return `${isRefused ? 'REFUSED ' : ''}${text}`
  }
  const read = (path: string) => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${folder}/${path}`)[1]))
  const mapId = bench.store.mapDatas()[0].id
  return {
    bench,
    folder,
    mapId,
    call,
    draw: (paper: object) => call('draw', paper),
    keep: (more: object = {}) =>
      call('keep_picture', { paper: 'hut', name: 'Hut', solid: true, grows: GROWS, ...more }),
    undo: (undo: string) => call('keep_picture', { undo }),
    build: (shapes: object) => call('build', { why: 'a hut', changes: [{ paint: mapId, shapes }] }),
    map: (): MapData => bench.store.mapDatas().find(({ id }) => id === mapId) as MapData,
    sheet: async () => (await (await benchAt(folder)).sheet('own-pieces'))?.data,
    hasSheet: () => GLib.file_test(`${folder}/spritesets/own-pieces.json`, GLib.FileTest.EXISTS),
    project: () => read('game-project.json'),
  }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('keep_picture with "grows"', async () => {
      await it(
        'makes a building that is painted in any size, says how it grows, and shows both sizes in letters',
        async () => {
          const t = await openGame()
          await t.draw(hut(4, 4))
          const told = await t.keep()
          expect(told).toContain('"Hut" is in the game, as own-pieces#0. "build" paints it as big as its box: ')
          expect(told).toContain(
            'it gets wider by column 2 and taller by row 2, counted from 0, smallest 4x4, next 5x5. Its door is at column 1 row 3.',
          )
          expect(told).toContain('{"undo": "k1"} takes it back.')
          expect(told).toContain('Smallest, 4x4 tiles:')
          expect(told).toContain('Next, 5x5 tiles:')
          const sheet = await t.sheet()
          const [building] = buildingsIn(sheet ?? {})
          expect([building.id, building.name, building.above, building.door]).toStrictEqual([
            ...['picture-0', 'Hut', 2],
            { x: 1, y: 3 },
          ])
          expect(pictureOfBuilding(sheet ?? { columns: 1 }, building)).toStrictEqual(sheet?.pieces?.[0] ?? null)
          expect(await t.call('look_at_pictures', { sheet: 'own-pieces' })).toContain(
            'Buildings, as big as their box in tiles: Hut from 4x4 (#0), grows by 1 wider or 1 taller, with a door.',
          )

          const built = await t.build({ Hut: 'box row 1-6 column 1-7' })
          expect(built).toContain('Hut row 1-6 column 1-7 (1,1 to 7,6) with its door at 2,6')
          // However large, it is one.
          const seen = (await t.call('look_at_place', { map: t.mapId })).split('\n')
          expect(seen.find((line) => line.startsWith('Painted there: '))).toMatch(/Hut 1,1\.\.7,6[;.]/)
          // The door looks as it is drawn.
          const door = t.map().objectPlacements?.find(({ tileX, tileY }) => tileX === 2 && tileY === 6)
          expect(door?.inline?.components.find(({ type }) => type === 'visual')).toMatchObject({
            ...{ spriteSetId: 'own-pieces', spriteId: 25 },
          })
          // By its number it is the same building.
          expect(await t.call('build', { undo: 'b1' })).not.toContain('REFUSED')
          expect(await t.build({ 'own-pieces#0': 'box row 1-6 column 1-7' })).toContain('with its door at 2,6')
        },
        PATIENT,
      )

      await it(
        'goes as one thing, comes back as one, and stays where a map shows it',
        async () => {
          const t = await openGame()
          const before = t.project().spriteSets
          await t.draw(hut(4, 4))
          await t.keep()
          const sheet = await t.sheet()
          await t.build({ Hut: 'row 2 column 2' })
          const late = await t.undo('k1')
          expect(late).toContain('REFUSED "Hut", own-pieces#0 is still painted: ')
          await t.call('build', { undo: 'b1' })
          expect(await t.undo('k1')).toBe('Taken back: "Hut", own-pieces#0. Done as k2; {"undo": "k2"} takes it back.')
          expect(t.hasSheet()).toBe(false)
          expect(t.project().spriteSets).toStrictEqual(before)
          expect(await t.undo('k2')).toContain('There again: "Hut", own-pieces#0. Done as k3')
          expect(await t.sheet()).toStrictEqual(sheet)
        },
        PATIENT,
      )

      await it(
        'takes the place of the one before under its name, with its building, also where it is painted',
        async () => {
          const t = await openGame()
          await t.draw(hut(4, 4))
          await t.keep()
          const first = await t.sheet()
          await t.build({ Hut: 'row 2 column 2' })
          await t.draw(hut(4, 4, 'r'))
          const again = await t.keep({ grows: { wider: 'column 3' } })
          expect(again).toContain('as own-pieces#0 in the place of the one before, also where it is painted: ')
          const second = await t.sheet()
          expect(second?.buildings?.map(({ id, wider, taller, door }) => [id, wider, taller, door])).toStrictEqual([
            ['picture-0', [3], undefined, undefined],
          ])
          expect([second?.pieces?.length, second?.sprites.length]).toStrictEqual([1, 16])
          // A map has its tiles, so another size needs another name there.
          await t.draw({ ...hut(5, 4), paper: 'wide' })
          expect(await t.keep({ paper: 'wide' })).toContain('REFUSED name is "Hut", 4x4 tiles and painted already: ')
          await t.undo('k2')
          expect(await t.sheet()).toStrictEqual(first)

          await t.call('build', { undo: 'b1' })
          expect(await t.keep({ paper: 'wide' })).toContain('as own-pieces#0 in the place of the one before. "build"')
          const third = await t.sheet()
          expect(third?.pieces?.map(({ columns, rows }) => [columns, rows])).toStrictEqual([[5, 4]])
          expect([third?.buildings?.length, third?.sprites.length]).toStrictEqual([1, 20])
          // Without "grows" it is a mere picture then, and no building is left.
          await t.keep({ paper: 'wide', grows: undefined })
          expect((await t.sheet())?.buildings).toBe(undefined)
        },
        PATIENT,
      )

      await it(
        'stays one thing with its building when a proposal for its picture is taken',
        async () => {
          const t = await openGame()
          await t.draw(hut(4, 4))
          await t.keep()
          const before = await t.sheet()
          await t.draw(hut(4, 4, 'r'))
          const told = await t.call('keep_picture', { paper: 'hut', propose_for: 'own-pieces:Hut', why: 'Red' })
          expect(told).toContain('Proposed as p1 for "own-pieces#0"')
          const proposal = t.bench.proposals.find('p1')
          const change = changeOf(proposal.change, proposal) ?? { cells: [] }
          await t.bench.game.change(async () => t.bench.store.pictures.change(proposal.place, change))
          const now = await t.sheet()
          expect([now?.pieces, now?.buildings, now?.sprites]).toStrictEqual([
            ...[before?.pieces, before?.buildings, before?.sprites],
          ])
          expect(await t.call('look_at_pictures', { pictures: ['own-pieces:Hut'] })).toContain('#a8483a')
          // Somebody worked on it, so it is not taken away under their hands.
          expect(await t.undo('k1')).toContain('REFUSED "Hut", own-pieces#0 was changed again since "k1"')
        },
        PATIENT,
      )

      await it(
        'has windows and roofs in other colours, is one thing in each of them, and goes as one',
        async () => {
          const t = await openGame()
          const before = t.project().spriteSets
          await t.draw(PANE)
          await t.draw(roofed())
          const told = await t.keep({ grows: LOOKS })
          expect(told).toContain('A window comes in every second column of row 2.')
          expect(told).toContain('It has roof in red or blue: paint "Hut, blue roof".')
          const sheet = await t.sheet()
          // Its own sixteen, a window, and the eight of the roof in blue.
          expect([sheet?.sprites.length, sheet?.pieces?.length]).toStrictEqual([25, 1])
          const seen = await t.call('look_at_pictures', { sheet: 'own-pieces' })
          expect(seen).toContain('with a door (roof in red or blue).')
          expect(seen.split('Hut').length).toBe(2)

          const built = await t.build({ 'Hut, blue roof': 'box row 1-5 column 1-7' })
          expect(built).toContain('Hut row 1-5 column 1-7 (1,1 to 7,5) with its door at 2,5')
          const shown = (await t.call('look_at_place', { map: t.mapId })).split('\n')
          const painted = shown.find((line) => line.startsWith('Painted there: ')) ?? ''
          expect(painted).toMatch(/Hut, blue roof 1,1\.\.7,5[;.]/)
          expect(painted.split('Hut').length).toBe(2)
          expect(await t.build({ Hut: 'box row 1-5 column 1-7' })).not.toContain('REFUSED')
          await t.call('build', { undo: 'b2' })

          // Only the blue roof and the window are on the map, and both count.
          expect(await t.undo('k1')).toContain('is still painted: ')
          await t.draw(roofed('#402010'))
          expect(await t.keep({ grows: { ...LOOKS, colours: undefined } })).toContain(
            'REFUSED grows leaves out a window or a colour of before that is painted: ',
          )
          const more = { ...LOOKS, colours: { roof: { green: { r: '#208040' }, ...LOOKS.colours.roof } } }
          expect(await t.keep({ grows: more })).toContain('as own-pieces#0 in the place of the one before')
          const wider = await t.sheet()
          const blueOf = (one: typeof sheet) => {
            const [roof] = buildingsIn(one ?? {})[0].colours ?? []
            return roof.tiles[roof.names.indexOf('Blue')]
          }
          expect(wider?.sprites.length).toBe(33)
          expect(blueOf(wider)).toStrictEqual(blueOf(sheet))
          await t.undo('k2')
          expect(await t.sheet()).toStrictEqual(sheet)
          await t.call('build', { undo: 'b1' })
          await t.undo('k1')
          expect([t.hasSheet(), t.project().spriteSets]).toStrictEqual([false, before])
          expect(await t.undo('k4')).toContain('There again: "Hut"')
          expect(await t.sheet()).toStrictEqual(sheet)
        },
        PATIENT,
      )

      await it(
        'goes by its name when "nothing" is painted over it, in every size and colour',
        async () => {
          const t = await openGame()
          const layers = JSON.stringify(t.map().layers.map(({ sprites }) => sprites?.length))
          await t.draw(PANE)
          await t.draw(roofed())
          await t.keep({ grows: LOOKS })
          const box = 'box row 1-5 column 1-7'
          await t.build({ 'Hut, blue roof': box })
          const told = await t.build({ nothing: box })
          expect(told).toContain('gone: Hut, blue roof 1,1..7,5;')
          // What of the house beside it lies over the marks is not meant.
          expect(told).toMatch(/still standing on it or above it: .*Red house 3,3\.\.8,8/)
          expect(told).toContain('" at 2,5 went with its building.')
          const own = t
            .map()
            .layers.flatMap(({ sprites = [] }) => sprites.filter((one) => one.spriteSetId === 'own-pieces'))
          expect(own).toStrictEqual([])
          // The ground is whole again.
          expect(JSON.parse(layers)[0]).toBe(t.map().layers[0].sprites?.length)
        },
        PATIENT,
      )

      await it('says how to name it where another sheet has that name as well', async () => {
        const t = await openGame()
        await t.draw(hut(4, 4))
        expect(await t.keep({ name: 'Tree' })).toContain('To paint it say "own-pieces:Tree": "garden"')
      })

      await it('says what does not fit, and keeps nothing then', async () => {
        const t = await openGame()
        await t.draw(hut(4, 4))
        await t.draw({
          paper: 'small',
          size: '16x16',
          colours: COLOURS,
          shapes: [{ colour: 'r', fill: 'box row 0-15 column 0-15' }],
        })
        expect(await t.keep({ paper: 'small' })).toContain(
          'REFUSED grows is for one picture of several whole tiles of 16x16, and "small" is none.',
        )
        expect(await t.keep({ grows: { wider: 'column 4' } })).toContain('this paper has columns 0 to 3 of tiles')
        expect(await t.keep({ name: undefined, instead_of: 'garden:Tree' })).toContain(
          'solid does not go with "instead_of"',
        )
        expect(t.hasSheet()).toBe(false)
        expect(await t.undo('k1')).toContain('There are: none yet')
      })
    })
  })
}
