/** Several people draw on one picture in the same moment, and see the strokes of the others grow. Real files and a real session. */

import { describe, expect, it, on } from '@gjsify/unit'
import { type ChangedPixel, colourAt, StrokesInGame } from '@pixelrpg/drawing'
import { until } from '@pixelrpg/engine/until'
import type { FriendAtPicture } from '@pixelrpg/gjs'

import { friendsAt, inGame, stepsOn } from './draw-on-picture.ts'
import { LAND, type Person } from './random-game.test-data.ts'
import { Two } from './two-people.test-data.ts'

const [RED, BLUE] = ['#d2504f', '#3a6fb0']
const PLACE = { spriteSetId: LAND, spriteId: 9 }

/** Somebody at the picture, as the page does it. */
function at({ store }: Person, place = PLACE, step: string | null = null) {
  const game = step === null ? inGame(store, place) : stepsOn(store, place)?.inGame(step)
  const start = game?.read()
  if (!game || !start) throw new Error('no picture')
  const strokes = new StrokesInGame(game, start)
  const source = friendsAt(store, [place])
  source.tell(0, step, null)
  let friends: readonly FriendAtPicture[] = []
  const close = source.come((now) => {
    friends = now
  })
  const stop = store.on('picture-changed', () => strokes.readAgain())
  return {
    strokes,
    friends: () => friends.length,
    /** The step somebody draws on just now. */
    strokeOn: () => friends.find(({ drawing }) => drawing)?.step,
    /** What the others are at, as one sees it. */
    sees: () =>
      friends
        .flatMap((friend) => (friend.step === step && friend.drawing) || [])
        .map(([x, y, colour]) => `${x},${y} ${colour}`)
        .sort(),
    paint(...cells: ChangedPixel[]) {
      strokes.lay(cells)
      source.draw(0, step, strokes.inHand)
    },
    lift() {
      strokes.end()
      source.lift(true)
    },
    breakOff() {
      strokes.drop()
      source.lift(false)
    },
    close() {
      stop()
      close()
    },
    pixels: () => [0, 1, 2].map((x) => colourAt(strokes.picture, x, 0)),
    inGame: () => {
      const now = game.read()
      return now && [0, 1, 2].map((x) => colourAt(now, x, 0))
    },
    canUndo: () => store.pictures.canUndo(place),
  }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('strokes of several people while they grow', async () => {
      await it('cross each other, and everybody ends with the same picture and no rest of them', async () => {
        const two = await Two.meet()
        const [mia, tom] = [at(two.host), at(two.guest)]
        await until(() => mia.friends() === 1 && tom.friends() === 1)
        const before = tom.inGame()
        mia.paint([0, 0, RED], [1, 0, RED])
        tom.paint([1, 0, BLUE], [2, 0, BLUE])
        await until(() => mia.sees().length === 2 && tom.sees().length === 2)
        expect([mia.sees(), tom.sees()]).toStrictEqual([
          [`1,0 ${BLUE}`, `2,0 ${BLUE}`],
          [`0,0 ${RED}`, `1,0 ${RED}`],
        ])
        // It is only seen: nothing is in the game, nor to take back.
        expect([tom.inGame(), tom.canUndo(), mia.canUndo()]).toStrictEqual([before, false, false])
        mia.lift()
        await until(() => tom.sees().length === 0)
        // Tom is still at theirs, on top of what is there now.
        expect(tom.pixels()).toStrictEqual([RED, BLUE, BLUE])
        tom.lift()
        await until(() => mia.sees().length === 0 && mia.pixels()[2] === BLUE)
        expect([mia.pixels(), tom.pixels()]).toStrictEqual([
          [RED, BLUE, BLUE],
          [RED, BLUE, BLUE],
        ])
        mia.close()
        tom.close()
      })

      await it('go without a trace when they are broken off, or whoever draws closes the page or is gone', async () => {
        const two = await Two.meet()
        const mia = at(two.host)
        let tom = at(two.guest)
        const before = mia.inGame()
        const seen: number[] = []
        for (const end of ['break', 'close', 'gone'] as const) {
          await until(() => mia.friends() === 1 && tom.friends() === 1)
          tom.paint([0, 0, BLUE])
          await until(() => mia.sees().length > 0)
          seen.push(mia.sees().length)
          if (end === 'break') tom.breakOff()
          else if (end === 'close') {
            tom.strokes.drop()
            tom.close()
          } else void two.guest.side.service.leaveSession()
          await until(() => mia.sees().length === 0)
          seen.push(mia.sees().length)
          if (end === 'close') tom = at(two.guest)
        }
        expect(seen).toStrictEqual([1, 0, 1, 0, 1, 0])
        expect(mia.inGame()).toStrictEqual(before)
        tom.close()
        mia.close()
      })

      await it('on a step are seen by whoever has that step before them, and by nobody else', async () => {
        const two = await Two.meet(2)
        const lea = await two.joined()
        stepsOn(two.host.store, PLACE)?.begin()
        stepsOn(two.host.store, PLACE)?.add('picture')
        const idsOf = ({ store }: Person) =>
          stepsOn(store, PLACE)
            ?.list()
            .map(({ id }) => id) ?? []
        await until(() => [two.guest, lea].every((one) => idsOf(one).length === 3))
        const [, first, second] = idsOf(two.guest)
        const tom = at(two.guest, PLACE, second)
        const [same, other, standing] = [at(two.host, PLACE, second), at(lea, PLACE, first), at(two.host)]
        await until(() => [same, other, standing].every((one) => one.friends() > 0))
        const before = [other.inGame(), standing.inGame()]
        tom.paint([0, 0, BLUE], [2, 0, BLUE])
        await until(() => same.sees().length === 2)
        // Lea's page heard of the same message: it is at the first step, and the third at the picture itself.
        await until(() => other.strokeOn() === second)
        expect([other.sees(), standing.sees()]).toStrictEqual([[], []])
        tom.lift()
        await until(() => same.pixels()[2] === BLUE && same.sees().length === 0)
        expect([other.inGame(), standing.inGame()]).toStrictEqual(before)
        for (const one of [tom, same, other, standing]) one.close()
      })

      await it('reach a third one past the host, who is at another picture', async () => {
        const two = await Two.meet(2)
        const lea = at(await two.joined())
        const tom = at(two.guest)
        const host = at(two.host, { ...PLACE, spriteId: 3 })
        await until(() => lea.friends() === 1 && tom.friends() === 1)
        tom.paint([2, 0, null], [0, 0, BLUE])
        await until(() => lea.sees().length === 2)
        expect([lea.sees(), host.sees(), host.friends()]).toStrictEqual([[`0,0 ${BLUE}`, '2,0 null'], [], 0])
        for (const one of [lea, tom, host]) one.close()
      })
    })
  })
}
