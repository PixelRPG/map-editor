/**
 * What was drawn on a sheet is still on it when the sheet was deleted and comes
 * back. GJS only: the node target stubs `gi`.
 */

import { describe, expect, it, on } from '@gjsify/unit'
import { colourAt } from '@pixelrpg/drawing'

import type { Person } from './random-game.test-data.ts'
import { compare } from './same-game.test-data.ts'
import { openAgain, smallSheet, Two } from './two-people.test-data.ts'

const [RED, BLUE, GREEN] = ['#d2504f', '#2f6fd0', '#3aa655']

const tileOf = (sheet: string) => ({ spriteSetId: sheet, spriteId: 1 })
/** Colour one pixel of a tile. The first column is for who deletes the sheet, the second for the friend. */
const draw = ({ store }: Person, sheet: string, x: number, colour: string) =>
  store.pictures.change(tileOf(sheet), { cells: [[x, 0, colour]] })
/** Those two pixels as they are in the file, `null` without one. */
const drawnOn = ({ store }: Person, sheet: string) => {
  const now = store.pictures.read(tileOf(sheet))
  return now && [colourAt(now, 0, 0), colourAt(now, 1, 0)]
}
const bytesOf = (file: Uint8Array | null | undefined) => file && [...file].join()
const has = ({ store }: Person, sheet: string) => !!store.data?.spriteSets.some(({ id }) => id === sheet)
const nameOf = ({ store }: Person, sheet: string) => store.resource?.spriteSets.get(sheet)?.data?.name
const offered = ({ store }: Person) => store.deletedSheets.toBringBack().map(({ sheet }) => sheet.id)

/** Deletes a sheet; answers how it comes back. */
const WAYS: Record<string, (person: Person, sheet: string) => () => unknown> = {
  message: ({ store }, sheet) => {
    const offer = store.deleteSpriteSet(sheet)
    return () => offer?.undo()
  },
  list: ({ store }, sheet) => {
    store.deleteSpriteSet(sheet)
    return () => store.comingSheets.bringBack(sheet)
  },
}

