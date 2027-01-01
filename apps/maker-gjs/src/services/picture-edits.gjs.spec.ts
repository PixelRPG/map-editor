/**
 * Several people draw on one picture of a sheet: real files, and a line that
 * carries only when it is told to. GJS only: the node target stubs `gi`.
 */

import { readFileSync } from 'node:fs'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import type { ChangedPixel } from '@pixelrpg/drawing'
import { alongBetween, colourAt } from '@pixelrpg/drawing'
import {
  CollisionPreset,
  createSpriteSetPixelsOp,
  MovingSprite,
  type PictureMovement,
  type PictureTurn,
  type SpriteSetData,
  type SpriteSetPixelsOp,
} from '@pixelrpg/engine'
import { dice } from '@pixelrpg/engine/dice'
import { openStage } from '@pixelrpg/engine/stage'
import { until } from '@pixelrpg/engine/until'
import { loadPictureSheet } from '@pixelrpg/gjs'
import { pixelsOf, textureOf } from '@pixelrpg/gjs/drawing-picture'

import { copyPicture, copyPiece } from './copy-picture.ts'
import { gameOnDisk, LAND, type Person, personOf, picture } from './random-game.test-data.ts'
import { compare } from './same-game.test-data.ts'
import { editedPictures } from './sheet-file.ts'
import { keepPiece } from './own-pieces.ts'
import { type Rig, type Side, twoGames } from './two-games.test-data.ts'

const [RED, BLUE] = ['#d2504f', '#3a6fb0']
const PLACE = { spriteSetId: LAND, spriteId: 9 }

const colour = ({ store }: Person, x: number, y = 0, place = PLACE) => {
  const now = store.pictures.read(place)
  return now && colourAt(now, x, y)
}
const draw = ({ store }: Person, ...cells: ChangedPixel[]) => store.pictures.change(PLACE, { cells })
/** Every pixel of one picture. */
const all = ({ store }: Person, spriteId: number) => {
  const now = store.pictures.read({ spriteSetId: LAND, spriteId })
  if (!now) return null
  return Array.from({ length: now.width * now.height }, (_, at) =>
    colourAt(now, at % now.width, Math.floor(at / now.width)),
  )
}

class Table {
  private made = 0

  private constructor(
    readonly rig: Rig,
    readonly host: Person,
    readonly guests: Person[],
  ) {}

  static async with(friends: number, later = 0, sheet?: Parameters<typeof gameOnDisk>): Promise<Table> {
    const rig = await twoGames({ friends: friends + later })
    rig.host.resource = await gameOnDisk(...(sheet ?? []))
    const host = personOf(rig.host)
    rig.host.attach = (session) => host.store.setCollabSession(session)
    const table = new Table(rig, host, [])
    for (const side of rig.guests.slice(0, friends)) await table.join(side)
    return table
  }

  async join(side: Side = this.rig.guests[this.guests.length]): Promise<Person> {
    side.attach = (session) => {
      const person = personOf(side)
      this.guests.push(person)
      person.store.setCollabSession(session)
    }
    await this.rig.join(side)
    return this.guests.at(-1) as Person
  }

  get people(): Person[] {
    return [this.host, ...this.guests]
  }

  /** Until everything has come to everybody: messages come in the order they were sent. */
  async quiet(): Promise<void> {
    for (const from of this.people) {
      const word = `${from.side.name} ${this.made++}`
      from.store.renameProject(word)
      await until(() => this.people.every(({ store }) => store.data?.name === word))
    }
    await until(() => this.people.every(({ side }) => !side.session?.projectRecord?.isLoading))
  }

  get differences(): string[] {
    return this.guests.flatMap((guest) => compare(this.host, guest))
  }
}

/** What lies at `tileX` in the top row of the room, as it would be saved. */
const lies = ({ side }: Person, tileX: number) => {
  side.collect()
  const { sprites = [] } = side.map('room').layers.find(({ id }) => id === 'ground') ?? {}
  return sprites.find(({ x, y }) => x === tileX && y === 0)?.spriteId
}

