/** Steps somebody draws on a picture that moves: real files, and a line that carries when it is told to. GJS only: the node target stubs `gi`. */

import { describe, expect, it, on } from '@gjsify/unit'
import { type ChangedPixel, colourAt } from '@pixelrpg/drawing'
import {
  createSpriteSetPixelsOp,
  GameProjectResource,
  isOwnMovement,
  MovingSprite,
  PICTURE_STEP,
  type PictureMovement,
  type SpriteSetPixelsOp,
} from '@pixelrpg/engine'
import { dice } from '@pixelrpg/engine/dice'
import { openStage } from '@pixelrpg/engine/stage'

import { movesInGame } from './moves-in-game.ts'
import type { ProjectStoreNotice } from './project-store-events.ts'
import { stepsInGame } from './steps-in-game.ts'
import { LAND, type Person, picture } from './random-game.test-data.ts'
import { Table } from './table.test-data.ts'

const [RED, BLUE, GREEN] = ['#d2504f', '#3a6fb0', '#4fa35a']
const PLACE = { spriteSetId: LAND, spriteId: 9 }

function stepsOf({ store }: Person, place: Parameters<typeof stepsInGame>[1] = PLACE) {
  const steps = stepsInGame(store, place)
  if (!steps) throw new Error('this picture has no steps')
  return steps
}
const idsOf = (person: Person) =>
  stepsOf(person)
    .list()
    .map(({ id }) => id)
/** What a step shows at `x` in its top row. */
const colourIn = (person: Person, id: string, x: number) => {
  const step = stepsOf(person)
    .list()
    .find((one) => one.id === id)
  return step ? colourAt(step.picture, x, 0) : 'gone'
}
const onPicture = ({ store }: Person, x: number) => {
  const picture = store.pictures.read(PLACE)
  return picture && colourAt(picture, x, 0)
}
const draw = (person: Person, id: string, ...cells: ChangedPixel[]) => stepsOf(person).change(id, { cells })
const undo = ({ store }: Person) => store.pictures.undo(PLACE)
const says = ({ store }: Person) =>
  store.resource?.spriteSets.get(LAND)?.data?.sprites.find(({ id }) => id === PLACE.spriteId)?.moves

/** What each of them is told from now on. */
const listening = (people: readonly Person[]) =>
  people.map(({ store }) => {
    const told: ProjectStoreNotice['kind'][] = []
    store.on('notice', ({ kind }) => void told.push(kind))
    return told
  })

/** So many people at one picture with two steps of its own; answers the ids of the two. */
async function atOneMovement(friends: number, later = 0) {
  const table = await Table.with(friends, later)
  const steps = stepsOf(table.host)
  steps.begin()
  const [, one] = idsOf(table.host)
  const other = steps.add(one) ?? 'none'
  await table.quiet()
  return { table, one, other }
}

/** Everybody's messages wait until `carry`. */
function atOnce({ rig, guests }: Table) {
  const all = [
    ...guests.map(({ side }) => rig.hold('host', side)),
    ...guests.map(({ side }) => rig.hold('guest', side)),
  ]
  return () => {
    for (const carry of all) carry()
  }
}

const same = (table: Table, value: unknown) => table.people.map(() => value)

