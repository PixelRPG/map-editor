/** Two people at the page that says how a picture gets larger, with real stores, files and a session. */

import { describe, expect, it, on } from '@gjsify/unit'
import { type ChangedPixel, colourAt, isSamePicture, pulledLine } from '@pixelrpg/drawing'
import { buildingsIn } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { keepPull, MadeOfPicture, pictureAt } from './keep-pull.ts'
import { looksHost } from './looks.fixture.ts'
import { takePieceOut } from './piece-on-sheet.ts'
import { PullInWork } from './pull-in-work.ts'
import { pullNow } from './pull-on-sheet.ts'
import { piecesOf } from './pulled-picture.ts'
import type { Person } from './random-game.test-data.ts'
import { Two } from './two-people.test-data.ts'

const RED = '#d2504f'
/** Two plain halves with a dark line at a part of both ends: no column of it fits beside itself, and there is no door. */
const PLAIN = Array.from({ length: 32 * 32 }, (_, at): ChangedPixel => {
  const [x, y] = [at % 32, Math.floor(at / 32)]
  const isEdge = (x === 0 || x === 31) && y >= 4 && y < 10
  return [x, y, isEdge ? '#111111' : x < 16 ? '#e8cfa0' : '#ceb080']
})

/** Two people in a game with one picture of two by two tiles. */
async function atOnePicture() {
  const two = await Two.meet()
  const spriteSetId = await two.sheet()
  two.host.store.sheets.mutateSpriteSetData(spriteSetId, (draft) => {
    draft.pieces = [{ col: 0, row: 0, columns: 2, rows: 2 }]
  })
  const place = { spriteSetId, spriteIds: [0, 1, 2, 3], columns: 2 }
  two.host.store.pictures.change(place, { cells: PLAIN })
  await two.quiet()
  const there = ({ store }: Person) => pictureAt(store, place)
  return {
    two,
    place,
    there,
    /** The page, which hears of what the other one does as the dialog does. */
    open({ store }: Person) {
      const on = there({ store } as Person)
      if (!on) throw new Error('No picture to open the page for')
      const work = new PullInWork(on, looksHost())
      let isGone = false
      const look = () => {
        const now = pictureAt(store, place)
        if (now) work.follow(now)
        else isGone = true
      }
      store.on('picture-changed', look)
      store.on('sprite-sets-changed', look)
      return {
        work,
        isGone: () => isGone,
        done: (name = 'Hut') => keepPull(store, place, work.pulled, name),
      }
    },
    buildings: ({ store }: Person) => {
      const data = store.resource?.spriteSets.get(spriteSetId)?.data
      return data ? buildingsIn(data) : []
    },
    tiles: ({ store }: Person) => store.resource?.spriteSets.get(spriteSetId)?.data?.sprites.map(({ id }) => id) ?? [],
  }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('how a picture gets larger, kept in a game', async () => {
      await it('is one step: the undo takes the pieces the app painted with it, and the picture never changes', async () => {
        const { two, open, there, buildings, tiles } = await atOnePicture()
        const [before, start] = [tiles(two.host), there(two.host)?.picture]
        const kept = await open(two.host).done()
        const now = there(two.host)
        expect([buildings(two.host).length, now?.more?.sprites.length, tiles(two.host).length]).toStrictEqual([1, 2, 6])
        expect(isSamePicture(now?.picture ?? pulledLine(start!, 0, 1), start!)).toBe(true)
        await two.quiet()
        expect(buildings(two.guest)).toStrictEqual(buildings(two.host))
        expect(await kept?.undo()).toBe(true)
        await two.quiet()
        for (const person of [two.host, two.guest]) {
          expect([buildings(person), tiles(person)]).toStrictEqual([[], before])
        }
      })

      await it('opens again as it was kept, and leaves the pieces a map shows when it is no more', async () => {
        const { two, open, there, buildings, place, tiles } = await atOnePicture()
        await open(two.host).done('Mill')
        const on = there(two.host)
        expect([on?.building?.name, on && pullNow(on)?.plan.wider]).toStrictEqual(['Mill', [1]])
        const again = open(two.host)
        expect(again.work.onPage().pieces).toBe(1)
        const [painted] = on?.more?.sprites ?? []
        two.host.store.mapDatas()[0].layers[0].sprites = [
          { x: 0, y: 0, spriteId: painted.id, spriteSetId: place.spriteSetId },
        ] as never
        await keepPull(two.host.store, place, null, '')
        expect([buildings(two.host), tiles(two.host)]).toStrictEqual([[], [0, 1, 2, 3, painted.id]])
      })
    })

    await describe('two people at the same page', async () => {
      for (const [first, then] of [
        ['host', 'guest'],
        ['guest', 'host'],
      ] as const) {
        await it(`who are done in the same moment have made one and not two, the ${first} heard first`, async () => {
          const { two, open, there, buildings } = await atOnePicture()
          const [ofHost, ofGuest] = [open(two.host), open(two.guest)]
          ofGuest.work.tapRow(0)
          two.hold('host')
          two.hold('guest')
          await ofHost.done('Hut')
          await ofGuest.done('Mill')
          await two.hear(first)
          await two.hear(then)
          await two.quiet()
          const [[host, ...more], guest] = [buildings(two.host), buildings(two.guest)]
          expect([more, guest]).toStrictEqual([[], [host]])
          // Whoever won, all its pieces are there, and look like it.
          for (const person of [two.host, two.guest]) {
            const on = there(person)
            const pulled = on && pullNow(on)
            expect(pulled && piecesOf(pulled).used.length).toBe(1)
            expect([on?.building?.name, there(two.host)?.building?.name]).toStrictEqual([host.name, host.name])
          }
        })
      }

      await it('take up what the other one said, until they said something themselves', async () => {
        const { two, open } = await atOnePicture()
        const [looking, saying, other] = [open(two.guest), open(two.guest), open(two.host)]
        saying.work.tapRow(1)
        other.work.tapRow(0)
        await other.done()
        await two.quiet()
        expect([looking, saying].map(({ work }) => work.pulled.plan.taller)).toStrictEqual([[0, 1], []])
      })

      await it('see the picture as the other one draws it, and its pieces are made of that', async () => {
        const { two, open, place, there } = await atOnePicture()
        const page = open(two.guest)
        page.work.tapRow(0)
        two.host.store.pictures.change(place, { cells: [[15, 3, RED]] })
        await until(() => colourAt(page.work.onPage().picture, 15, 3) === RED)
        // The piece in the middle is the line before it.
        expect(colourAt(page.work.onPage().picture, 20, 3)).toBe(RED)
        await page.done()
        await two.quiet()
        const pieces = there(two.host)?.more?.picture
        expect(pieces && colourAt(pieces, 7, 3)).toBe(RED)
      })

      await it('cannot keep one the other took away meanwhile, and nothing of it is left', async () => {
        const { two, open, there, buildings, tiles } = await atOnePicture()
        const page = open(two.guest)
        takePieceOut(two.host.store, there(two.host)!)
        await until(() => page.isGone())
        expect(await page.done()).toBe(null)
        await two.quiet()
        for (const person of [two.host, two.guest]) {
          expect([buildings(person), tiles(person)]).toStrictEqual([[], []])
        }
      })
    })

    await describe('the pieces the app painted beside a picture', async () => {
      await it('are like it again once somebody drew on it, whoever it was', async () => {
        const { two, open, place, there } = await atOnePicture()
        await open(two.host).done()
        await two.quiet()
        const ids = there(two.host)?.more?.sprites.map(({ id }) => id)
        for (const [person, colour] of [
          [two.guest, RED],
          [two.host, '#3584e4'],
        ] as const) {
          const beside = new MadeOfPicture(person.store, place)
          person.store.pictures.change(place, { cells: [[15, 3, colour]] })
          beside.keepUp()
          await two.quiet()
          for (const { store } of [two.host, two.guest]) {
            const on = pictureAt(store, place)
            expect(on?.more?.sprites.map(({ id }) => id)).toStrictEqual(ids)
            expect(on?.more && colourAt(on.more.picture, 0, 3)).toBe(colour)
          }
        }
      })

      await it('stay as they are where somebody drew them', async () => {
        const { two, open, place, there } = await atOnePicture()
        const page = open(two.host)
        const own = pulledLine(page.work.pulled.tiles[0], 0, 16)
        const tall = { ...own, height: 32, data: new Uint8Array([...own.data, ...own.data]) }
        page.work.drawPieces(new Map([[1, tall]]))
        expect(page.work.onPage().arePiecesOwn).toBe(true)
        await page.done()
        const beside = new MadeOfPicture(two.host.store, place)
        two.host.store.pictures.change(place, { cells: [[15, 3, RED]] })
        beside.keepUp()
        const kept = there(two.host)?.more?.picture
        expect(kept && isSamePicture(kept, tall)).toBe(true)
      })
    })
  })
}
