/**
 * A sheet is deleted and taken back while the friend does something with it,
 * and neither has heard of the other yet. Two real games, in every order that
 * the deeds and the messages can have. GJS only: the node target stubs `gi`.
 */

import { describe, expect, it, on } from '@gjsify/unit'
import {
  CollisionPreset,
  createSpriteSetUpdateOp,
  PaintCellsCommand,
  type SheetPoints,
  type SpriteSetData,
  SpriteSetResource,
} from '@pixelrpg/engine'
import { dice } from '@pixelrpg/engine/dice'
import { until } from '@pixelrpg/engine/until'

import { editClosedMap } from './collab-map-ops.ts'
import { closedMapsOf } from './closed-maps.ts'
import { stepsInGame } from './steps-in-game.ts'
import type { UndoOffer } from './undo-toasts.ts'
import { type Person, picture } from './random-game.test-data.ts'
import { compare } from './same-game.test-data.ts'
import { wait } from './two-games.test-data.ts'
import { openAgain, smallSheet, Two } from './two-people.test-data.ts'

type Deed = (person: Person, sheet: string) => void

/** Deletes the sheet, then takes it back. */
function deletesAndTakesBack(): Deed[] {
  let offer: UndoOffer | null = null
  return [
    ({ store }, sheet) => {
      offer = store.deleteSpriteSet(sheet)
    },
    () => offer?.left() && offer.undo(),
  ]
}

/** The same, but from the list of what was deleted. */
const deletesAndFindsAgain = (): Deed[] => [deletes, ({ store }, sheet) => void store.comingSheets.bringBack(sheet)]

const deletes: Deed = ({ store }, sheet) => void store.deleteSpriteSet(sheet)
const renames: Deed = ({ store }, sheet) => store.sheets.renameSpriteSet(sheet, 'New name')
const makesWall: Deed = ({ store }, sheet) => void store.sheets.setTileCollision(sheet, 1, CollisionPreset.Wall)
const givesAway: Deed = ({ store }, sheet) => {
  const components = [{ type: 'visual', spriteSetId: sheet, spriteId: 1 }]
  store.upsertEntity({ id: `by-${sheet}`, name: 'Sign', components } as never, 'objects')
}
const paints: Deed = ({ side, store }, sheet) => {
  // Nobody can paint with a sheet that is not there.
  const cave = side.resource?.maps.get('cave')
  if (!has(store, sheet) || !side.resource || !cave) return
  const cells = [{ tileX: 0, tileY: 0, sprites: [{ spriteSetId: sheet, spriteId: 1 }], previousSprites: [] }]
  const command = new PaintCellsCommand({ layerId: 'ground', cells })
  const maps = closedMapsOf(side.resource, () => {})
  editClosedMap(cave, 'cave', { command, direction: 'apply' }, { maps, engine: null })
  side.session?.sendMapEdit('cave', command)
}
const addsPicture: Deed = ({ store }, sheet) =>
  void store.sheets.addPictures(sheet, [{ id: 0, png: picture(dice(7), 16) }], () => {})

const draws: Deed = ({ store }, sheet) =>
  void store.pictures.change({ spriteSetId: sheet, spriteId: 1 }, { cells: [[0, 0, '#d2504f']] })

const drawsOnStep: Deed = ({ store }, sheet) =>
  void stepsInGame(store, { spriteSetId: sheet, spriteId: 3 })?.change('one', { cells: [[1, 0, '#d2504f']] })
const letsMove: Deed = ({ store }, sheet) => void stepsInGame(store, { spriteSetId: sheet, spriteId: 1 })?.begin()

const nameOf = ({ store }: Person, sheet: string) => store.resource?.spriteSets.get(sheet)?.data?.name
const has = (store: Person['store'], sheet: string) => !!store.data?.spriteSets.some(({ id }) => id === sheet)

const tags: Deed = ({ store }, sheet) => void store.sheets.setTileTags(sheet, new Map([[2, ['Lamp']]]))
const putsPoints: Deed = ({ store }, sheet) =>
  void store.sheets.changePoints(sheet, undefined, { south: { head: { x: 8, y: 2 } } } as SheetPoints)
const putsOnMap: Deed = ({ store }, sheet) => void store.mapSheets.put('cave', sheet)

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

/** What both do with one sheet; `isThere`: in the end it is, in every order. */
interface Scene {
  readonly host: () => Deed[]
  readonly guest: () => Deed[]
  readonly isThere: boolean
}

interface Game {
  readonly steps: readonly Step[]
  readonly isSlow: boolean
}

/** One deed of the host or the guest; `hears`: what the other one sent so far is there before it. */
interface Step {
  readonly byGuest: boolean
  readonly hears: boolean
}