export default async () => {
  await on('Gjs', async () => {
    await describe('the steps of a picture', async () => {
      await it('begin with one copy of a picture that stands still, in one step of Undo', async () => {
        const table = await Table.with(0)
        const { host } = table
        expect([stepsOf(host).list(), stepsOf(host).begin()]).toStrictEqual([[], true])
        const list = stepsOf(host).list()
        expect([list.length, list[0].id, movesInGame(host.store, PLACE)?.read().way]).toStrictEqual([
          2,
          PICTURE_STEP,
          'own',
        ])
        // Once is enough.
        expect(stepsOf(host).begin()).toBe(false)
        expect([undo(host), says(host)]).toStrictEqual([true, undefined])
        await table.rig.close()
      })

      await it('begin with the movement it has, and play like it', async () => {
        const table = await Table.with(0)
        const { host } = table
        const moves = movesInGame(host.store, PLACE)
        const picture = host.store.pictures.read(PLACE)
        if (!moves || !picture) throw new Error('no picture')
        moves.choose({ way: 'bobs', speed: 'slow' })
        stepsOf(host).begin()
        const list = stepsOf(host).list()
        expect([list.length > 1, list[0].picture]).toStrictEqual([true, picture])
        // The times of a slow way, and not those of a usual one.
        expect(list.every(({ ms }) => ms >= 400)).toBe(true)
        undo(host)
        expect(says(host)).toStrictEqual({ way: 'bobs', speed: 'slow' })
        await table.rig.close()
      })

      await it('are added, moved, timed and taken away, and the picture itself stays the first', async () => {
        const { table, one, other } = await atOneMovement(0)
        const { host } = table
        const steps = stepsOf(host)
        expect(idsOf(host)).toStrictEqual([PICTURE_STEP, one, other])
        expect([steps.move(other, -1), idsOf(host)]).toStrictEqual([true, [PICTURE_STEP, other, one]])
        for (const no of [
          () => steps.move(other, -1),
          () => steps.move(one, 1),
          () => steps.remove(PICTURE_STEP),
          () => steps.remove('never there'),
        ])
          expect(no()).toBe(false)
        expect([steps.stay(one, 900), steps.list()[2].ms]).toStrictEqual([true, 900])
        expect([steps.remove(other), idsOf(host)]).toStrictEqual([true, [PICTURE_STEP, one]])
        while (idsOf(host).length > 1 && undo(host));
        expect(says(host)).toBe(undefined)
        await table.rig.close()
      })

      await it('are eight at most, the picture counted', async () => {
        const { table } = await atOneMovement(0)
        const steps = stepsOf(table.host)
        const made = Array.from({ length: 7 }, () => steps.add(PICTURE_STEP))
        expect([steps.list().length, made.filter((id) => id === null).length]).toStrictEqual([8, 2])
        await table.rig.close()
      })

      await it('have pixels of their own, and everything else goes along with the picture', async () => {
        const { table, one, other } = await atOneMovement(0)
        const { host } = table
        draw(host, one, [0, 0, RED])
        draw(host, PICTURE_STEP, [0, 0, BLUE], [1, 0, BLUE])
        expect([one, other].map((id) => [0, 1].map((x) => colourIn(host, id, x)))).toStrictEqual([
          [RED, BLUE],
          [BLUE, BLUE],
        ])
        // Painted as the picture is there, it goes along with that again.
        draw(host, one, [0, 0, BLUE])
        draw(host, PICTURE_STEP, [0, 0, GREEN])
        expect(colourIn(host, one, 0)).toBe(GREEN)
        // One row of Undo: picture, step, picture, step.
        expect([undo(host), colourIn(host, one, 0)]).toStrictEqual([true, BLUE])
        expect([undo(host), undo(host), colourIn(host, one, 0), onPicture(host, 0) === BLUE]).toStrictEqual([
          true,
          true,
          RED,
          false,
        ])
        await table.rig.close()
      })

      await it('are no edit where nothing looks different', async () => {
        const { table, one } = await atOneMovement(0)
        const { host } = table
        const was = onPicture(host, 0)
        expect([draw(host, one, [0, 0, was ?? null]), draw(host, 'never there', [0, 0, RED])]).toStrictEqual([
          null,
          null,
        ])
        await table.rig.close()
      })

      await it('are in the file, and in the game on the next start', async () => {
        const { table, one } = await atOneMovement(0)
        const { host } = table
        draw(host, one, [0, 0, RED])
        const again = new GameProjectResource(host.store.resource?.path ?? '', { preloadAllMaps: true })
        await again.load()
        const sheet = again.spriteSets.get(LAND)
        const sprite = sheet?.sprites[PLACE.spriteId]
        const moves = sheet?.data?.sprites.find(({ id }) => id === PLACE.spriteId)?.moves
        expect(moves).toStrictEqual(JSON.parse(JSON.stringify(says(host))) as PictureMovement)
        expect([isOwnMovement(moves), sprite instanceof MovingSprite && sprite.canMove]).toStrictEqual([true, true])
        await table.rig.close()
      })

      await it('reach the open map with every stroke', async () => {
        const { table, one } = await atOneMovement(0)
        const { host } = table
        const stage = await openStage(host.store.resource?.path ?? '')
        const sprite = () => stage.engine.gameProjectResource?.spriteSets.get(LAND)?.sprites[PLACE.spriteId]
        const canMove = () => {
          const now = sprite()
          return now instanceof MovingSprite && now.canMove
        }
        expect(canMove()).toBe(false)
        draw(host, one, [0, 0, RED])
        await stage.engine.pictureChanged(LAND, () => host.store.resource?.spriteSets.get(LAND)?.data)
        expect(canMove()).toBe(true)
        stage.close()
        await table.rig.close()
      })
    })

    await describe('two people at the steps of one picture', async () => {
      await it('are not disturbed by an edit that is none, or by a history that is none', async () => {
        const { table, one } = await atOneMovement(0)
        const { host } = table
        draw(host, one, [0, 0, RED])
        const before = says(host)
        const stroke = { ...PLACE, step: one, edit: 'x-1', turn: 5, pixels: [[BLUE, 0, 0, 0]] }
        const wrong = [
          { ...stroke, step: 'never there' },
          { ...stroke, step: PICTURE_STEP },
          { ...stroke, step: 7 },
          { ...stroke, spriteId: 900 },
          { ...stroke, spriteSetId: '../../secret' },
          { ...stroke, edit: 7 },
          { ...stroke, turn: -1 },
          { ...stroke, pixels: [['red', 0, 0, 0]] },
          { ...PLACE, step: one, edit: 'never-heard-1', isOn: false },
        ] as unknown as SpriteSetPixelsOp['payload'][]
        for (const payload of wrong) {
          host.store.applyRemoteProjectOp(createSpriteSetPixelsOp({ peerId: 'x', seq: 0, ...payload }))
        }
        const at = { ...PLACE, step: 'gone-1' }
        for (const gone of [null, 7, { rows: 7 }, { rows: [7] }, { rows: ['a'], colours: 'red' }]) {
          host.store.pictures.takeOver([
            { ...at, history: { ground: 1 }, gone },
            { ...PLACE, step: 7 },
          ])
        }
        expect(says(host)).toStrictEqual(before)
        await table.rig.close()
      })

      await it('draw on two steps in the same moment, and both keep what they drew', async () => {
        const { table, one, other } = await atOneMovement(1)
        const { host, guests } = table
        const carry = atOnce(table)
        draw(host, one, [0, 0, RED])
        draw(guests[0], other, [0, 0, BLUE])
        carry()
        await table.quiet()
        expect(table.people.map((who) => [colourIn(who, one, 0), colourIn(who, other, 0)])).toStrictEqual(
          same(table, [RED, BLUE]),
        )
        undo(guests[0])
        await table.quiet()
        expect(table.people.map((who) => [colourIn(who, one, 0), colourIn(who, other, 0) === BLUE])).toStrictEqual(
          same(table, [RED, false]),
        )
        expect(table.differences).toStrictEqual([])
        await table.rig.close()
      })

      await it('draw on one step in the same moment, pixel by pixel, for a third one as well', async () => {
        const { table, one } = await atOneMovement(2)
        const { host, guests } = table
        const carry = atOnce(table)
        draw(host, one, [0, 0, RED], [1, 0, RED])
        draw(guests[0], one, [1, 0, BLUE], [2, 0, BLUE])
        carry()
        await table.quiet()
        const seen = table.people.map((who) => [0, 1, 2].map((x) => colourIn(who, one, x)))
        expect([seen[0][0], seen[0][2]]).toStrictEqual([RED, BLUE])
        expect(seen).toStrictEqual(same(table, seen[0]))
        // Whose pixel it is takes it away, and the other one is under it.
        const [top, under] = seen[0][1] === RED ? [host, BLUE] : [guests[0], RED]
        undo(top)
        await table.quiet()
        expect(table.people.map((who) => colourIn(who, one, 1))).toStrictEqual(same(table, under))
        expect(table.differences).toStrictEqual([])
        await table.rig.close()
      })

      for (const deleter of ['host', 'guest'] as const) {
        await it(`tell the one who draws when the ${deleter} deletes that step, and Undo brings back both`, async () => {
          const { table, one, other } = await atOneMovement(1)
          const [away, drawer] = deleter === 'host' ? table.people : table.people.toReversed()
          const told = listening(table.people)
          const carry = atOnce(table)
          stepsOf(away).remove(one)
          draw(drawer, one, [0, 0, RED])
          carry()
          await table.quiet()
          expect(table.people.map(idsOf)).toStrictEqual(same(table, [PICTURE_STEP, other]))
          expect(told).toStrictEqual(table.people.map((who) => (who === drawer ? ['step-gone'] : [])))
          expect(drawer.store.pictures.canUndo(PLACE)).toBe(false)
          undo(away)
          await table.quiet()
          expect(table.people.map((who) => [idsOf(who), colourIn(who, one, 0)])).toStrictEqual(
            same(table, [[PICTURE_STEP, one, other], RED]),
          )
          expect(table.differences).toStrictEqual([])
          await table.rig.close()
        })
      }

      await it('each add a step, and one changes a time meanwhile: all of it is there', async () => {
        const { table, one, other } = await atOneMovement(1)
        const { host, guests } = table
        const carry = atOnce(table)
        const mine = stepsOf(host).add(one)
        const theirs = stepsOf(guests[0]).add(other)
        stepsOf(guests[0]).stay(one, 900)
        draw(host, one, [0, 0, RED])
        carry()
        await table.quiet()
        expect(table.people.map(idsOf)).toStrictEqual(same(table, [PICTURE_STEP, one, mine, other, theirs]))
        expect(table.people.map((who) => [stepsOf(who).list()[1].ms, colourIn(who, one, 0)])).toStrictEqual(
          same(table, [900, RED]),
        )
        expect(table.differences).toStrictEqual([])
        await table.rig.close()
      })

      await it('cannot undo a change of the list once the other changed it, and a stroke is no such change', async () => {
        const { table, one, other } = await atOneMovement(1)
        const { host, guests } = table
        stepsOf(host).remove(other)
        await table.quiet()
        draw(guests[0], one, [0, 0, BLUE])
        await table.quiet()
        expect(host.store.pictures.canUndo(PLACE)).toBe(true)
        stepsOf(guests[0]).stay(one, 900)
        await table.quiet()
        expect([host.store.pictures.canUndo(PLACE), undo(host), idsOf(host)]).toStrictEqual([
          false,
          false,
          [PICTURE_STEP, one],
        ])
        await table.rig.close()
      })

      await it('have the same steps as somebody who comes later, also those that are gone', async () => {
        const { table, one, other } = await atOneMovement(1, 1)
        const { host, guests } = table
        draw(host, one, [0, 0, RED])
        draw(guests[0], one, [0, 0, BLUE])
        draw(host, other, [1, 0, GREEN])
        await table.quiet()
        stepsOf(host).remove(other)
        const eva = await table.join()
        await table.quiet()
        expect(table.differences).toStrictEqual([])
        undo(host)
        undo(guests[0])
        await table.quiet()
        expect([colourIn(eva, one, 0), colourIn(eva, other, 1)]).toStrictEqual([RED, GREEN])
        expect(table.differences).toStrictEqual([])
        await table.rig.close()
      })

      await it('keep a stroke while the other one chooses a ready-made way and comes back', async () => {
        const { table, one } = await atOneMovement(1)
        const { host, guests } = table
        const carry = atOnce(table)
        movesInGame(host.store, PLACE)?.choose({ way: 'bobs', speed: 'usual' })
        draw(guests[0], one, [0, 0, BLUE])
        carry()
        await table.quiet()
        expect(table.people.map(says)).toStrictEqual(same(table, { way: 'bobs' }))
        undo(host)
        await table.quiet()
        expect(table.people.map((who) => colourIn(who, one, 0))).toStrictEqual(same(table, BLUE))
        expect(table.differences).toStrictEqual([])
        await table.rig.close()
      })

      await it('keep every stroke where it was drawn when a wider picture makes all cells wider', async () => {
        const { table, one, other } = await atOneMovement(1)
        const { host, guests } = table
        draw(host, one, [0, 0, RED])
        draw(host, other, [0, 0, GREEN])
        stepsOf(host).remove(other)
        await table.quiet()
        const carry = atOnce(table)
        draw(host, one, [15, 0, BLUE])
        await guests[0].store.sheets.addPictures(LAND, [{ id: 0, png: picture(dice(7), 20, 16) }], () => {})
        carry()
        await table.quiet()
        // 16 px are 20 now, two more on each side.
        expect(table.people.map((who) => [0, 2, 17].map((x) => colourIn(who, one, x)))).toStrictEqual(
          same(table, [null, RED, BLUE]),
        )
        draw(guests[0], one, [2, 0, GREEN])
        undo(host)
        await table.quiet()
        expect(table.people.map((who) => [2, 17].map((x) => colourIn(who, one, x) === GREEN))).toStrictEqual(
          same(table, [true, false]),
        )
        // The step that was gone meanwhile, too.
        undo(host)
        await table.quiet()
        expect(table.people.map((who) => colourIn(who, other, 2))).toStrictEqual(same(table, GREEN))
        expect(table.differences).toStrictEqual([])
        await table.rig.close()
      })

      await it('send a stroke or a time in a few words, and not with the whole sheet', async () => {
        const { table, one } = await atOneMovement(1)
        const { host } = table
        const { session } = host.side
        if (!session) throw new Error('nobody is here')
        const sent: number[] = []
        const send = session.sendProjectOp.bind(session)
        session.sendProjectOp = (build) =>
          send((stamp) => {
            const op = build(stamp)
            sent.push(JSON.stringify(op).length)
            return op
          })
        stepsOf(host).stay(one, 900)
        draw(host, one, [0, 0, RED])
        expect([sent.length, Math.max(...sent) < 600]).toStrictEqual([2, true])
        await table.rig.close()
      })
    })
  })
}
