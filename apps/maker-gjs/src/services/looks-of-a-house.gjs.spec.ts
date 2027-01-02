/** A house somebody drew comes in several colours: chosen on its page, kept on its sheet, known on a map. */

import { describe, expect, it, on } from '@gjsify/unit'
import { colourAt, isSamePicture, type Picture, tilesOfPicture } from '@pixelrpg/drawing'
import { type Hut, hut } from '@pixelrpg/drawing/huts'
import { buildingsIn, buildingStamp, isSheetBuilding, namedBuildingsOf } from '@pixelrpg/engine'

import { keepPull, MadeOfPicture, mapsInLook, pictureAt } from './keep-pull.ts'
import { looksHost } from './looks.fixture.ts'
import { keepPiece } from './own-pieces.ts'
import { lookIds } from './pull-on-sheet.ts'
import { PullInWork } from './pull-in-work.ts'
import type { Person } from './random-game.test-data.ts'
import { Two } from './two-people.test-data.ts'

const [ROOF, WALL] = ['#c84a3e', '#e8cfa0']
/** In the middle of the roof, and the wall left of the door, in dots of the picture. */
const ON_ROOF = [40, 10] as const
const ON_WALL = [24, 50] as const
const HUT: Hut = { columns: 5, rows: 4, door: 2, windows: [1] }

