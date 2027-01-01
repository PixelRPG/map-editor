/** Who else has a picture open, and where their pen is on it. */

import { describe, expect, it } from '@gjsify/unit'
import { AwarenessManager, type AwarenessMessage } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import type { FriendAtPicture } from '@pixelrpg/gjs'

import { friendsAtPicture } from './friends-at-picture.ts'
import type { PicturePlace, PiecePlace } from './picture-edits.ts'

const SIGN = { spriteSetId: 'garden', spriteId: 188 }
/** Two tiles wide and two high. */
const TREE = { spriteSetId: 'garden', spriteIds: [10, 11, 20, 21], columns: 2 }
const TILE = { width: 16, height: 16 }

/** Two people in a game, and a line between them that may lose what it is told to. */
function twoAt(mia: readonly (PicturePlace | PiecePlace)[], tom: readonly (PicturePlace | PiecePlace)[]) {
  const clock = { now: 1_000 }
  const line = { isLosing: false }
  const sent: AwarenessMessage[] = []
  const drawn = new Set<() => void>()
  const onDrawn = (_: string, told: () => void) => {
    drawn.add(told)
    return () => void drawn.delete(told)
  }
  const now = () => clock.now
  const people = new Map<string, AwarenessManager>()
  const personOf = (name: string, other: string, color: string) => {
    const send = (message: AwarenessMessage) => {
      sent.push(message)
      if (!line.isLosing) people.get(other)?.handleInbound(JSON.parse(JSON.stringify(message)))
    }
    const person = new AwarenessManager({ localPeerId: name, localInfo: { displayName: name, color }, send, now })
    people.set(name, person)
    return person
  }
  const both = { mia: personOf('Mia', 'Tom', '#d2504f'), tom: personOf('Tom', 'Mia', '#3a6fb0') }
  both.mia.announce()
  both.tom.announce()
  const pageOf = (person: () => AwarenessManager | null, places: typeof mia) => {
    const source = friendsAtPicture({ people: person, tileOf: () => TILE, onDrawn, now }, places)
    const page = {
      source,
      seen: [] as readonly FriendAtPicture[],
      times: 0,
      close: () => {},
      /** What one sees of the others, in short. */
      short: () =>
        page.seen.map(
          ({ name, at, step, place }) =>
            `${name} ${at}${step ? ` on ${step}` : ''} ${place ? `${place.column},${place.row}` : 'no pen'}`,
        ),
    }
    return {
      ...page,
      open() {
        page.close = source.come((friends) => {
          page.seen = friends
          page.times++
        })
      },
      close: () => page.close(),
      short: () => page.short(),
      resting: () => page.seen.map(({ isResting }) => isResting),
      colours: () => page.seen.map(({ colour }) => colour),
      times: () => page.times,
      drawings: () => page.seen.map(({ drawing }) => drawing?.length ?? 0),
    }
  }
  const session = { isOn: true }
  return {
    clock,
    line,
    sent,
    session,
    /** The pictures of the sheet were changed. */
    tellDrawn: () => {
      for (const told of drawn) told()
    },
    mia: pageOf(() => (session.isOn ? both.mia : null), mia),
    tom: pageOf(() => both.tom, tom),
  }
}

