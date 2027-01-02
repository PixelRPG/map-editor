/** Grounds somebody makes of one tile, in a game with friends: real stores, files and a session. */

import { describe, expect, it, on } from '@gjsify/unit'
import {
  colourAt,
  type Drawing,
  emptyPicture,
  GroundEdge,
  groundWithEdge,
  isSamePicture,
  type Picture,
  type PixelChange,
} from '@pixelrpg/drawing'
import type { GameProjectData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import { readyMoments } from '@pixelrpg/gjs/picture-moves'

import { inGame } from './draw-on-picture.ts'
import { piecesOfGround } from './ground-follows.ts'
import { groundsOfSheet } from './map-ground.ts'
import { movesInGame } from './moves-in-game.ts'
import { type GroundPlace, keepGround } from './own-grounds.ts'
import type { Person } from './random-game.test-data.ts'
import { pictureUse } from './sheet-users.ts'
import { Two } from './two-people.test-data.ts'

const RED = '#d2504f'
const tileOf = (colour: string, light = '#f0c040'): Drawing => ({
  rows: Array.from({ length: 16 }, (_, y) => (y % 4 === 0 ? 'rrgrrrrrrrrgrrrr' : 'rrrrrrrrrrrrrrrr')),
  colours: { r: colour, g: light },
})
const LAVA = tileOf('#d2702f')
const MIDDLE = 46
const DOT: PixelChange = { cells: [[8, 8, RED]] }

const keep = async ({ store }: Person, name: string, edge = GroundEdge.Stones, tile = LAVA): Promise<GroundPlace> => {
  const kept = await keepGround(store, { pieces: groundWithEdge(tile, edge), name })
  if (!kept) throw new Error('not kept')
  return kept
}
const sheetOf = ({ store }: Person, id: string) => store.resource?.spriteSets.get(id)?.data
const allOf = ({ store }: Person, spriteSetId: string, first = 0) =>
  store.pictures.readTiles({ spriteSetId, spriteIds: Array.from({ length: 47 }, (_, at) => first + at), columns: 1 })
/** The pieces that show `colour` at this place. */
const showing = (person: Person, id: string, colour: string, x = 8, y = 8) =>
  (allOf(person, id) ?? []).filter((picture) => colourAt(picture, x, y) === colour).length
const middle = ({ store }: Person, spriteSetId: string) => inGame(store, { spriteSetId, spriteId: MIDDLE })

export default async () => {
  await on('Gjs', async () => {
    await describe('a ground of one tile, in the game', async () => {
      await it('shares a sheet with the others, and each has a name of its own', async () => {
        const two = await Two.meet()
        const first = await keep(two.host, 'Lava')
        const second = await keep(two.host, 'Lava', GroundEdge.Line)
        expect(first.spriteSetId.startsWith('own-grounds')).toBe(true)
        expect([second.spriteSetId, second.name]).toStrictEqual([first.spriteSetId, 'Lava 2'])
        const { terrains = [], sprites = [], rows } = sheetOf(two.host, first.spriteSetId) ?? {}
        expect([terrains.length, sprites.length, rows]).toStrictEqual([2, 94, 12])
        const [, lower] = terrains
        expect([lower.id, lower.tiles['255'], lower.layout?.parts.block]).toStrictEqual([
          second.terrainId,
          48 + MIDDLE,
          { col: 0, row: 6 },
        ])
      })

      await it('reaches a friend with all its pieces, whoever of them made it, also in the same moment', async () => {
        const two = await Two.meet()
        two.hold('host')
        two.hold('guest')
        const ofHost = await keep(two.host, 'Lava')
        const ofGuest = await keep(two.guest, 'Moss', GroundEdge.Soft, tileOf('#4f9a50'))
        await two.hear('guest')
        await two.hear('host')
        await two.quiet()
        await keep(two.guest, 'Mud', GroundEdge.Line)
        await two.quiet()
        for (const { spriteSetId, name } of [ofHost, ofGuest]) {
          const [here, there] = [two.host, two.guest].map((person) => allOf(person, spriteSetId))
          expect(here?.length).toBe(47)
          expect(here?.every((picture, at) => isSamePicture(picture, there?.[at] ?? emptyPicture(picture)))).toBe(true)
          for (const person of [two.host, two.guest]) {
            expect(sheetOf(person, spriteSetId)?.terrains?.[0].name).toBe(name)
          }
        }
        expect(sheetOf(two.host, ofGuest.spriteSetId)?.terrains?.map(({ name }) => name)).toStrictEqual(['Moss', 'Mud'])
      })

      await it('loses none when both make one in the same moment, and there is a sheet already', async () => {
        const two = await Two.meet()
        const { spriteSetId } = await keep(two.host, 'Lava')
        await two.quiet()
        two.hold('host')
        two.hold('guest')
        const ofHost = await keep(two.host, 'Mud', GroundEdge.Line, tileOf('#7a5230'))
        const ofGuest = await keep(two.guest, 'Moss', GroundEdge.Soft, tileOf('#4f9a50'))
        await two.hear('guest')
        await two.hear('host')
        await two.quiet()
        expect(ofHost.spriteSetId).toBe(spriteSetId)
        for (const person of [two.host, two.guest]) {
          expect(sheetOf(person, spriteSetId)?.terrains?.map(({ name }) => name)).toStrictEqual(['Lava', 'Mud'])
          expect(
            colourAt(allOf(person, spriteSetId, 48)?.[MIDDLE] ?? emptyPicture({ width: 16, height: 16 }), 8, 8),
          ).toBe('#7a5230')
          expect(showing(person, ofGuest.spriteSetId, '#4f9a50') > 40).toBe(true)
        }
      })

      await it('can be the ground of a map, also the tenth', async () => {
        const two = await Two.meet()
        for (let at = 0; at < 9; at++) await keep(two.host, `Ground ${at}`)
        const data = sheetOf(two.host, (await keep(two.host, 'Ground 9')).spriteSetId)
        expect(data && groundsOfSheet(data).length).toBe(10)
      })
    })

    await describe('a stroke on the tile of a ground', async () => {
      await it('goes into all pieces at once, with one undo, for a friend as well', async () => {
        const two = await Two.meet()
        const { spriteSetId } = await keep(two.host, 'Lava')
        await two.quiet()
        const before = allOf(two.guest, spriteSetId) ?? []
        const page = middle(two.host, spriteSetId)
        page.change(DOT)
        await two.quiet()
        // Only the pieces whose edge lies there do not show it.
        const shown = showing(two.host, spriteSetId, RED)
        expect(shown > 40).toBe(true)
        expect(showing(two.guest, spriteSetId, RED)).toBe(shown)
        page.undo()
        await two.quiet()
        const after = allOf(two.guest, spriteSetId) ?? []
        expect(after.every((picture, at) => isSamePicture(picture, before[at]))).toBe(true)
        expect(page.canUndo).toBe(false)
      })

      await it('is for all the pieces that lie on a map, and the page says so', async () => {
        const two = await Two.meet()
        const { spriteSetId } = await keep(two.host, 'Lava')
        const { store } = two.host
        const pieces = piecesOfGround(store, { spriteSetId, spriteId: MIDDLE })
        expect(pieces?.length).toBe(47)
        expect(piecesOfGround(store, { spriteSetId, spriteId: 0 })).toBe(null)
        const [map] = store.mapDatas()
        const at = (x: number, spriteId: number) => ({ x, y: 0, spriteId, spriteSetId })
        const painted = { ...map, layers: [{ ...map.layers[0], sprites: [at(0, 3), at(1, 9), at(2, 9)] }] }
        const use = pictureUse({ spriteSetId, spriteIds: pieces ?? [] }, store.data as GameProjectData, [painted])
        expect([use.maps, use.times, use.choices]).toStrictEqual([1, 3, 3])
      })

      await it('leaves a piece somebody drew on by hand', async () => {
        const two = await Two.meet()
        const { spriteSetId } = await keep(two.host, 'Lava')
        inGame(two.host.store, { spriteSetId, spriteId: 0 }).change({ cells: [[7, 7, '#000000']] })
        const own = allOf(two.host, spriteSetId)?.[0]
        middle(two.host, spriteSetId).change(DOT)
        expect(own && isSamePicture(own, allOf(two.host, spriteSetId)?.[0] ?? emptyPicture(own))).toBe(true)
        expect(showing(two.host, spriteSetId, RED) > 40).toBe(true)
      })

      await it('has both strokes in every piece when two draw at the same time', async () => {
        const two = await Two.meet()
        const { spriteSetId } = await keep(two.host, 'Lava')
        await two.quiet()
        two.hold('host')
        two.hold('guest')
        middle(two.host, spriteSetId).change(DOT)
        middle(two.guest, spriteSetId).change({ cells: [[7, 8, '#3a6fb0']] })
        await two.hear('host')
        await two.hear('guest')
        await two.quiet()
        for (const person of [two.host, two.guest]) {
          expect(showing(person, spriteSetId, RED) > 40).toBe(true)
          expect(showing(person, spriteSetId, '#3a6fb0', 7, 8) > 40).toBe(true)
        }
        // The edge goes on following after that.
        middle(two.host, spriteSetId).change({ cells: [[9, 9, RED]] })
        expect(showing(two.host, spriteSetId, RED, 9, 9) > 40).toBe(true)
      })

      await it('stays alone in a ground with an edge somebody drew', async () => {
        const two = await Two.meet()
        const own = { ...groundWithEdge(LAVA, GroundEdge.Stones) }
        // Every stone in another colour.
        const colours = Object.fromEntries(
          Object.entries(own.colours).map(([letter, colour]) => [
            letter,
            colour in { [LAVA.colours.r]: 0, '#f0c040': 0 } ? colour : '#123456',
          ]),
        )
        const kept = await keepGround(two.host.store, { pieces: { ...own, colours }, name: 'Hedge' })
        middle(two.host, kept?.spriteSetId ?? '').change(DOT)
        expect(showing(two.host, kept?.spriteSetId ?? '', RED)).toBe(1)
      })

      await it('flows as a whole where it is water, and its stones stand', async () => {
        const { host } = await Two.meet()
        const { spriteSetId } = await keep(host, 'Pond', GroundEdge.Stones, tileOf('#4aa8e0', '#a8e0f8'))
        const moves = movesInGame(host.store, { spriteSetId, spriteId: MIDDLE })
        moves?.choose({ way: 'flows', speed: 'usual' })
        const said = sheetOf(host, spriteSetId)?.sprites.map((sprite) => sprite.moves)
        expect(said).toStrictEqual(Array(47).fill({ way: 'flows' }))
        expect([moves?.ground?.name, moves?.ground?.standing()]).toStrictEqual(['Pond', 0])
        const [corner] = allOf(host, spriteSetId) ?? []
        const steps = readyMoments(corner, 'flows', 'usual').map(({ picture }) => picture)
        const stones = (picture: Picture) => colourAt(picture, 2, 2)
        expect(steps.length > 1).toBe(true)
        expect(steps.every((step) => stones(step) === stones(corner))).toBe(true)
      })

      await it('flows as a whole where it is lava, for friends as well', async () => {
        const { host, guest } = await Two.meet()
        const { spriteSetId } = await keep(host, 'Lava')
        const moves = movesInGame(host.store, { spriteSetId, spriteId: MIDDLE })
        moves?.choose({ way: 'flows', speed: 'usual' })
        const said = (person: Person) => sheetOf(person, spriteSetId)?.sprites.map((sprite) => sprite.moves)
        const all = Array(47).fill({ way: 'flows' })
        expect([moves?.ground?.isOwn, moves?.ground?.standing(), said(host)]).toStrictEqual([true, 0, all])
        await until(() => said(guest)?.every(Boolean) ?? false)
        expect(said(guest)).toStrictEqual(all)
      })

      await it('has every one of ten quick strokes in the pieces', async () => {
        const two = await Two.meet()
        const { spriteSetId } = await keep(two.host, 'Lava')
        const page = middle(two.host, spriteSetId)
        const row = Array.from({ length: 10 }, (_, at) => at + 3)
        const shown = () => row.map((x) => showing(two.host, spriteSetId, RED, x, 8))
        for (const x of row) page.change({ cells: [[x, 8, RED]] })
        expect(Math.min(...shown()) > 20).toBe(true)
        for (const _stroke of row) page.undo()
        expect(Math.max(...shown())).toBe(0)
      })
    })
  })
}