/** Two people in a game with a hut somebody drew. */
async function atHut(drawn: Hut = HUT) {
  const two = await Two.meet()
  const { store } = two.host
  const tiles = tilesOfPicture(hut(drawn), { width: 16, height: 16 }).map((picture) => ({
    picture,
    like: { solid: true },
  }))
  const place = await keepPiece(store, { tiles, columns: drawn.columns, above: 1 })
  if (!place) throw new Error('The hut was not kept')
  await two.quiet()
  const there = (person: Person) => {
    const now = pictureAt(person.store, place)
    if (!now) throw new Error('The hut is gone')
    return now
  }
  const sheet = ({ store }: Person) => store.resource?.spriteSets.get(place.spriteSetId)?.data ?? null
  return {
    two,
    place,
    there,
    sheet,
    open(person: Person) {
      const host = looksHost((name) => mapsInLook(person.store, there(person), name))
      const work = new PullInWork(there(person), host)
      const cards = () => work.onPage().looks?.cards ?? []
      return {
        work,
        cards,
        chosen: () => cards().flatMap(({ isChosen, name }) => (isChosen ? [name] : [])),
        tap: (name: string) => work.tapLook(cards().findIndex((one) => one.name === name)),
        done: () => keepPull(person.store, place, work.pulled, 'Hut'),
      }
    },
    building: (person: Person) => buildingsIn(sheet(person) ?? { buildings: [] })[0],
    /** The picture in each look, as the sheet has it. */
    looks(person: Person): Picture[] {
      const now = there(person)
      const pictures = tilesOfPicture(now.more?.picture ?? now.picture, { width: 16, height: 16 })
      return [...lookIds(now).values()].map((ids) => {
        const data = new Uint8Array(now.picture.width * now.picture.height * 4)
        now.sprites.forEach(({ id }, at) => {
          const own = now.more?.sprites.findIndex((one) => one.id === ids.get(id)) ?? -1
          const [left, top] = [(at % now.piece.columns) * 16, Math.floor(at / now.piece.columns) * 16]
          for (let y = 0; y < 16; y++) {
            data.set(pictures[own].data.subarray(y * 64, y * 64 + 64), ((top + y) * now.picture.width + left) * 4)
          }
        })
        return { ...now.picture, data, stride: now.picture.width * 4 }
      })
    },
    /** A house in look `colour` stands on the first map. */
    paint(person: Person, colour: number) {
      const [building] = namedBuildingsOf(sheet(person)!)
      const { piece } = buildingStamp(
        { plan: building.plan, spriteSetId: place.spriteSetId, colours: [colour] },
        { columns: 7, rows: 4 },
      )
      const [map] = person.store.mapDatas()
      map.layers[0].sprites = piece.layers.flatMap(({ cells }) =>
        cells.flatMap((cell, at) =>
          cell.map(({ spriteId }) => ({
            x: at % 7,
            y: Math.floor(at / 7),
            spriteId,
            spriteSetId: place.spriteSetId,
          })),
        ),
      ) as never
      return map.name?.trim() || map.id
    },
  }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('a house in other colours', async () => {
      await it('is not there for whoever chooses none: the sheet is as if nobody had asked', async () => {
        const [plain, looked] = [await atHut(), await atHut()]
        await plain.open(plain.two.host).done()
        const page = looked.open(looked.two.host)
        expect([page.cards().length, page.chosen()]).toStrictEqual([6, []])
        page.tap('roof blue')
        page.tap('roof blue')
        page.work.tapOwnLook()
        page.work.tapOwnLook()
        await page.done()
        expect('colours' in looked.building(looked.two.host)).toBe(false)
        const said = (game: typeof plain) => ({ ...game.sheet(game.two.host), id: '', image: null })
        expect(said(looked)).toStrictEqual(said(plain))
      })

      await it('is one step with the pull, friends have it too, and one Undo takes all of it', async () => {
        const { two, open, building, sheet, looks, there } = await atHut()
        // The room that was made on the sheet stays, as with any picture that is taken out.
        const said = (person: Person) => JSON.stringify({ ...sheet(person), rows: 0 })
        const before = said(two.host)
        const page = open(two.host)
        page.tap('roof green')
        page.tap('wall blue')
        const kept = await page.done()
        await two.quiet()
        for (const person of [two.host, two.guest]) {
          const now = building(person)
          expect([isSheetBuilding(now), now.colours?.[0].names]).toStrictEqual([
            true,
            ['Drawn', 'roof green', 'wall blue'],
          ])
          const [green, blue] = looks(person)
          const roofs = [green, blue].map((one) => colourAt(one, ...ON_ROOF) === ROOF)
          const walls = [green, blue].map((one) => colourAt(one, ...ON_WALL) === WALL)
          expect([roofs, walls]).toStrictEqual([
            [false, true],
            [true, false],
          ])
        }
        // Nobody walks through a green house either.
        expect(there(two.host).more?.sprites.every(({ solid }) => solid)).toBe(true)
        expect(await kept?.undo()).toBe(true)
        await two.quiet()
        for (const person of [two.host, two.guest]) expect(said(person)).toBe(before)
      })

      await it('opens again with what was chosen, and a second tap takes it off the sheet', async () => {
        const { two, open, building, sheet } = await atHut()
        const first = open(two.host)
        for (const name of ['roof green', 'wall blue']) first.tap(name)
        await first.done()
        const count = sheet(two.host)?.sprites.length ?? 0
        const again = open(two.host)
        expect([again.chosen(), again.cards().length]).toStrictEqual([['roof green', 'wall blue'], 8])
        // The first one has it on the large picture.
        again.tap('roof green')
        expect([again.work.shownLook, again.chosen()]).toStrictEqual(['roof green', ['roof green', 'wall blue']])
        again.tap('roof green')
        expect(again.work.shownLook).toBe('wall blue')
        await again.done()
        expect(building(two.host).colours?.[0].names).toStrictEqual(['Drawn', 'wall blue'])
        expect(sheet(two.host)?.sprites.length).toBe(count - 20)
      })

      await it('opens in the look the hand has, and only that card is marked', async () => {
        const { two, there, open } = await atHut()
        const first = open(two.host)
        for (const name of ['roof green', 'wall blue']) first.tap(name)
        await first.done()
        for (const [look, name] of [null, 'roof green', 'wall blue'].entries()) {
          const work = new PullInWork(there(two.host), looksHost(), look)
          const marked = work.onPage().looks?.cards.flatMap((one) => (one.isShown ? [one.name] : []))
          expect([work.shownLook, marked]).toStrictEqual([name, name === null ? [] : [name]])
        }
      })

      await it('keeps the colour of a house that stands: its tiles stay, and it cannot be taken away', async () => {
        const { two, open, building, paint, place } = await atHut()
        const first = open(two.host)
        first.tap('roof green')
        await first.done()
        const tiles = building(two.host).colours?.[0].tiles[1].toSorted()
        const map = paint(two.host, 1)
        const again = open(two.host)
        again.tap('wall blue')
        again.tap('roof green')
        expect(again.cards().find(({ name }) => name === 'roof green')).toMatchObject({ isChosen: true, maps: [map] })
        await again.done()
        const now = building(two.host).colours?.[0]
        expect(now?.tiles[now.names.indexOf('roof green')].toSorted()).toStrictEqual(tiles)
        // Painted while somebody had the page open, and had taken it away there.
        const late = { ...open(two.host).work.pulled, looks: undefined }
        await keepPull(two.host.store, place, late, 'Hut')
        expect(building(two.host).colours?.[0].names).toStrictEqual(['Drawn', 'roof green'])
      })

      await it('goes along when somebody draws on the house, by strokes that reach a friend', async () => {
        const { two, place, open, looks } = await atHut()
        const page = open(two.host)
        for (const name of ['roof green', 'wall blue']) page.tap(name)
        await page.done()
        await two.quiet()
        const made = new MadeOfPicture(two.guest.store, place)
        // A shadow on the roof, a flower that has nothing to do with it, and a chimney where there was air.
        const cells = [
          [40, 10, '#a83028'],
          [24, 50, '#e868c0'],
          [0, 0, ROOF],
        ] as const
        two.guest.store.pictures.change(place, { cells: [...cells] })
        made.keepUp()
        await two.quiet()
        for (const person of [two.host, two.guest]) {
          const [green, blue] = looks(person)
          expect([colourAt(green, 24, 50), colourAt(blue, 24, 50)]).toStrictEqual(['#e868c0', '#e868c0'])
          expect([colourAt(blue, 40, 10), colourAt(blue, 0, 0)]).toStrictEqual(['#a83028', ROOF])
          expect(colourAt(green, 0, 0)).toBe(colourAt(green, 42, 10))
          expect([ROOF, '#a83028'].includes(colourAt(green, 40, 10) ?? '')).toBe(false)
        }
      })

      await it('is told apart by the one tile there is room for on the Brush page', async () => {
        const { two, open, building, there } = await atHut()
        const page = open(two.host)
        for (const name of ['roof green', 'wall blue']) page.tap(name)
        await page.done()
        const first = building(two.host).colours?.[0].tiles.map(([tile]) => tile) ?? []
        const { sprites, more, picture } = there(two.host)
        const tile = { width: 16, height: 16 }
        const all = [...tilesOfPicture(picture, tile), ...tilesOfPicture(more?.picture ?? picture, tile)]
        const ids = [...sprites, ...(more?.sprites ?? [])].map(({ id }) => id)
        const [drawn, green, blue] = first.map((id) => all[ids.indexOf(id)])
        expect([isSamePicture(drawn, green), isSamePicture(drawn, blue), isSamePicture(green, blue)]).toStrictEqual([
          false,
          false,
          false,
        ])
      })

      await it('has the pieces the app painted in every colour', async () => {
        const { two, open, building } = await atHut({ columns: 3, rows: 3, door: 1 })
        const page = open(two.host)
        page.tap('roof blue')
        const wide = page.work.onPage().shape.picture({ wider: 2, taller: 0 })
        const row = Array.from({ length: wide.width - 20 }, (_, x) => colourAt(wide, x + 10, 10))
        expect(new Set(row).size).toBe(1)
        expect(row[0] === ROOF).toBe(false)
        await page.done()
        const [colours] = building(two.host).colours ?? []
        expect(colours.tiles[0].length).toBe(new Set(building(two.host).tiles.flat(2)).size)
      })

      await it('can be mixed part by part, and is one colour more and not two', async () => {
        const { two, open } = await atHut()
        const { work, chosen, done } = open(two.host)
        work.tapOwnLook()
        expect(work.onPage().looks?.mixes?.map(({ part, colour }) => [part, colour])).toStrictEqual([
          ['roof', ROOF],
          ['wall', WALL],
          ['door', '#805232'],
        ])
        work.takeColour('roof', '#123456')
        work.takeColour('door', '#ffffff')
        expect(chosen().length).toBe(1)
        expect(work.onPage().looks?.mixes?.map(({ colour }) => colour)).toStrictEqual(['#123456', WALL, '#ffffff'])
        work.tapOwnLook()
        work.tapOwnLook()
        work.takeColour('wall', '#00ff00')
        expect(chosen().length).toBe(2)
        await done()
        const names = open(two.host).chosen()
        expect(names.length).toBe(2)
      })

      await it('has its windows come again in every colour, for a friend as well, and one Undo takes both back', async () => {
        const { two, open, building, looks } = await atHut()
        const { work, tap, done } = open(two.host)
        const ask = () => work.onPage().windows
        expect(ask()?.comeAgain).toBe(false)
        expect(ask()?.without.width).toBe(ask()?.withThem.width)
        work.tapWindows(true)
        tap('roof green')
        expect(ask()?.comeAgain).toBe(true)
        const kept = await done()
        await two.quiet()
        for (const person of [two.host, two.guest]) {
          const now = building(person)
          expect([now.wider, now.columns, looks(person).length]).toStrictEqual([[2, 3], [0, 1, 4, 5, 6], 1])
          expect(now.colours?.[0].tiles[0].length).toBe(20)
        }
        const again = open(two.guest).work
        expect(again.onPage().windows?.comeAgain).toBe(true)
        again.tapWindows(false)
        expect([again.pulled.plan.wider, again.pulled.plan.columns]).toStrictEqual([[3], undefined])
        expect(await kept?.undo()).toBe(true)
        await two.quiet()
        expect([building(two.host), building(two.guest)]).toStrictEqual([undefined, undefined])
      })

      await it('is not asked about its windows where none can come again', async () => {
        for (const drawn of [
          { columns: 5, rows: 4, door: 2 },
          { columns: 3, rows: 3, door: 1 },
        ]) {
          const { two, open } = await atHut(drawn)
          expect(open(two.host).work.onPage().windows).toBe(null)
        }
      })

      await it('keeps what was said of its rows and its door when its windows are asked about', async () => {
        const { two, open } = await atHut()
        const { work } = open(two.host)
        work.tapRow(1)
        const { taller } = work.pulled.plan
        work.tapWindows(true)
        work.tapWindows(true)
        expect([work.pulled.plan.taller, work.pulled.plan.door]).toStrictEqual([taller, { x: 4, y: 3 }])
        work.tapWindows(false)
        expect([work.pulled.plan.taller, work.pulled.plan.door]).toStrictEqual([taller, { x: 2, y: 3 }])
      })

      await it('is not offered where there is no door, and is back with it', async () => {
        const { two, open } = await atHut()
        const { work, tap, chosen } = open(two.host)
        tap('roof blue')
        work.tapDoor(2, 3)
        expect([work.onPage().looks, work.pulled.looks]).toStrictEqual([null, undefined])
        work.tapDoor(2, 3)
        expect(chosen()).toStrictEqual(['roof blue'])
      })

      await it('comes onto the page of somebody else, beside what they chose', async () => {
        const { two, open, there } = await atHut()
        const [mine, yours] = [open(two.guest), open(two.host)]
        mine.tap('roof green')
        yours.tap('wall blue')
        await yours.done()
        await two.quiet()
        mine.work.follow(there(two.guest))
        expect(mine.chosen().toSorted()).toStrictEqual(['roof green', 'wall blue'])
      })

      await it('leaves alone what somebody drew in one colour only', async () => {
        const { two, place, open, looks, there } = await atHut()
        const page = open(two.host)
        page.tap('roof green')
        await page.done()
        const [ids] = lookIds(there(two.host)).values()
        const tile = ids.get(there(two.host).sprites[2].id) ?? -1
        two.host.store.pictures.change(
          { spriteSetId: place.spriteSetId, spriteId: tile },
          { cells: [[8, 8, '#ffffff']] },
        )
        const before = looks(two.host)[0]
        const again = open(two.host)
        again.work.tapRow(1)
        await again.done()
        expect([isSamePicture(looks(two.host)[0], before), colourAt(before, 40, 8)]).toStrictEqual([true, '#ffffff'])
      })
    })
  })
}