/** Give the cell at `tileX` in the top row of the room a picture of its own. */
async function ownPictureAt({ store }: Person, tileX: number) {
  const cell = { layerId: 'ground', tileX, tileY: 0 }
  const copy = await copyPicture(store, PLACE)
  return { copy, isLaid: copy !== null && store.layOnGround('room', [{ cell, before: PLACE, now: copy }]) }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('a picture for one place of a map alone', async () => {
      await it('lies there and nowhere else, for a friend with the map open or closed, until Undo', async () => {
        for (const isOpenThere of [true, false]) {
          const table = await Table.with(1)
          const { host, guests } = table
          await host.side.openMap('room')
          if (isOpenThere) await guests[0].side.openMap('room')
          // Painted a moment ago: only the screen knows it so far.
          for (const x of [1, 2]) host.side.paint(x, PLACE.spriteId)
          await table.quiet()
          const { copy, isLaid } = await ownPictureAt(host, 2)
          await table.quiet()
          const rows = () => table.people.map((person) => [1, 2].map((x) => lies(person, x)))
          expect([copy?.spriteSetId, isLaid]).toStrictEqual([LAND, true])
          expect(copy?.spriteId === PLACE.spriteId).toBe(false)
          expect(rows()).toStrictEqual(table.people.map(() => [PLACE.spriteId, copy?.spriteId]))
          host.side.engine?.undo()
          await table.quiet()
          expect(rows()).toStrictEqual(table.people.map(() => [PLACE.spriteId, PLACE.spriteId]))
          expect(table.differences).toStrictEqual([])
          await table.rig.close()
        }
      })

      await it('moves in the same ready-made way, and not by steps that show the other one', async () => {
        const table = await Table.with(0)
        const { store } = table.host
        const pictures = () => store.resource?.spriteSets.get(LAND)?.data?.sprites ?? []
        const copied = async (moves: PictureMovement) => {
          const known = pictures().find(({ id }) => id === PLACE.spriteId)
          Object.assign(known ?? {}, { solid: true, moves })
          const copy = await copyPicture(store, PLACE)
          const own = pictures().find(({ id }) => id === copy?.spriteId)
          return [own?.solid, own?.moves]
        }
        expect(await copied({ frames: [{ spriteId: 1, duration: 250 }] })).toStrictEqual([true, undefined])
        expect(await copied({ way: 'sways', speed: 'slow' })).toStrictEqual([true, { way: 'sways', speed: 'slow' }])
        await table.rig.close()
      })

      await it('is not laid over what a friend put there meanwhile', async () => {
        const table = await Table.with(1)
        const { host, guests } = table
        await host.side.openMap('room')
        await guests[0].side.openMap('room')
        host.side.paint(1, PLACE.spriteId)
        await table.quiet()
        guests[0].side.paint(1, 4, PLACE.spriteId)
        await table.quiet()
        expect((await ownPictureAt(host, 1)).isLaid).toBe(false)
        expect(lies(host, 1)).toBe(4)
        await table.rig.close()
      })
    })

    await describe('drawing on a picture that is there', async () => {
      await it('changes these pixels in the file and nothing else, and Undo takes them back', async () => {
        const table = await Table.with(0)
        const { host } = table
        const [before, beside] = [all(host, 9), all(host, 10)]
        expect(draw(host, [0, 0, RED], [15, 15, null]) !== null).toBe(true)
        const after = all(host, 9)
        expect([after?.[0], after?.[255]]).toStrictEqual([RED, null])
        expect(after?.slice(1, 255)).toStrictEqual(before?.slice(1, 255))
        expect(all(host, 10)).toStrictEqual(beside)
        expect([host.store.pictures.canUndo(PLACE), host.store.pictures.canRedo(PLACE)]).toStrictEqual([true, false])
        host.store.pictures.undo(PLACE)
        expect(all(host, 9)).toStrictEqual(before)
        host.store.pictures.redo(PLACE)
        expect(all(host, 9)).toStrictEqual(after)
        await table.rig.close()
      })

      await it('is no edit when nothing looks different, or there is no such picture', async () => {
        const table = await Table.with(0)
        const { host } = table
        const now = colour(host, 3)
        expect(draw(host, [3, 0, now])).toBeNull()
        expect(host.store.pictures.canUndo(PLACE)).toBe(false)
        const nowhere = [
          { spriteSetId: 'none', spriteId: 0 },
          { spriteSetId: LAND, spriteId: 900 },
        ]
        const edits = nowhere.map((place) => host.store.pictures.change(place, { cells: [[0, 0, RED]] }))
        expect(edits).toStrictEqual([null, null])
        await table.rig.close()
      })

      await it('is seen by whoever draws from the sheet, and can be undone after it was read again', async () => {
        const table = await Table.with(0)
        const { host } = table
        const set = () => host.store.resource?.spriteSets.get(LAND)
        const shown = async () => {
          const texture = (await loadPictureSheet(set()))?.imageTexture?.texture
          return texture && colourAt(pixelsOf(texture), 16, 16)
        }
        const was = await shown()
        let told = 0
        host.store.on('picture-changed', () => told++)
        draw(host, [0, 0, RED])
        await until(() => told > 0)
        expect(await shown()).toBe(RED)
        host.store.pictures.undo(PLACE)
        await until(() => told > 1)
        expect(await shown()).toBe(was)
        await table.rig.close()
      })
    })

    await describe('drawing on a picture of several tiles', async () => {
      /** Its tiles lie apart in the sheet, two beside two. */
      const PIECE = { spriteSetId: LAND, spriteIds: [9, 30, 17, 50], columns: 2 }
      /** From the first tile over the second into the last. */
      const STROKE = Array.from({ length: 20 }, (_, i): ChangedPixel => [6 + i, 6 + i, RED])
      const tiles = (person: Person) => PIECE.spriteIds.map((id) => all(person, id))

      await it('is one step for one stroke, for a friend as well', async () => {
        const table = await Table.with(1)
        const { host, guests } = table
        const before = tiles(host)
        expect(host.store.pictures.change(PIECE, { cells: STROKE }) !== null).toBe(true)
        await table.quiet()
        for (const person of table.people) {
          expect(STROKE.map(([x, y]) => colour(person, x, y, PIECE as never))).toStrictEqual(STROKE.map(() => RED))
          const now = tiles(person)
          expect([now[1], now[2]]).toStrictEqual([before[1], before[2]])
          expect([now[0]?.[6 * 16 + 6], now[3]?.[0]]).toStrictEqual([RED, RED])
        }
        // Whoever has just one of its tiles before them takes back all of it, too.
        expect(guests[0].store.pictures.undo(PIECE)).toBe(false)
        expect(host.store.pictures.undo({ spriteSetId: LAND, spriteId: 50 })).toBe(true)
        await table.quiet()
        expect(table.people.map(tiles)).toStrictEqual([before, before])
        expect([host.store.pictures.canUndo(PIECE), host.store.pictures.canRedo(PIECE)]).toStrictEqual([false, true])
        await table.rig.close()
      })

      await it('lies above or below the stroke of a friend in all of its tiles, never both', async () => {
        const table = await Table.with(1)
        const [host, guest] = table.people
        const paint = ({ store }: Person, colour: string) =>
          store.pictures.change(PIECE, { cells: STROKE.map(([x, y]) => [x, y, colour]) })
        // Whoever is ahead draws first: for the same turn the later name is above, and that is the other's.
        for (const [round, ahead] of [host, guest].entries()) {
          const other = ahead === host ? guest : host
          const release = [table.rig.hold('host'), table.rig.hold('guest', guest.side)]
          // One more dot in the first tile: there the stroke of this one is the later one, and so everywhere.
          ahead.store.pictures.change(PIECE, { cells: [[round, 15, BLUE]] })
          const [mine, theirs] = [`#0000${round}0`, `#ff00${round}0`]
          paint(ahead, mine)
          paint(other, theirs)
          for (const carry of release) carry()
          await table.quiet()
          for (const person of table.people) {
            const seen = new Set(STROKE.map(([x, y]) => colour(person, x, y, PIECE as never)))
            expect([...seen]).toStrictEqual([mine])
          }
        }
        expect(table.differences).toStrictEqual([])
        await table.rig.close()
      })

      await it('writes nothing between tiles that have gaps', async () => {
        const [width, height] = [2 * 4 + 3, 4 + 2]
        const data = new Uint8Array(width * height * 4)
        const image = textureOf({ data, width, height }).save_to_png_bytes().get_data() as Uint8Array
        const grid = { spriteWidth: 4, spriteHeight: 4, columns: 2, rows: 1, margin: 1, spacing: 1, sprites: [] }
        const full = Array.from({ length: 16 }, (_, at): ChangedPixel => [at % 4, Math.floor(at / 4), RED])
        const edited = editedPictures(image, grid as never, [0, 1], () => ({ cells: full }))
        const now = pixelsOf(Gdk.Texture.new_from_bytes(new GLib.Bytes(edited as Uint8Array)))
        const row = (y: number) => Array.from({ length: width }, (_, x) => (colourAt(now, x, y) ? '#' : '.')).join('')
        expect(Array.from({ length: height }, (_, y) => row(y))).toStrictEqual([
          '...........',
          ...Array.from({ length: 4 }, () => '.####.####.'),
          '...........',
        ])
      })

      await it('is copied to a sheet of whoever does it, so two at once do not take the same places', async () => {
        const table = await Table.with(1)
        const { host, guests } = table
        const copies = async ({ store }: Person) => {
          const whole = { ...PIECE, above: 1 }
          return [await copyPiece(store, whole), await copyPiece(store, whole), await copyPiece(store, whole)]
        }
        const release = [table.rig.hold('host'), table.rig.hold('guest', guests[0].side)]
        const [ours, theirs] = await Promise.all([copies(host), copies(guests[0])])
        for (const carry of release) carry()
        await table.quiet()
        const places = [
          [0, 1, 8, 9],
          [2, 3, 10, 11],
          [4, 5, 12, 13],
        ]
        for (const own of [ours, theirs]) {
          expect(own.map((copy) => copy?.spriteIds)).toStrictEqual(places)
          expect(new Set(own.map((copy) => copy?.spriteSetId)).size).toBe(1)
          for (const { store } of table.people) {
            const sheet = () => store.resource?.spriteSets.get(own[0]?.spriteSetId ?? '')?.data
            await until(() => sheet()?.pieces?.length === 3)
            expect(sheet()?.pieces).toStrictEqual(
              [0, 2, 4].map((col) => ({ col, row: 0, columns: 2, rows: 2, above: 1 })),
            )
          }
        }
        expect(ours[0]?.spriteSetId === theirs[0]?.spriteSetId).toBe(false)
        expect(table.differences).toStrictEqual([])
        await table.rig.close()
      })
    })

    await describe('drawing on a figure that stands', async () => {
      const CHILD = '../../games/harvest/spritesets/people-child'
      const [STAND, STEP, OTHER_STEP] = [3, 4, 5]
      const at = (spriteId: number) => ({ spriteSetId: LAND, spriteId })
      /** Its hair, seen from the front. A step is a pixel higher. */
      const BAND = [6, 7, 8, 9]
      const ROW = 5

      const child = (friends: number) => {
        const data = JSON.parse(new TextDecoder().decode(readFileSync(`${CHILD}.json`))) as SpriteSetData
        return Table.with(friends, 0, [data, new Uint8Array(readFileSync(`${CHILD}.png`))])
      }
      const figureOf = ({ store }: Person) => {
        const along = [STEP, OTHER_STEP].map((spriteId) => {
          const [standing, step] = [STAND, spriteId].map((id) => store.pictures.read(at(id)))
          const how = standing && step && alongBetween(standing, step)
          if (!how) throw new Error('no figure')
          return { spriteId, how }
        })
        return { ...at(STAND), along }
      }
      const strokeOf = (colour: string | null) => ({ cells: BAND.map((x): ChangedPixel => [x, ROW, colour]) })
      const band = (person: Person, spriteId: number) =>
        BAND.map((x) => colour(person, x, spriteId === STAND ? ROW : ROW - 1, at(spriteId)))
      const pictures = (person: Person) => [STAND, STEP, OTHER_STEP].map((id) => all(person, id))

      await it('takes one stroke back in every step, and leaves what a friend drew on one of them in between', async () => {
        for (const undone of [STAND, STEP]) {
          const table = await child(1)
          const { host, guests } = table
          const before = pictures(host)
          expect(host.store.pictures.change(figureOf(host), strokeOf(RED)) !== null).toBe(true)
          await table.quiet()
          for (const person of table.people) {
            for (const id of [STAND, STEP, OTHER_STEP]) expect(band(person, id)).toStrictEqual(BAND.map(() => RED))
          }
          // One on the stroke, one beside it.
          guests[0].store.pictures.change(at(STEP), {
            cells: [
              [BAND[0], ROW - 1, BLUE],
              [0, 0, BLUE],
            ],
          })
          await table.quiet()
          expect(host.store.pictures.undo(at(undone))).toBe(true)
          await table.quiet()
          const expected = before.map((picture) => picture && [...picture])
          for (const pixel of [(ROW - 1) * 16 + BAND[0], 0]) (expected[1] as unknown[])[pixel] = BLUE
          expect(table.people.map(pictures)).toStrictEqual([expected, expected])
          expect(host.store.pictures.canUndo(at(STAND))).toBe(false)
          host.store.pictures.redo(at(STAND))
          await table.quiet()
          for (const person of table.people) {
            expect(band(person, STEP)).toStrictEqual([BLUE, RED, RED, RED])
            expect(band(person, OTHER_STEP)).toStrictEqual(BAND.map(() => RED))
          }
          expect(table.differences).toStrictEqual([])
          await table.rig.close()
        }
      })

      await it('changes several pictures as one step, here and at a friend', async () => {
        const table = await child(1)
        const { pictures: edits } = table.host.store
        const before = pictures(table.host)
        const nothing = { cells: [] }
        const change = new Map([
          [STEP, strokeOf(RED)],
          [STAND, strokeOf(BLUE)],
          [OTHER_STEP, nothing],
        ])
        expect(edits.changeAll(LAND, change) !== null).toBe(true)
        expect(edits.changeAll(LAND, new Map([[STAND, nothing]]))).toBe(null)
        expect(edits.changeAll(LAND, new Map([[999, strokeOf(RED)]]))).toBe(null)
        await table.quiet()
        for (const person of table.people) {
          const seen = BAND.map((x) => [STAND, STEP].map((id) => colour(person, x, ROW, at(id))))
          expect(seen).toStrictEqual(BAND.map(() => [BLUE, RED]))
        }
        expect([edits.canUndo(at(OTHER_STEP)), edits.undo(at(STEP)), edits.canUndo(at(STAND))]).toStrictEqual([
          false,
          true,
          false,
        ])
        await table.quiet()
        expect(table.people.map(pictures)).toStrictEqual([before, before])
        await table.rig.close()
      })

      await it('does not draw over what somebody drew on a step by hand, a friend or oneself', async () => {
        const table = await child(1)
        const figure = figureOf(table.host)
        for (const [i, { store }] of table.people.entries()) {
          store.pictures.change(at(STEP), { cells: [[BAND[i], ROW - 1, BLUE]] })
        }
        await table.quiet()
        for (const colour of [RED, null, '#ffcc33']) {
          table.host.store.pictures.change(figure, strokeOf(colour))
          await table.quiet()
          for (const person of table.people) {
            expect(band(person, STEP)).toStrictEqual([BLUE, BLUE, colour, colour])
            expect(band(person, OTHER_STEP)).toStrictEqual(BAND.map(() => colour))
          }
        }
        await table.rig.close()
      })

      await it('leaves a stroke on a step in that step', async () => {
        const table = await child(0)
        const [stand, , other] = pictures(table.host)
        table.host.store.pictures.change(at(STEP), strokeOf(RED))
        const now = pictures(table.host)
        expect([now[0], now[2]]).toStrictEqual([stand, other])
        await table.rig.close()
      })
    })

    await describe('the sheet of the large drawings', async () => {
      await it('is one of whoever draws, by their seat, and wide enough', async () => {
        const sheet = (id: string, columns = 8, side = 4) => ({
          data: { id, columns, spriteWidth: side, spriteHeight: side, sprites: [{ id: 0, col: 0, row: 0 }] },
        })
        const ids = ['own-pieces-seat-guest-ab', 'own-pieces-ab', 'own-pieces-seat-1', 'own-pieces-seat-12-ab']
        const tile = { picture: { data: new Uint8Array(64), width: 4, height: 4 } }
        const chosen = async (pictureTurn: PictureTurn | null, columns = 2, side = 4) => {
          let into: string | null = null
          const say = (id: string) => {
            into = id
            return Promise.resolve(null)
          }
          const store = {
            resource: { spriteSets: new Map(ids.map((id) => [id, sheet(id, 8, side)])) },
            sheets: { pictureTurn, addPictures: say },
            comingSheets: { import: ({ data }: { data: SpriteSetData }) => say(`new ${data.id}`) },
          }
          await keepPiece(store as never, { tiles: Array.from({ length: columns }, () => tile), columns })
          return into
        }
        const turns = [null, 'host', 'guest', 1, 12, 3] as const
        expect(await Promise.all(turns.map((turn) => chosen(turn)))).toStrictEqual([
          'own-pieces-ab',
          'own-pieces-ab',
          'own-pieces-seat-guest-ab',
          'own-pieces-seat-1',
          'own-pieces-seat-12-ab',
          'new own-pieces-seat-3',
        ])
        expect([await chosen(null, 9), await chosen(null, 2, 8)]).toStrictEqual(['new own-pieces', 'new own-pieces'])
      })
    })

    await describe('a map that is open', async () => {
      await it('shows what was drawn on its tiles', async () => {
        const table = await Table.with(0)
        const { host } = table
        const stage = await openStage(host.store.resource?.path ?? '')
        const [grass, waves] = [1, 4].map((spriteId) => ({ spriteSetId: LAND, spriteId }))
        /** The colours of a row of dots through the first six tiles, three of grass and three of waves. */
        const row = async () => {
          await stage.pass(50)
          const { pixels, width } = stage.look({ x: 0, y: 0, columns: 6, rows: 1 })
          return Array.from({ length: 96 }, (_, x) => colourAt({ data: pixels, width, height: 1 }, x, 0))
        }
        await stage.begin({ map: 'room' })
        const before = await row()
        const isFilled = (from: number, to: number, seen: readonly unknown[]) =>
          seen.slice(from, to).every((one) => one === RED)
        const line = { cells: Array.from({ length: 16 }, (_, x): ChangedPixel => [x, 0, RED]) }
        host.store.pictures.change(grass, line)
        await stage.engine.pictureChanged(LAND)
        const after = await row()
        expect(isFilled(0, 48, after)).toBe(true)
        expect(after.slice(48)).toStrictEqual(before.slice(48))
        host.store.pictures.change(waves, line)
        host.store.pictures.undo(grass)
        await stage.engine.pictureChanged(LAND)
        const last = await row()
        expect(isFilled(48, 96, last)).toBe(true)
        expect(last.slice(0, 48)).toStrictEqual(before.slice(0, 48))
        stage.close()
        await table.rig.close()
      })
    })

    await describe('a sheet of an open map that got one more picture', async () => {
      for (const [when, isReading] of [
        ['before its picture is read again', false],
        ['while its picture is read again', true],
      ] as const) {
        await it(`has a wall that came ${when}`, async () => {
          const table = await Table.with(0)
          const { store } = table.host
          const now = () => store.resource?.spriteSets.get(LAND)?.data
          const stage = await openStage(store.resource?.path ?? '')
          await stage.begin({ map: 'room' })
          const own = stage.engine.gameProjectResource?.spriteSets.get(LAND)
          const cut = () => Object.keys(own?.sprites ?? {}).length
          const before = cut()
          await store.sheets.addPictures(LAND, [{ id: 0, png: picture(dice(7), 16) }], () => {})
          const makeWall = () => {
            store.sheets.setTileCollision(LAND, 1, CollisionPreset.Wall)
            stage.engine.refreshTileSolidsForSpriteSet(LAND, now())
          }
          if (own && isReading) {
            const { takePictures } = own
            own.takePictures = (...args) => {
              const reading = takePictures.apply(own, args)
              makeWall()
              return reading
            }
          }
          const told = stage.engine.spriteSetsChanged(LAND, now)
          if (!isReading) makeWall()
          await told
          expect(own?.data.sprites.find(({ id }) => id === 1)?.solid).toBe(true)
          expect(cut()).toBe(before + 1)
          stage.close()
          await table.rig.close()
        })
      }

      await it('moves as soon as somebody says so', async () => {
        const table = await Table.with(0)
        const { store } = table.host
        const now = () => store.resource?.spriteSets.get(LAND)?.data
        const stage = await openStage(store.resource?.path ?? '')
        await stage.begin({ map: 'room' })
        const isMoving = () =>
          stage.engine.gameProjectResource?.spriteSets.get(LAND)?.sprites[PLACE.spriteId] instanceof MovingSprite
        const moves = { frames: [1, 2].map((spriteId) => ({ spriteId, duration: 250 })) }
        const moving = (data: SpriteSetData) => ({
          ...data,
          sprites: data.sprites.map((one) => (one.id === PLACE.spriteId ? { ...one, moves } : one)),
        })
        const seen = [isMoving()]
        for (const change of [moving, (data: SpriteSetData) => data]) {
          await stage.engine.spriteSetsChanged(LAND, () => {
            const data = now()
            return data && change(data)
          })
          seen.push(isMoving())
        }
        expect(seen).toStrictEqual([false, true, false])
        stage.close()
        await table.rig.close()
      })

      await it('has the hand where somebody put it, with and without a new picture', async () => {
        const table = await Table.with(0)
        const { store } = table.host
        const now = () => store.resource?.spriteSets.get(LAND)?.data
        const stage = await openStage(store.resource?.path ?? '')
        await stage.begin({ map: 'room' })
        const own = stage.engine.gameProjectResource?.spriteSets.get(LAND)
        const putHand = (x: number) => store.sheets.changePoints(LAND, now()?.points, { down: { hand: { x, y: 9 } } })
        putHand(3)
        await stage.engine.spriteSetsChanged(LAND, now)
        const first = own?.data.points
        await store.sheets.addPictures(LAND, [{ id: 0, png: picture(dice(7), 16) }], () => {})
        const told = stage.engine.spriteSetsChanged(LAND, now)
        putHand(5)
        await told
        const second = own?.data.points
        // A sheet that is gone by then says nothing about its hands.
        await stage.engine.spriteSetsChanged(LAND, () => undefined)
        expect([first, second, own?.data.points].map((points) => points?.down?.hand?.x)).toStrictEqual([3, 5, 5])
        stage.close()
        await table.rig.close()
      })
    })

    await describe('several people on one picture', async () => {
      await it('both keep their pixels when they draw in the same moment', async () => {
        const table = await Table.with(2)
        const { host, guests } = table
        const release = [table.rig.hold('host'), table.rig.hold('guest', guests[0].side)]
        draw(host, [0, 0, RED])
        draw(guests[0], [1, 0, BLUE])
        for (const carry of release) carry()
        await table.quiet()
        expect(table.people.map((one) => [colour(one, 0), colour(one, 1)])).toStrictEqual(
          table.people.map(() => [RED, BLUE]),
        )
        expect(table.differences).toStrictEqual([])
        await table.rig.close()
      })

      await it('see the same on a pixel both took, and the Undo of one shows what the other one drew', async () => {
        const table = await Table.with(2)
        const { host, guests } = table
        const release = [table.rig.hold('host'), table.rig.hold('guest', guests[0].side)]
        draw(host, [0, 0, RED])
        draw(guests[0], [0, 0, BLUE])
        for (const carry of release) carry()
        await table.quiet()
        const [winner] = new Set(table.people.map((one) => colour(one, 0)))
        expect(table.people.every((one) => colour(one, 0) === winner)).toBe(true)
        const [first, other] = winner === RED ? [host, BLUE] : [guests[0], RED]
        first.store.pictures.undo(PLACE)
        await table.quiet()
        expect(table.people.map((one) => colour(one, 0))).toStrictEqual(table.people.map(() => other))
        expect(table.differences).toStrictEqual([])
        await table.rig.close()
      })

      await it('take back only their own', async () => {
        const table = await Table.with(1)
        const { host, guests } = table
        const was = colour(host, 0)
        draw(host, [0, 0, RED])
        await table.quiet()
        expect(guests[0].store.pictures.canUndo(PLACE)).toBe(false)
        draw(guests[0], [1, 0, BLUE])
        await table.quiet()
        host.store.pictures.undo(PLACE)
        await table.quiet()
        expect(table.people.map((one) => [colour(one, 0), colour(one, 1)])).toStrictEqual([
          [was, BLUE],
          [was, BLUE],
        ])
        await table.rig.close()
      })

      await it('can still undo what they drew before a friend came in', async () => {
        const table = await Table.with(1, 1)
        const { host } = table
        const was = colour(host, 0)
        draw(host, [0, 0, RED])
        draw(table.guests[0], [0, 0, BLUE])
        await table.quiet()
        const eva = await table.join()
        expect(table.differences).toStrictEqual([])
        table.guests[0].store.pictures.undo(PLACE)
        await table.quiet()
        expect(colour(eva, 0)).toBe(RED)
        host.store.pictures.undo(PLACE)
        await table.quiet()
        expect(table.people.map((one) => colour(one, 0))).toStrictEqual([was, was, was])
        expect(table.differences).toStrictEqual([])
        await table.rig.close()
      })

      await it('meet on the same pixel when one of them makes the pictures wider meanwhile', async () => {
        const table = await Table.with(1)
        const { host, guests } = table
        const release = [table.rig.hold('host'), table.rig.hold('guest')]
        draw(host, [0, 0, RED])
        const isWider = guests[0].store.sheets.addPictures(LAND, [{ id: 0, png: picture(dice(3), 20) }], () => {})
        draw(host, [1, 0, BLUE])
        for (const carry of release) carry()
        await isWider
        await table.quiet()
        // The cells got 2 px wider on both sides.
        expect(table.people.map((one) => [colour(one, 2), colour(one, 3)])).toStrictEqual([
          [RED, BLUE],
          [RED, BLUE],
        ])
        host.store.pictures.undo(PLACE)
        await table.quiet()
        expect(colour(guests[0], 3) === BLUE).toBe(false)
        expect(table.differences).toStrictEqual([])
        await table.rig.close()
      })

      await it('are not disturbed by an edit that is none', async () => {
        const table = await Table.with(0)
        const { host } = table
        const before = all(host, 9)
        const stroke = { ...PLACE, edit: 'x-1', turn: 0, pixels: [[RED, 0, 0, 0]] }
        const wrong = [
          { ...stroke, spriteId: 900 },
          { ...stroke, spriteId: '9' },
          { ...stroke, spriteSetId: '../../secret' },
          { ...stroke, edit: 7 },
          { ...stroke, turn: -1 },
          { ...stroke, turn: 'now' },
          { ...stroke, pixels: 'all' },
          { ...stroke, pixels: [['red', 0, 0, 0]] },
          { ...PLACE, edit: 'never-heard-1', isOn: false },
        ] as unknown as SpriteSetPixelsOp['payload'][]
        for (const payload of wrong) {
          host.store.applyRemoteProjectOp(createSpriteSetPixelsOp({ peerId: 'x', seq: 0, ...payload }))
        }
        host.store.pictures.takeOver([null, { ...PLACE, history: { ground: 1 } }, { spriteSetId: LAND }])
        expect(all(host, 9)).toStrictEqual(before)
        await table.rig.close()
      })
    })
  })
}