export default async () => {
  await describe('friends at one picture', async () => {
    await it('see each other, and each the pen of the other, until one of them leaves', async () => {
      const { mia, tom, clock } = twoAt([SIGN], [SIGN])
      mia.open()
      const isAlone = mia.short()
      tom.open()
      expect([isAlone, mia.short(), mia.colours()]).toStrictEqual([[], ['Tom 0 no pen'], ['#3a6fb0']])
      await until(() => tom.short().length > 0)
      clock.now += 100
      mia.source.tell(0, null, { row: 4, column: 7 })
      expect(tom.short()).toStrictEqual(['Mia 0 7,4'])
      // Too fast for the line, but it is where the pen stays.
      mia.source.tell(0, null, { row: 5, column: 8 })
      clock.now += 100
      await until(() => tom.short()[0] === 'Mia 0 8,5')
      mia.close()
      expect(tom.short()).toStrictEqual([])
      tom.close()
    })

    await it('are not there at another picture, and meet where one has the whole and one a tile of it', async () => {
      const { mia, tom, clock } = twoAt([SIGN, TREE], [{ spriteSetId: 'garden', spriteId: 21 }])
      mia.open()
      tom.open()
      // Mia's page has the sign before her, so Tom sees nobody yet.
      expect([mia.short(), tom.short()]).toStrictEqual([['Tom 1 no pen'], []])
      clock.now += 100
      tom.source.tell(0, null, { row: 3, column: 2 })
      expect(mia.short()).toStrictEqual(['Tom 1 18,19'])
      mia.source.tell(1, null, { row: 20, column: 30 })
      expect(tom.short()).toStrictEqual(['Mia 0 14,4'])
      clock.now += 100
      mia.source.tell(1, null, { row: 2, column: 30 })
      // That is the tile above.
      expect(tom.short()).toStrictEqual([])
      mia.close()
      tom.close()
    })

    await it('see a stroke until the picture itself has it, and not a moment longer', async () => {
      const { mia, tom, tellDrawn } = twoAt([SIGN], [SIGN])
      mia.open()
      tom.open()
      await until(() => tom.short().length > 0)
      tom.source.draw(0, null, new Map([[17, [1, 1, '#3a6fb0']]]))
      await until(() => mia.drawings()[0] === 1)
      tom.source.lift(true)
      // The clock stands still here, so nothing goes only because time went by.
      const isWaiting = mia.drawings()
      tellDrawn()
      expect([isWaiting, mia.drawings()]).toStrictEqual([[1], [0]])
      mia.close()
      tom.close()
    })

    await it('say which step of a picture they draw on, and are at none of it for an app that knows no steps', async () => {
      const { mia, tom, clock, sent } = twoAt([TREE], [TREE])
      mia.open()
      tom.open()
      await until(() => tom.short().length > 0)
      clock.now += 100
      tom.source.tell(0, 'b2', { row: 20, column: 30 })
      expect(mia.short()).toStrictEqual(['Tom 0 on b2 30,20'])
      const said = sent.flatMap((one) => (one.type === 'cursor' && one.cursor ? [one.cursor.sceneId] : []))
      // An app of yesterday looks for just this tile, and a place it does not know is none of its pictures.
      expect(said.at(-1)).toBe('picture:garden/21#b2')
      tom.source.draw(0, 'b2', new Map([[17, [1, 1, '#3a6fb0']]]))
      await until(() => mia.drawings()[0] === 1)
      // The rough stroke becomes a clean shape: that one is seen, and not both.
      tom.source.draw(
        0,
        'b2',
        new Map([
          [18, [2, 1, '#3a6fb0']],
          [19, [3, 1, '#3a6fb0']],
        ]),
      )
      await until(() => mia.drawings()[0] !== 1)
      expect(mia.drawings()).toStrictEqual([2])
      // The next stroke is on the picture itself: nothing of the one on the step is in it.
      tom.source.lift(false)
      clock.now += 100
      tom.source.tell(0, null, { row: 1, column: 1 })
      tom.source.draw(0, null, new Map([[18, [2, 1, '#3a6fb0']]]))
      await until(() => mia.short()[0] === 'Tom 0 1,1' && mia.drawings()[0] === 1)
      mia.close()
      tom.close()
    })

    await it('lose their name while the pen rests, and go without a goodbye as well', async () => {
      const { mia, tom, clock, line, sent } = twoAt([SIGN], [SIGN])
      mia.open()
      tom.open()
      clock.now += 100
      tom.source.tell(0, null, { row: 1, column: 1 })
      expect(mia.resting()).toStrictEqual([false])
      const times = mia.times()
      clock.now += 3_500
      // Tom's page says again that they are there, without having moved.
      await until(() => mia.resting()[0] === true)
      expect(mia.times()).toBe(times + 1)
      // Nobody moves for long, and both are still there: each says so again and again.
      for (const _ of [1, 2, 3]) {
        const before = sent.length
        clock.now += 3_000
        await until(() => sent.length >= before + 2)
      }
      expect(mia.short()).toStrictEqual(['Tom 0 1,1'])
      line.isLosing = true
      tom.close()
      clock.now += 7_000
      await until(() => mia.short().length === 0)
      mia.close()
    })

    await it('find each other when the game is shared while the page is open, and no more when it ends', async () => {
      const { mia, tom, session, sent } = twoAt([SIGN], [SIGN])
      session.isOn = false
      mia.open()
      mia.source.tell(0, null, { row: 1, column: 1 })
      expect(sent.filter(({ type }) => type === 'cursor').length).toBe(0)
      tom.open()
      session.isOn = true
      await until(() => tom.short()[0] === 'Mia 0 1,1')
      expect(mia.short()).toStrictEqual(['Tom 0 no pen'])
      session.isOn = false
      await until(() => mia.short().length === 0)
      mia.close()
      tom.close()
    })
  })
}