/** Every order `ours` and `theirs` deeds can have, with everything or nothing heard before each. */
function orders(ours: number, theirs: number, isFirst = true): Step[][] {
  if (ours + theirs === 0) return [[]]
  const next = (byGuest: boolean, rest: Step[][]) =>
    // Nobody has said anything before the first.
    rest.flatMap((steps) => (isFirst ? [false] : [false, true]).map((hears) => [{ byGuest, hears }, ...steps]))
  return [
    ...(ours > 0 ? next(false, orders(ours - 1, theirs, false)) : []),
    ...(theirs > 0 ? next(true, orders(ours, theirs - 1, false)) : []),
  ]
}

const textOf = (steps: readonly Step[]) =>
  steps.map(({ byGuest, hears }) => `${hears ? 'hears, ' : ''}${byGuest ? 'guest' : 'host'}`).join(' > ')

/**
 * Do what `scenes` say in the order of `steps`, each with a sheet of its own;
 * answers what is not as it should be in the end. `isSlow`: every sheet is
 * read before anything else happens.
 */
async function play(two: Two, { steps, isSlow }: Game, scenes: Readonly<Record<string, Scene>>): Promise<string[]> {
  const plays: { what: string; sheet: string; scene: Scene; left: { host: Deed[]; guest: Deed[] } }[] = []
  for (const [what, scene] of Object.entries(scenes)) {
    const left = { host: [...scene.host()], guest: [...scene.guest()] }
    plays.push({ what, sheet: await two.sheet(), scene, left })
  }
  await two.quiet()
  two.hold('host')
  two.hold('guest')
  for (const { byGuest, hears } of steps) {
    const [me, other] = byGuest ? (['guest', 'host'] as const) : (['host', 'guest'] as const)
    if (hears) {
      await two.hear(other)
      two.hold(other)
    }
    if (isSlow) await two.read()
    for (const { left, sheet } of plays) left[me].shift()?.(two[me], sheet)
  }
  for (const from of ['host', 'guest'] as const) {
    if (isSlow) await two.read()
    await two.hear(from)
  }
  await two.quiet()
  const order = `${textOf(steps)}${isSlow ? ', slowly' : ''}`
  const wrong = plays
    .filter(({ sheet, scene }) => scene.isThere && !has(two.host.store, sheet))
    .map(({ what }) => `${what}: gone`)
  const differences = compare(two.host, two.guest).map((one) => {
    const { what = 'game' } = plays.find(({ sheet }) => one.includes(sheet)) ?? {}
    return `${what}: ${one.slice(0, 120)}`
  })
  return [...wrong, ...differences].map((one) => `${order}: ${one}`)
}

/** So many are played side by side: a part of the time each waits. */
const TABLES = 4

/** What goes wrong in any order. */
async function wrongOrders(
  ours: number,
  theirs: number,
  scenes: Readonly<Record<string, Scene>>,
  paces: readonly boolean[] = [false, true],
): Promise<string[]> {
  const wrong: string[] = []
  const games = orders(ours, theirs).flatMap((steps) => paces.map((isSlow) => ({ steps, isSlow })))
  const table = async () => {
    let two = await Two.meet()
    for (let game = games.pop(); game; game = games.pop()) {
      const found = await play(two, game, scenes)
      if (found.length === 0) continue
      wrong.push(...found)
      // What is not the same now would be found again and again.
      await two.rig.close()
      two = await Two.meet()
    }
    await two.rig.close()
  }
  await Promise.all(Array.from({ length: TABLES }, table))
  return wrong
}