export default async () => {
  await on('Gjs', async () => {
    await describe('what was drawn on a deleted sheet', async () => {
      for (const byGuest of [false, true]) {
        const who = byGuest ? 'the guest' : 'the host'

        await it(`is there again for both, and each can undo their own: ${who} deletes`, async () => {
          const two = await Two.meet()
          const [person, friend] = byGuest ? [two.guest, two.host] : [two.host, two.guest]
          const sheets = [await two.sheet(), await two.sheet()]
          await two.quiet()
          for (const sheet of sheets) {
            draw(person, sheet, 0, RED)
            draw(friend, sheet, 1, BLUE)
          }
          await two.quiet()
          const back = Object.values(WAYS).map((deletes, i) => deletes(person, sheets[i]))
          await two.quiet()
          expect(sheets.map((sheet) => [has(person, sheet), has(friend, sheet)])).toStrictEqual([
            [false, false],
            [false, false],
          ])
          for (const comesBack of back) await comesBack()
          await two.quiet()
          for (const sheet of sheets) {
            expect([drawnOn(person, sheet), drawnOn(friend, sheet)]).toStrictEqual([
              [RED, BLUE],
              [RED, BLUE],
            ])
            expect(person.store.pictures.undo(tileOf(sheet))).toBe(true)
          }
          await two.quiet()
          for (const sheet of sheets) {
            for (const one of [person, friend]) {
              const [first, second] = drawnOn(one, sheet) ?? []
              expect([first === RED, second]).toStrictEqual([false, BLUE])
            }
          }
          expect(compare(two.host, two.guest)).toStrictEqual([])
          await two.rig.close()
        })

        for (const heard of ['before it is back', 'after that']) {
          await it(`has what the friend drew meanwhile, heard of ${heard}: ${who} deletes`, async () => {
            const two = await Two.meet()
            const [person, friend] = byGuest ? [two.guest, two.host] : [two.host, two.guest]
            const from = byGuest ? 'host' : 'guest'
            const sheets = [await two.sheet(), await two.sheet()]
            await two.quiet()
            for (const sheet of sheets) draw(person, sheet, 0, RED)
            await two.quiet()
            two.hold(from)
            for (const sheet of sheets) draw(friend, sheet, 1, BLUE)
            const back = Object.values(WAYS).map((deletes, i) => deletes(person, sheets[i]))
            if (heard === 'before it is back') await two.hear(from)
            for (const comesBack of back) await comesBack()
            await two.hear(from)
            await two.quiet()
            for (const sheet of sheets) {
              expect([drawnOn(person, sheet), drawnOn(friend, sheet)]).toStrictEqual([
                [RED, BLUE],
                [RED, BLUE],
              ])
            }
            expect(compare(two.host, two.guest)).toStrictEqual([])
            await two.rig.close()
          })
        }
      }

      await it('is there when the game was opened again before that, also what the friend drew meanwhile', async () => {
        const two = await Two.meet()
        const { host, guest } = two
        const sheet = await two.sheet()
        await two.quiet()
        draw(host, sheet, 0, RED)
        await two.quiet()
        two.hold('guest')
        draw(guest, sheet, 1, BLUE)
        host.store.deleteSpriteSet(sheet)
        await two.hear('guest')
        await two.quiet()
        await openAgain(host)
        expect(offered(host)).toStrictEqual([sheet])
        expect(await host.store.comingSheets.bringBack(sheet)).toBe(sheet)
        await two.quiet()
        expect([drawnOn(host, sheet), drawnOn(guest, sheet)]).toStrictEqual([
          [RED, BLUE],
          [RED, BLUE],
        ])
        await openAgain(host)
        expect([drawnOn(host, sheet), offered(host)]).toStrictEqual([[RED, BLUE], []])
        await two.rig.close()
      })

      for (const isOpenedAgain of [false, true]) {
        const when = isOpenedAgain ? ', also when the game was opened again' : ''
        await it(`stays with each of two when one of them comes back${when}`, async () => {
          const two = await Two.meet()
          const { host, guest } = two
          const [one, other] = [await two.sheet(), await two.sheet()]
          await two.quiet()
          draw(host, one, 0, RED)
          draw(host, other, 0, GREEN)
          await two.quiet()
          for (const sheet of [one, other]) host.store.deleteSpriteSet(sheet)
          await two.quiet()
          if (isOpenedAgain) await openAgain(host)
          expect(offered(host).sort()).toStrictEqual([one, other].sort())
          const kept = host.store.deletedSheets.pictureOf(other)
          expect(kept).not.toBe(null)
          expect(await host.store.comingSheets.bringBack(one)).toBe(one)
          await two.quiet()
          expect([drawnOn(host, one)?.[0], drawnOn(guest, one)?.[0]]).toStrictEqual([RED, RED])
          expect([has(host, other), has(guest, other), offered(host)]).toStrictEqual([false, false, [other]])
          expect(host.store.deletedSheets.pictureOf(other)).toStrictEqual(kept)
          if (isOpenedAgain) await openAgain(host)
          expect(await host.store.comingSheets.bringBack(other)).toBe(other)
          await two.quiet()
          for (const person of [host, guest]) {
            expect([drawnOn(person, one)?.[0], drawnOn(person, other)?.[0]]).toStrictEqual([RED, GREEN])
          }
          expect(offered(host)).toStrictEqual([])
          expect(compare(host, guest)).toStrictEqual([])
          await two.rig.close()
        })
      }

      for (const byFriend of [false, true]) {
        const who = byFriend ? 'a friend' : 'the same person'
        await it(`is not on another sheet that ${who} added with its id, and comes back beside that`, async () => {
          const two = await Two.meet()
          const { host, guest } = two
          const sheet = await two.sheet()
          await two.quiet()
          draw(host, sheet, 0, RED)
          await two.quiet()
          host.store.deleteSpriteSet(sheet)
          await two.quiet()
          const adding = (byFriend ? guest : host).store
          expect((await adding.comingSheets.import(smallSheet(sheet, 'New', 99), { isPack: true }))?.id).toBe(sheet)
          await two.quiet()
          expect([drawnOn(host, sheet)?.[0] === RED, host.store.pictures.canUndo(tileOf(sheet))]).toStrictEqual([
            false,
            false,
          ])
          const id = (await host.store.comingSheets.bringBack(sheet)) ?? ''
          await two.quiet()
          expect(id === sheet).toBe(false)
          for (const person of [host, guest]) {
            expect([nameOf(person, sheet), nameOf(person, id)]).toStrictEqual(['New', 'Sheet'])
            expect([drawnOn(person, sheet)?.[0] === RED, drawnOn(person, id)?.[0]]).toStrictEqual([false, RED])
          }
          expect(offered(host)).toStrictEqual([])
          expect(compare(host, guest)).toStrictEqual([])
          await two.rig.close()
        })
      }
    })

    // A pack has the same id each time it is added.
    await describe('a sheet of a pack that was drawn on, deleted and added again', async () => {
      const addPack = async ({ store }: Person) =>
        (await store.comingSheets.import(smallSheet('pack', 'Pack', 7), { isPack: true }))?.id
      /** The host drew on it and deleted it; `adding` has just added it again. Answers the picture with the stroke. */
      const addedAgain = async (two: Two, adding: Person) => {
        await addPack(two.host)
        await two.quiet()
        draw(two.host, 'pack', 0, RED)
        await two.quiet()
        const drawn = two.host.store.pictures.readSheet('pack')?.image
        two.host.store.deleteSpriteSet('pack')
        await two.quiet()
        expect(await addPack(adding)).toBe('pack')
        await two.quiet()
        return drawn
      }
      /** For each sheet in the list, whether it would come back with the picture `drawn`. */
      const drawnInList = (person: Person, drawn: Uint8Array | undefined) =>
        offered(person).map((id) => bytesOf(person.store.deletedSheets.pictureOf(id)) === bytesOf(drawn))

      for (const byFriend of [false, true]) {
        const who = byFriend ? 'the friend' : 'the same person'
        await it(`can still come back, beside the new one: ${who} adds it`, async () => {
          const two = await Two.meet()
          const { host, guest } = two
          const drawn = await addedAgain(two, byFriend ? guest : host)
          expect(drawnInList(host, drawn)).toStrictEqual([true])
          const id = (await host.store.comingSheets.bringBack('pack')) ?? ''
          await two.quiet()
          expect([offered(host), id === 'pack']).toStrictEqual([[], false])
          for (const person of [host, guest]) {
            expect([drawnOn(person, 'pack')?.[0] === RED, drawnOn(person, id)?.[0]]).toStrictEqual([false, RED])
          }
          expect(compare(host, guest)).toStrictEqual([])
          await two.rig.close()
        })

        for (const isOpenedAgain of [false, true]) {
          const when = isOpenedAgain ? ', also when the game was opened again' : ''
          const deletes = byFriend ? 'the friend' : 'the same person'
          await it(`can still come back when ${deletes} deletes the new one, too${when}`, async () => {
            const two = await Two.meet()
            const { host, guest } = two
            const drawn = await addedAgain(two, host)
            const deleter = byFriend ? guest : host
            deleter.store.deleteSpriteSet('pack')
            await two.quiet()
            if (isOpenedAgain) await openAgain(host)
            // The new one is in the list of who deleted it.
            expect(drawnInList(host, drawn).sort()).toStrictEqual(byFriend ? [true] : [false, true])
            for (const sheet of offered(host)) await host.store.comingSheets.bringBack(sheet)
            await two.quiet()
            expect(offered(host)).toStrictEqual([])
            const reds = (person: Person) =>
              person.store.data?.spriteSets.filter(({ id }) => drawnOn(person, id)?.[0] === RED).length
            expect([reds(host), reds(guest)]).toStrictEqual([1, 1])
            expect(compare(host, guest)).toStrictEqual([])
            await two.rig.close()
          })
        }
      }

      await it('is in the list once when nobody drew on it', async () => {
        const two = await Two.meet()
        const { host } = two
        for (const _again of [1, 2]) {
          await addPack(host)
          expect(offered(host)).toStrictEqual([])
          host.store.deleteSpriteSet('pack')
        }
        expect(offered(host)).toStrictEqual(['pack'])
        await two.rig.close()
      })

      await it('is not in the list when a friend who draws with it sent it back, also after the next stroke', async () => {
        const two = await Two.meet()
        const { host, guest } = two
        await addPack(host)
        host.store.mapSheets.put('room', 'pack')
        await two.quiet()
        two.hold('guest')
        const components = [{ type: 'visual', spriteSetId: 'pack', spriteId: 1 }]
        guest.store.upsertEntity({ id: 'sign', name: 'Sign', components } as never, 'objects')
        host.store.deleteSpriteSet('pack')
        await two.hear('guest')
        await two.quiet()
        expect([has(host, 'pack'), offered(host)]).toStrictEqual([true, []])
        draw(host, 'pack', 0, RED)
        await two.quiet()
        expect(offered(host)).toStrictEqual([])
        await two.rig.close()
      })
    })
  })
}
