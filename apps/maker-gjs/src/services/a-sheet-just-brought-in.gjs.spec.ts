/**
 * A sheet somebody has just brought in, while its picture is still being read
 * here and there, and somebody does something with it at once. GJS only: the
 * node target stubs `gi`.
 */

import { describe, expect, it, on } from '@gjsify/unit'
import { type SheetPoints, SpriteSetResource } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import type { Person } from './random-game.test-data.ts'
import { compare } from './same-game.test-data.ts'
import { wait } from './two-games.test-data.ts'
import { smallSheet, Two } from './two-people.test-data.ts'
import { addsPicture, type Deed, deletes, draws, has, makesWall, putsOnMap, renames } from './sheet-deeds.test-data.ts'

const tags: Deed = ({ store }, sheet) => void store.sheets.setTileTags(sheet, new Map([[2, ['Lamp']]]))

const putsPoints: Deed = ({ store }, sheet) =>
  void store.sheets.changePoints(sheet, undefined, { south: { head: { x: 8, y: 2 } } } as SheetPoints)

/** Bring in a small sheet; answers its id, while its picture is still being read. */
function bringIn({ store }: Person): { sheet: string; isRead: Promise<unknown> } {
  const isRead = store.comingSheets.import(smallSheet('rope', 'Rope', 3))
  return { sheet: store.data?.spriteSets.at(-1)?.id ?? '', isRead }
}

/** Calls `act` in the very moment this person can use the sheet that is being read. */
function onceRead({ side }: Person, act: () => void): void {
  const sheets = side.resource?.spriteSets
  if (!sheets) throw new Error('no game')
  const { set } = sheets
  sheets.set = (id, sheet) => {
    sheets.set = set
    set.call(sheets, id, sheet)
    act()
    return sheets
  }
}

/** What of the deeds is to be seen on the sheet. */
function isDone({ store }: Person, sheet: string) {
  const { data } = store.resource?.spriteSets.get(sheet) ?? {}
  return {
    tags: data?.sprites[2].tags?.[0] === 'Lamp',
    renames: data?.name === 'New name',
    makesWall: data?.sprites[1].solid === true,
    putsPoints: data?.points !== undefined,
    addsPicture: (data?.sprites.length ?? 0) > 4,
    draws: store.pictures.canUndo({ spriteSetId: sheet, spriteId: 1 }),
  }
}

/** The next sheet that is read is not there before the answer is called. */
function holdReading(): () => void {
  const { prototype } = SpriteSetResource
  const { load } = prototype
  let goOn = (): void => {}
  const isHeld = new Promise<void>((resolve) => {
    goOn = resolve
  })
  prototype.load = async function (this: SpriteSetResource) {
    prototype.load = load
    const data = await load.call(this)
    await isHeld
    return data
  }
  return () => goOn()
}

export default async () => {
  await on('Gjs', async () => {
    await describe('a sheet somebody has just brought in', async () => {
      for (const byGuest of [false, true]) {
        const who = byGuest ? 'guest' : 'host'
        for (const [name, deed] of Object.entries({ tags, renames, makesWall, putsOnMap, addsPicture, draws })) {
          await it(`has what its ${who} does to it at once: ${name}`, async () => {
            const two = await Two.meet()
            const person = byGuest ? two.guest : two.host
            const { sheet, isRead } = bringIn(person)
            const before = JSON.stringify(person.store.resource?.maps.get('cave')?.mapData?.spriteSets)
            onceRead(person, () => deed(person, sheet))
            await isRead
            await two.quiet()
            if (name === 'putsOnMap')
              expect(JSON.stringify(person.store.resource?.maps.get('cave')?.mapData?.spriteSets) !== before).toBe(true)
            else expect(isDone(person, sheet)[name as keyof ReturnType<typeof isDone>]).toBe(true)
            expect(compare(two.host, two.guest)).toStrictEqual([])
            await two.rig.close()
          })
        }

        await it(`is gone for both when its ${who} deletes it while it is still being read`, async () => {
          const two = await Two.meet()
          const person = byGuest ? two.guest : two.host
          const { sheet, isRead } = bringIn(person)
          deletes(person, sheet)
          await isRead
          await two.quiet()
          expect([two.host, two.guest].map(({ store }) => has(store, sheet))).toStrictEqual([false, false])
          expect(compare(two.host, two.guest)).toStrictEqual([])
          await two.rig.close()
        })

        // It is read twice then. Which of the two readings ends first is chance.
        for (const [name, deed] of Object.entries({ tags, renames, makesWall, putsPoints, addsPicture })) {
          for (const isLate of [false, true]) {
            const order = isLate ? 'last' : 'first'
            await it(`keeps what its ${who} does after taking it back, the older reading ending ${order}: ${name}`, async () => {
              const two = await Two.meet()
              const person = byGuest ? two.guest : two.host
              const older = isLate ? holdReading() : null
              const { sheet, isRead } = bringIn(person)
              person.store.deleteSpriteSet(sheet)?.undo()
              onceRead(person, () => deed(person, sheet))
              await until(() => person.store.resource?.spriteSets.has(sheet) === true)
              await wait(20)
              const kept = JSON.stringify(person.store.resource?.spriteSets.get(sheet)?.data)
              older?.()
              await isRead
              await two.quiet()
              if (isLate) expect(JSON.stringify(person.store.resource?.spriteSets.get(sheet)?.data)).toBe(kept)
              expect(isDone(person, sheet)[name as keyof ReturnType<typeof isDone>]).toBe(true)
              expect(compare(two.host, two.guest)).toStrictEqual([])
              await two.rig.close()
            })
          }
        }

        await it(`has the words of the friend who read it before its ${who} did`, async () => {
          const two = await Two.meet()
          const [person, friend] = byGuest ? [two.guest, two.host] : [two.host, two.guest]
          const store = person.store.comingSheets as unknown as { _loadLive(...args: unknown[]): Promise<void> }
          const read = store._loadLive.bind(person.store.comingSheets)
          let goOn = (): void => {}
          const isSlow = new Promise<void>((resolve) => {
            goOn = resolve
          })
          store._loadLive = async (...args) => {
            await isSlow
            return read(...args)
          }
          const { sheet, isRead } = bringIn(person)
          await until(() => friend.store.resource?.spriteSets.has(sheet) === true)
          tags(friend, sheet)
          await wait(20)
          goOn()
          await isRead
          await two.quiet()
          expect(person.store.resource?.spriteSets.get(sheet)?.data?.sprites[2].tags).toStrictEqual(['Lamp'])
          expect(compare(two.host, two.guest)).toStrictEqual([])
          await two.rig.close()
        })
      }

      // An edit that goes out before its sheet is dropped by everybody who does not know the sheet yet.
      for (const [who, seat] of [
        ['the host', 0],
        ['the first guest', 1],
        ['the second guest', 2],
      ] as const) {
        for (const [name, deed] of Object.entries({ tags, renames })) {
          await it(`has for all three what ${who} does to it at once: ${name}`, async () => {
            const two = await Two.meet(2)
            const eva = await two.joined()
            const person = [two.host, two.guest, eva][seat]
            const { sheet, isRead } = bringIn(person)
            onceRead(person, () => deed(person, sheet))
            await isRead
            await two.quiet()
            const { data } = person.store.resource?.spriteSets.get(sheet) ?? {}
            expect(name === 'tags' ? data?.sprites[2].tags?.[0] : data?.name).toBe(
              name === 'tags' ? 'Lamp' : 'New name',
            )
            expect([...compare(two.host, two.guest), ...compare(two.host, eva)]).toStrictEqual([])
            await two.rig.close()
          })
        }
      }
    })
  })
}