export default async () => {
  await on('Gjs', async () => {
    await describe('a sheet that is deleted and taken back', async () => {
      const LIMIT = 60_000
      const meanwhile: Record<string, Deed> = {
        renames,
        makesWall,
        paints,
        givesAway,
        addsPicture,
        draws,
        drawsOnStep,
        letsMove,
      }

      await it(
        'is there again for both when both do that',
        async () => {
          const both = { host: deletesAndTakesBack, guest: deletesAndTakesBack, isThere: true }
          expect(await wrongOrders(2, 2, { both }, [false])).toStrictEqual([])
        },
        LIMIT,
      )

      for (const byGuest of [false, true]) {
        const [who, friend] = byGuest ? ['the guest', 'the host'] : ['the host', 'the guest']
        await it(
          `by ${who} is the same for both, whatever ${friend} did with it`,
          async () => {
            const scene = (deed: Deed, isThere: boolean, ours = deletesAndTakesBack): Scene => {
              const theirs = () => [deed]
              return byGuest ? { host: theirs, guest: ours, isThere } : { host: ours, guest: theirs, isThere }
            }
            const kept = Object.entries(meanwhile).map(([what, deed]) => [what, scene(deed, true)])
            // Who deletes it after it came back means it.
            const scenes = {
              deletes: scene(deletes, false),
              ...Object.fromEntries(kept),
              'renames, list': scene(renames, true, deletesAndFindsAgain),
              'addsPicture, list': scene(addsPicture, true, deletesAndFindsAgain),
              'draws, list': scene(draws, true, deletesAndFindsAgain),
            }
            expect(await wrongOrders(byGuest ? 1 : 2, byGuest ? 2 : 1, scenes)).toStrictEqual([])
          },
          LIMIT,
        )
      }

      await it('is up to date for somebody who joined while it was gone', async () => {
        const two = await Two.meet(2)
        const sheet = await two.sheet()
        await two.quiet()
        two.hold('host')
        renames(two.host, sheet)
        const offer = two.guest.store.deleteSpriteSet(sheet)
        await until(() => !has(two.host.store, sheet))
        // Tom takes it back and has not heard of the new name, and Eva never had the sheet.
        const eva = await two.joined()
        expect(has(eva.store, sheet)).toBe(false)
        offer?.undo()
        await until(() => has(eva.store, sheet))
        await two.hear('host')
        await two.quiet()
        expect(nameOf(eva, sheet)).toBe('New name')
        expect([...compare(two.host, two.guest), ...compare(two.host, eva)]).toStrictEqual([])
        await two.rig.close()
      })

      await it('is drawn on as before for somebody who joined while it was gone, also when that is undone', async () => {
        const two = await Two.meet(2)
        const sheet = await two.sheet()
        await two.quiet()
        draws(two.host, sheet)
        await two.quiet()
        const offer = two.guest.store.deleteSpriteSet(sheet)
        await until(() => !has(two.host.store, sheet))
        const eva = await two.joined()
        offer?.undo()
        await until(() => has(eva.store, sheet))
        await two.quiet()
        two.host.store.pictures.undo({ spriteSetId: sheet, spriteId: 1 })
        await two.quiet()
        expect([...compare(two.host, two.guest), ...compare(two.host, eva)]).toStrictEqual([])
        await two.rig.close()
      })

      await it('is on every map of the host for somebody who joined while it was gone', async () => {
        const two = await Two.meet(2)
        const sheet = await two.sheet()
        await two.quiet()
        two.hold('host')
        putsOnMap(two.host, sheet)
        const offer = two.guest.store.deleteSpriteSet(sheet)
        await until(() => !has(two.host.store, sheet))
        const eva = await two.joined()
        // Tom has not heard of the second map, so only the host puts the sheet on it again.
        offer?.undo()
        await until(() => has(eva.store, sheet))
        await two.hear('host')
        await two.quiet()
        expect([two.host, two.guest, eva].map(({ store }) => store.mapSheets.has('cave', sheet))).toStrictEqual([
          true,
          true,
          true,
        ])
        expect([...compare(two.host, two.guest), ...compare(two.host, eva)]).toStrictEqual([])
        await two.rig.close()
      })

      await it('is as it was when the friend sends something no sheet can be', async () => {
        const two = await Two.meet()
        const sheet = await two.sheet()
        await two.quiet()
        const offer = two.host.store.deleteSpriteSet(sheet)
        const { data } = two.guest.store.resource?.spriteSets.get(sheet) ?? {}
        const broken = { ...data, id: sheet, sprites: 'none' } as unknown as SpriteSetData
        const op = createSpriteSetUpdateOp({ peerId: 'peer-Tom', seq: 1_000, data: broken })
        two.host.store.applyRemoteProjectOp(op)
        expect(offer?.left()).toBe(true)
        offer?.undo()
        await two.quiet()
        expect(has(two.host.store, sheet)).toBe(true)
        expect(compare(two.host, two.guest)).toStrictEqual([])
        await two.rig.close()
      })

      await it('has what crossed the delete also when the game was opened again before that', async () => {
        const two = await Two.meet()
        const { host, guest } = two
        const sheet = await two.sheet()
        await two.quiet()
        two.hold('guest')
        renames(guest, sheet)
        addsPicture(guest, sheet)
        await until(() => guest.store.resource?.spriteSets.get(sheet)?.data?.rows !== 2)
        host.store.deleteSpriteSet(sheet)
        const deletedAt = () => host.store.deleted.find('sheet', sheet)?.deletedAt
        const then = deletedAt()
        // So that a new date would be another one.
        await until(() => Date.now() > (then ?? 0) + 5)
        await two.hear('guest')
        await two.quiet()

        await openAgain(host)
        const [offered] = host.store.deletedSheets.toBringBack()
        expect([offered?.sheet.name, deletedAt()]).toStrictEqual(['New name', then])
        expect(await host.store.comingSheets.bringBack(sheet)).toBe(sheet)
        await two.quiet()
        expect([nameOf(host, sheet), nameOf(guest, sheet)]).toStrictEqual(['New name', 'New name'])
        expect(compare(host, guest)).toStrictEqual([])
        expect(host.store.deletedSheets.toBringBack()).toStrictEqual([])
        await two.rig.close()
      })

      await it('can be deleted by somebody who joined after that', async () => {
        const two = await Two.meet(2)
        const sheet = await two.sheet()
        await two.quiet()
        two.host.store.deleteSpriteSet(sheet)?.undo()
        const eva = await two.joined()
        await two.quiet()
        expect(eva.store.deleteSpriteSet(sheet)).not.toBe(null)
        await two.quiet()
        expect([two.host, two.guest, eva].map(({ store }) => has(store, sheet))).toStrictEqual([false, false, false])
        await two.rig.close()
      })
    })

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
