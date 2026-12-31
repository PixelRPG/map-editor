/**
 * Several people draw on one picture of a sheet: real files, and a line that
 * carries only when it is told to. GJS only: the node target stubs `gi`.
 */

import { describe, expect, it, on } from '@gjsify/unit'
import type { ChangedPixel } from '@pixelrpg/drawing'
import { colourAt } from '@pixelrpg/drawing'
import { CollisionPreset, createSpriteSetPixelsOp, type SpriteSetPixelsOp } from '@pixelrpg/engine'
import { dice } from '@pixelrpg/engine/dice'
import { openStage } from '@pixelrpg/engine/stage'
import { until } from '@pixelrpg/engine/until'
import { loadPictureSheet } from '@pixelrpg/gjs'
import { pixelsOf } from '@pixelrpg/gjs/drawing-picture'

import { copyPicture } from './copy-picture.ts'
import { gameOnDisk, LAND, type Person, personOf, picture } from './random-game.test-data.ts'
import { compare } from './same-game.test-data.ts'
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

  static async with(friends: number, later = 0): Promise<Table> {
    const rig = await twoGames({ friends: friends + later })
    rig.host.resource = await gameOnDisk()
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
  return { copy, isLaid: copy !== null && store.layOnGround('room', cell, PLACE, copy) }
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
