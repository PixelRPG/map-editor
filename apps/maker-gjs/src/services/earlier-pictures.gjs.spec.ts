/** How pictures used to be, out of real files. GJS only: the node target stubs `gi`. */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { type ChangedPixel, colourAt, packedChange, type Picture } from '@pixelrpg/drawing'
import { createSpriteSetPixelsOp } from '@pixelrpg/engine'

import { EarlierDays } from './earlier-days.ts'
import { earlierPictures } from './earlier-pictures.ts'
import { readBinaryFile } from './file-io.ts'
import { KeptGames } from './kept-games.ts'
import { movesInGame } from './moves-in-game.ts'
import type { FigurePlace, PicturePlace, PiecePlace } from './picture-edits.ts'
import { DrawnPictures, PictureKeeper, sheetFiles, sheetPicture } from './picture-keeper.ts'
import { gameOnDisk, LAND, personOf } from './random-game.test-data.ts'
import type { Side } from './two-games.test-data.ts'

const [RED, BLUE, GREEN] = ['#d2504f', '#3a6fb0', '#44aa55']
const DAY = 24 * 60 * 60 * 1000
const PLACE = { spriteSetId: LAND, spriteId: 9 }

type Kept = ReturnType<NonNullable<NonNullable<Parameters<typeof earlierPictures>[2]>['shipped']>>

/** A game on disk with somebody who draws in it; `open` is the app started anew `days` later. */
async function world() {
  const root = GLib.dir_make_tmp('pixelrpg-earlier-XXXXXX')
  const resource = await gameOnDisk()
  const path = resource.path
  const { store } = personOf({ resource, histories: {} } as unknown as Side)
  const clock = { now: Date.now() }
  const games = new KeptGames(() => root)
  const openDays = () => new EarlierDays(games, { now: () => clock.now, isOwn: () => true, later: (work) => work() })
  new PictureKeeper(store, openDays(), games)
  const earlier = (papers: readonly (PicturePlace | PiecePlace | FigurePlace)[] = [PLACE], shipped: Kept = null) => {
    const source = earlierPictures(store, papers, {
      days: openDays,
      drawn: (of) => new DrawnPictures(of, games),
      isOwn: () => true,
      shipped: () => shipped,
    })
    if (!source) throw new Error('an own game has earlier versions')
    return source
  }
  return {
    store,
    path,
    clock,
    openDays,
    earlier,
    sheet: () => {
      const data = resource.spriteSets.get(LAND)?.data
      if (!data) throw new Error('the game has this sheet')
      return data
    },
    open(days = 0) {
      clock.now += days * DAY
      store.setProject(store.project)
    },
    draw: (colour: string, x = 0, place: PicturePlace = PLACE) =>
      store.pictures.change(place, { cells: [[x, 0, colour] as ChangedPixel] }),
    now: (place: PicturePlace = PLACE, x = 0) => {
      const now = store.pictures.read(place)
      return now && colourAt(now, x, 0)
    },
  }
}

const first = ({ pictures }: { readonly pictures: readonly Picture[] }, x = 0) => colourAt(pictures[0], x, 0)

