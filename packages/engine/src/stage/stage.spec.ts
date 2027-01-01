import { describe, expect, it } from '@gjsify/unit'

import { openStage, type Stage } from './stage.ts'
import type { StagePicture } from './stage-canvas.ts'
import { ThingRole } from './thing-role.ts'

declare const process: { cwd(): string }

/** The Node leg has no canvas, and a stage draws on one. */
const CAN_DRAW = typeof document !== 'undefined'
/** The suites run in the folder of their package. */
const gameAt = (folder: string) => `${process.cwd()}/../../games/${folder}/game-project.json`
/** The harvest is opened from its files. */
const PATIENT = { timeout: 30_000 }

const refusal = async (what: Promise<unknown>) => what.then(String, (error: Error) => `${error.name}: ${error.message}`)
const heroes = (stage: Stage) => stage.tell().heroes.map(({ letter, x, y }) => `${letter} ${x},${y}`)
const isSame = (a: StagePicture, b: StagePicture) =>
  a.width === b.width && a.height === b.height && a.pixels.every((value, i) => value === b.pixels[i])

export default async () => {
  await describe('Stage', async () => {
    if (!CAN_DRAW) {
      await it.skip('needs a canvas')
      return
    }
    const stage = await openStage(gameAt('harvest'), { screen: { width: 480, height: 480 } })

    await it(
      'begins the game where it begins, and time goes by only when it is told to',
      async () => {
        await stage.begin()
        expect(stage.tell().map).toBe('garden')
        expect(heroes(stage)).toStrictEqual(['@ 11,11'])
        const before = stage.look()
        expect([before.width, before.height, before.pixels.length]).toStrictEqual([480, 480, 480 * 480 * 4])
        await new Promise((done) => setTimeout(done, 50))
        expect(isSame(stage.look(), before)).toBe(true)
        await stage.pass(1500)
        expect(isSame(stage.look(), before)).toBe(false)
      },
      PATIENT,
    )

    await it(
      'tells a place in letters, with who is there and where the doors lead',
      async () => {
        await stage.begin()
        const { rows, grounds, things, name } = stage.tell()
        expect(name).toBe('Garden')
        expect(rows.length).toBe(24)
        expect(rows.every((row) => row.length === 32)).toBe(true)
        expect([rows[11][11], rows[8][7], grounds[rows[11][12]], grounds[rows[16][22]]]).toStrictEqual([
          '@',
          'D',
          'Path',
          'Pond',
        ])
        const door = things.find(({ role }) => role === ThingRole.Door)
        expect([door?.x, door?.y, door?.leadsTo]).toStrictEqual([7, 8, [{ map: 'kitchen', x: 5, y: 7 }]])
        const granny = things.find((thing) => thing.name === 'Granny')
        expect([granny?.role, granny?.isInReach]).toStrictEqual([ThingRole.Talks, true])
        expect(rows[granny?.y ?? 0][granny?.x ?? 0]).toBe(granny?.letter)
      },
      PATIENT,
    )

    await it(
      'tells the hearts of an enemy, and of nobody else on the map',
      async () => {
        await stage.begin({ map: 'glasshouse' })
        const told = stage.tell().things.filter(({ hearts }) => hearts !== null)
        expect(told.every(({ role }) => role === ThingRole.Enemy)).toBe(true)
        // The fourth one comes later in the story.
        expect(told.map(({ id, hearts }) => [id, hearts?.hp, hearts?.maxHp])).toStrictEqual([
          ['p-onion', 3, 3],
          ['p-chilli-2', 3, 3],
          ['p-cabbage', 4, 4],
        ])
      },
      PATIENT,
    )

    await it(
      'tells what one can lift with a letter of its own, and keeps the letters of the others',
      async () => {
        await stage.begin({ map: 'village' })
        const { things, rows } = stage.tell()
        const at = (id: string) => things.find((thing) => thing.id === id)
        const tub = at('p-flower-tub-1')
        expect([tub?.canBeLifted, tub?.role]).toStrictEqual([true, ThingRole.Scenery])
        expect(rows[tub?.y ?? 0][tub?.x ?? 0]).toBe(tub?.letter)
        // Read by the one button, lifted by the other.
        expect([at('p-stall-note')?.canBeLifted, at('p-stall-note')?.role]).toStrictEqual([true, ThingRole.Talks])
        const letters = new Set(things.filter(({ role }) => role !== ThingRole.Scenery).map(({ letter }) => letter))
        expect(
          things.filter((thing) => thing.role === ThingRole.Scenery && letters.has(thing.letter ?? '')),
        ).toStrictEqual([])
        const only = things.filter(({ letter }) => letter === null)
        expect(only.some(({ canBeLifted }) => canBeLifted)).toBe(false)
      },
      PATIENT,
    )

    await it(
      'says of somebody who begins a step where one sees them, as the picture does',
      async () => {
        await stage.begin({ map: 'village', flags: { 'feast-on': true } })
        const peas = () =>
          stage.tell().things.flatMap(({ name, x, y }) => (name === 'Pea at the feast' ? [[x, y]] : []))
        const put = [
          [22, 15],
          [23, 12],
          [8, 13],
        ]
        expect(peas()).toStrictEqual(put)
        // Half a second for each tile.
        await stage.pass(3000)
        expect(peas()).not.toStrictEqual(put)
      },
      PATIENT,
    )

    await it(
      'tells and shows a part of the map with the numbers of the whole',
      async () => {
        await stage.begin()
        const area = { x: 6, y: 7, columns: 6, rows: 5 }
        const { rows, things } = stage.tell(area)
        expect(rows.map((row) => row.length)).toStrictEqual([6, 6, 6, 6, 6])
        expect([rows[1][1], rows[4][5]]).toStrictEqual(['D', '@'])
        expect(things.some(({ name }) => name === 'Granny')).toBe(true)
        expect(things.some(({ name }) => name === 'Plum')).toBe(false)
        const { width, height } = stage.look(area)
        expect([width, height]).toStrictEqual([96, 80])
      },
      PATIENT,
    )

    await it(
      'tells the houses and trees that are painted there, each by its name and its box',
      async () => {
        await stage.begin({ map: 'village' })
        const { painted } = stage.tell()
        const boxes = (name: string) =>
          painted.filter((one) => one.name === name).map(({ from, to }) => [...from, ...to].join(' '))
        expect(boxes('Bakery')).toStrictEqual(['19 4 24 9'])
        // Two trees that touch are two.
        const trees = boxes('Fir')
        expect(trees.length).toBeGreaterThan(10)
        expect(trees.every((box) => box.split(' ').length === 4)).toBe(true)
        // A part of it is enough to know the whole.
        const corner = stage.tell({ x: 24, y: 9, columns: 1, rows: 1 })
        // Its door has a name of its own, and it is told where that is although the corner ends before it.
        expect(corner.painted).toStrictEqual([
          { name: 'Bakery', from: [19, 4], to: [24, 9], parts: [{ name: 'Bakery door', x: 23, y: 9 }] },
        ])
      },
      PATIENT,
    )

    await it(
      'holds a picture onto the map in the light that is there, and leaves nothing behind',
      async () => {
        const area = { x: 2, y: 2, columns: 2, rows: 1 }
        const square = { width: 16, height: 16, pixels: new Uint8Array(16 * 16 * 4).fill(255), x: 32, y: 32 }
        const colourIn = async (map: string) => {
          await stage.begin({ map })
          const before = stage.look(area)
          const { pixels } = stage.look(area, [square])
          expect(isSame(stage.look(area), before)).toBe(true)
          // The tile beside it stays as it was.
          expect([...pixels.slice(20 * 4, 21 * 4)]).toStrictEqual([...before.pixels.slice(20 * 4, 21 * 4)])
          return [...pixels.slice(5 * 4, 5 * 4 + 3)]
        }
        expect(await colourIn('garden')).toStrictEqual([255, 255, 255])
        const [red, , blue] = await colourIn('forest')
        expect([red < 200, blue > red]).toStrictEqual([true, true])
      },
      PATIENT,
    )

    await it(
      'does not disturb the run by looking at a part',
      async () => {
        await stage.begin()
        const before = stage.look()
        stage.look({ x: 20, y: 0, columns: 40, rows: 3 })
        expect(isSame(stage.look(), before)).toBe(true)
      },
      PATIENT,
    )

    await it(
      'begins at a later moment, without a word about the save it goes on from',
      async () => {
        const early = await visit(stage, {})
        const late = await visit(stage, { flags: { 'feast-on': true }, bag: { flour: 2 }, gold: 7 })
        expect([early.there.includes('Mayor'), early.there.includes('Mayor at the feast')]).toStrictEqual([true, false])
        expect([late.there.includes('Mayor'), late.there.includes('Mayor at the feast')]).toStrictEqual([false, true])
        expect(late.away.includes('Mayor')).toBe(true)
        expect([early.heroes, late.heroes]).toStrictEqual([['@ 16,2'], ['@ 16,2']])
        const { gold, menu, bags } = stage.engine.getRuntimeSnapshot() ?? {}
        expect([gold, menu, bags]).toStrictEqual([{ local: 7 }, null, { local: { flour: 2 } }])
      },
      PATIENT,
    )

    await it(
      'says what the game does not have, and which tile is taken',
      async () => {
        expect(await refusal(stage.begin({ map: 'vilage' }))).toContain('StageError: The game has no map "vilage"')
        expect(await refusal(stage.begin({ map: 'inn', flags: { feast: true } }))).toContain('no flag "feast"')
        expect(await refusal(stage.begin({ bag: { bred: 1 } }))).toContain('no item "bred"')
        expect(await refusal(stage.begin({ map: 'village', at: { x: 17, y: 14 } }))).toBe(
          'StageError: The hero cannot stand on 17,14 at this moment; they came in at 16,2 instead',
        )
        expect(await refusal(stage.begin({}, 3))).toBe('StageError: This game is for 1 to 2 players, not for 3')
      },
      PATIENT,
    )

    await it(
      'goes on from a moment that was kept',
      async () => {
        await stage.begin({ map: 'garden', at: { x: 9, y: 12 }, gold: 3 })
        const kept = stage.save()
        await stage.begin({ map: 'inn' })
        await stage.begin(kept)
        expect([stage.tell().map, heroes(stage)]).toStrictEqual(['garden', ['@ 9,12']])
        expect(stage.engine.getRuntimeSnapshot()?.gold).toStrictEqual({ local: 3 })
      },
      PATIENT,
    )

    await it(
      'has a hero for each who plays, and one again after that',
      async () => {
        await stage.begin({}, 2)
        expect(stage.tell().heroes.map(({ letter }) => letter)).toStrictEqual(['@', '2'])
        await stage.begin()
        expect(stage.tell().heroes.map(({ letter }) => letter)).toStrictEqual(['@'])
      },
      PATIENT,
    )

    await it(
      'shows a saved moment on another map, for all who play',
      async () => {
        await stage.begin({ map: 'garden', bag: { flour: 2 } }, 2)
        const saved = stage.save()
        const [there, inGarden] = [stage.tell().map, heroes(stage)]
        await stage.begin(saved, 2, { map: 'village' })
        const { map, heroes: moved } = stage.tell()
        expect([there, map, moved.length]).toStrictEqual(['garden', 'village', 2])
        expect(Object.values(stage.save().record.players).map(({ bag }) => bag)).toStrictEqual([{ flour: 2 }, {}])
        await stage.begin(saved, 2, { map: 'garden' })
        expect(heroes(stage)).toStrictEqual(inGarden)
        await stage.begin(saved, 2, { map: 'village', at: { x: 12, y: 16 } })
        expect(heroes(stage)[0]).toBe('@ 12,16')
        expect(await refusal(stage.begin(saved, 2, { map: 'cellar' }))).toContain('The game has no map "cellar"')
      },
      PATIENT,
    )

    stage.close()
  })

  await describe('a stage with another picture of a sheet', async () => {
    if (!CAN_DRAW) {
      await it.skip('needs a canvas')
      return
    }

    await it(
      'shows it from then on, and refuses a sheet there is not',
      async () => {
        const stage = await openStage(gameAt('harvest'))
        await stage.begin({ map: 'village' })
        const area = { x: 20, y: 12, columns: 10, rows: 8 }
        const before = stage.look(area).pixels
        expect(stage.look(area).pixels.every((value, at) => value === before[at])).toBe(true)
        const clear =
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
        await stage.putPicture('village', clear)
        expect(stage.look(area).pixels.every((value, at) => value === before[at])).toBe(false)
        expect(await refusal(stage.putPicture('nowhere', clear))).toContain('There is no sheet "nowhere"')
        stage.close()
      },
      PATIENT,
    )
  })

  await describe('openStage', async () => {
    if (!CAN_DRAW) {
      await it.skip('needs a canvas')
      return
    }

    await it('fails where there is no game', async () => {
      expect(await refusal(openStage(gameAt('nowhere')))).toContain('nowhere')
    })
  })
}

/** Who and what is in the village at that moment, by name. */
async function visit(stage: Stage, moment: Parameters<Stage['begin']>[0]) {
  await stage.begin({ ...moment, map: 'village' })
  const { things, away } = stage.tell()
  return { there: things.map(({ name }) => name), away: away.map(({ name }) => name), heroes: heroes(stage) }
}