export default async () => {
  await on('Gjs', async () => {
    await describe('how a picture used to be', async () => {
      await it('is there once somebody drew, as it was before each time the game was opened', async () => {
        const w = await world()
        const before = w.now()
        expect([w.earlier().isThere(), w.earlier().read()]).toStrictEqual([false, []])
        w.draw(RED)
        w.draw(BLUE)
        w.open()
        w.draw(GREEN)
        const source = w.earlier()
        expect(source.isThere()).toBe(true)
        // Not each stroke: that is what the undo is for.
        expect(source.read().map((one) => first(one))).toStrictEqual([BLUE, before])
        // The picture beside it looks as it always did.
        expect(w.earlier([{ ...PLACE, spriteId: 10 }]).isThere()).toBe(false)
      })

      await it('comes back in one step, and the one that was left is the first then', async () => {
        const w = await world()
        const before = w.now()
        w.draw(RED)
        const source = w.earlier()
        const [version] = source.read()
        const left = source.take(version.id)
        expect([w.now(), left && first(left), left?.name]).toStrictEqual([before, RED, 'Just now'])
        expect(source.read().map((one) => first(one))).toStrictEqual([RED, before])
        expect([w.store.pictures.undo(PLACE), w.now()]).toStrictEqual([true, RED])
      })

      await it('brings back the picture alone, and how it moves stays as it is', async () => {
        const w = await world()
        const before = w.now()
        const moves = movesInGame(w.store, PLACE)
        w.draw(RED)
        moves?.choose({ way: 'sways', speed: 'slow' })
        const source = w.earlier()
        source.take(source.read()[0].id)
        expect([w.now(), moves?.read()]).toStrictEqual([before, { way: 'sways', speed: 'slow' }])
        // And to choose how it moves is no other picture of it.
        expect(source.read().length).toBe(2)
      })

      await it('is the one of a day that was kept with its files, by the name of the day', async () => {
        const w = await world()
        const days = w.openDays()
        days.open(w.path)
        w.clock.now += 2 * DAY
        days.beforeSave()
        // A sheet that looks the same at the end of a day and before the next stroke is there once.
        w.draw(RED)
        const names = w
          .earlier()
          .read()
          .map(({ name }) => name)
        expect([names.length, names[0]?.includes(':')]).toStrictEqual([1, false])
      })

      await it('goes after a month', async () => {
        const w = await world()
        w.draw(RED)
        w.clock.now += 31 * DAY
        expect([w.earlier().isThere(), w.earlier().read()]).toStrictEqual([false, []])
      })

      await it('goes to a friend who plays as it is on the disk, and never another file', async () => {
        const w = await world()
        const file = `${GLib.path_get_dirname(w.path)}/${sheetFiles(w.store, LAND)?.image}`
        const before = sheetPicture(w.store, LAND)
        expect([...(before?.slice(1, 4) ?? [])].map((byte) => String.fromCharCode(byte)).join('')).toBe('PNG')
        w.draw(RED)
        expect(sheetPicture(w.store, LAND)).toStrictEqual(readBinaryFile(file))
        expect(sheetPicture(w.store, 'nobody')).toBe(null)
        const secret = `${GLib.path_get_dirname(w.path)}/secret.txt`
        GLib.file_set_contents(secret, 'mine')
        GLib.unlink(file)
        GLib.file_set_contents(file, 'no picture')
        expect(sheetPicture(w.store, LAND)).toBe(null)
        GLib.unlink(file)
        Gio.File.new_for_path(file).make_symbolic_link(secret, null)
        expect(sheetPicture(w.store, LAND)).toBe(null)
      })

      await it('leaves out a sheet with other tiles, another name or without the picture', async () => {
        const w = await world()
        w.draw(RED)
        const files = sheetFiles(w.store, LAND)
        expect(files).toStrictEqual({ descriptor: 'spritesets/terrain.json', image: 'spritesets/terrain.png' })
        const descriptor = `${GLib.path_get_dirname(w.path)}/${files?.descriptor}`
        const shipped = JSON.parse(read(descriptor))
        const imagePath = `${GLib.path_get_dirname(w.path)}/${files?.image}`
        w.draw(BLUE)
        const readWith = (changes: object) =>
          w
            .earlier([PLACE], { data: { ...shipped, id: w.sheet().id, ...changes }, imagePath })
            .read()
            .map(({ name }) => name)
        expect(readWith({}).at(-1)).toBe('At first')
        expect(readWith({ spriteWidth: 8 })).not.toContain('At first')
        expect(readWith({ id: 'another' })).not.toContain('At first')
        expect(readWith({ sprites: shipped.sprites.filter(({ id }: { id: number }) => id !== 9) })).not.toContain(
          'At first',
        )
      })

      await it('has the beginning of a sheet of ours for ever, once somebody drew on it', async () => {
        const w = await world()
        const image = `${GLib.dir_make_tmp('pixelrpg-pack-XXXXXX')}/land.png`
        const files = sheetFiles(w.store, LAND)
        const bytes = readBinaryFile(`${GLib.path_get_dirname(w.path)}/${files?.image}`) as Uint8Array
        GLib.file_set_contents(image, bytes)
        const shipped = { data: w.sheet(), imagePath: image }
        const before = w.now()
        expect(w.earlier([PLACE], shipped).isThere()).toBe(false)
        w.draw(RED)
        w.clock.now += 100 * DAY
        const source = w.earlier([PLACE], shipped)
        expect([source.isThere(), source.read().map((one) => [one.name, first(one)])]).toStrictEqual([
          true,
          [['At first', before]],
        ])
      })

      await it('brings a figure back with the steps that are on no paper, and a picture of tiles whole', async () => {
        const w = await world()
        const step = { ...PLACE, spriteId: 12 }
        const figure = { ...PLACE, along: [{ spriteId: 12, how: { row: 0, column: 0 } }] } as unknown as FigurePlace
        const before = [w.now(), w.now(step)]
        w.draw(RED)
        w.draw(RED, 0, step)
        const source = w.earlier([figure])
        source.take(source.read()[0].id)
        expect([w.now(), w.now(step)]).toStrictEqual(before)
        w.store.pictures.undo(PLACE)
        expect([w.now(), w.now(step)]).toStrictEqual([RED, RED])

        const piece = { spriteSetId: LAND, spriteIds: [9, 12], columns: 2 }
        const both = w.earlier([piece])
        const [version] = both.read()
        expect([version.pictures[0].width, first(version, 16)]).toStrictEqual([32, before[1]])
      })

      await it('keeps what was there before a friend drew', async () => {
        const w = await world()
        const before = w.now()
        // Counted from the middle of the tile, as it travels.
        const pixels = packedChange({ cells: [[-8, 0, RED]] })
        w.store.pictures.receive(
          createSpriteSetPixelsOp({ peerId: 'friend', seq: 1, ...PLACE, edit: 'friend-1', turn: 1, pixels }),
        )
        expect(w.now()).toBe(RED)
        expect(
          w
            .earlier()
            .read()
            .map((one) => first(one)),
        ).toStrictEqual([before])
      })
    })
  })
}

const read = (path: string) => new TextDecoder().decode(GLib.file_get_contents(path)[1])
