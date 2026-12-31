import { describe, expect, it } from '@gjsify/unit'
import {
  type DeviceLine,
  type DeviceLineEvents,
  type DoorSign,
  JoinError,
  LineEvents,
  type LookOnProblem,
} from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { GuestVisit, type VisitStage } from './guest-visit.ts'

/** A page and the device at the other end, both without a net between them. */
function visit({
  code = 'k7m2x9pq' as string | null,
  ticket = null as string | null,
  fails = false,
  isBuilding = false,
  sign = null as DoorSign | null,
  signOf = async (_code: string): Promise<DoorSign | null> => sign,
} = {}) {
  const seen: string[] = []
  const asked: { code: string; name?: string; ticket?: string; onlyBack?: boolean }[] = []
  const read: string[] = []
  const clock = { now: 1_000_000 }
  /** Another page of this browser may have their place, and this one has taken it so many times. */
  const place = { isElsewhere: false, taken: 0 }
  /** Whether the app answers, and who wants to know when it does. */
  const app = { isThere: true, asked: 0, tell: null as (() => void) | null, at: '/game/secret/game.json' }
  const lines: {
    events: LineEvents<DeviceLineEvents>
    /** Asked for a word, it says nothing by itself. */
    isAsleep: boolean
    /** Where the game is. */
    tells(): void
    hears(kind: string): void
  }[] = []
  const picture = { problem: null as LookOnProblem | null, plays: 'player-2' as string | null, isLooking: true }
  let opened: Promise<void> | null = null
  let silent: Promise<void> | null = null
  let door: 'yes' | JoinError | Promise<void> = 'yes'
  function line() {
    const events = new LineEvents<DeviceLineEvents>()
    const one = {
      events,
      ticket: `ticket ${lines.length + 1}`,
      otherName: 'Mia',
      isAsleep: false,
      send: ({ kind }: { kind: string }) => {
        if (kind !== 'game/where') seen.push(`says ${kind}`)
        else if (one.isAsleep) seen.push('asks')
        else if (isBuilding) events.emit('message', { kind: 'play/building' })
        else one.tells()
      },
      tells: () => events.emit('message', { kind: 'game/there', payload: { at: app.at } }),
      hears: (kind: string) => events.emit('message', { kind }),
      leave: async () => {
        seen.push('goodbye')
        events.emit('ended', { by: 'me' })
      },
      drop: () => {
        seen.push('hangs up')
        events.emit('ended', { by: 'lost' })
      },
    }
    lines.push(one)
    return one
  }
  const stop = async () => {
    seen.push('stops')
    await silent
  }
  const guest = new GuestVisit(
    {
      join: async (code, { name, ticket, onlyBack, onWaiting }) => {
        asked.push({ code, name, ticket, ...(onlyBack && { onlyBack }) })
        onWaiting?.()
        if (door instanceof Promise) await door
        if (door instanceof JoinError) throw door
        return line() as unknown as DeviceLine
      },
      readSign: (code) => {
        read.push(code)
        return signOf(code)
      },
      open: async (file) => {
        seen.push(`opens ${file}`)
        await opened
        if (fails) throw new Error('broken')
        return { playAlong: () => picture, stop }
      },
      show: (stage: VisitStage) => {
        const more = stage.at === 'over' ? stage.why : stage.at === 'code' ? stage.isWrong : null
        const on = stage.at === 'name' && stage.sign ? `(${stage.sign.who}, ${stage.sign.game})` : null
        const mixedUp = stage.at === 'code' && stage.isMixedUp && 'mixed up'
        const who = 'who' in stage && stage.who ? `(${stage.who})` : null
        const broken = stage.at === 'waiting' && stage.isBroken && 'broken'
        const note = [
          stage.at === 'playing' && stage.looksOn && 'looks on',
          stage.at === 'searching' && !stage.hasPicture && 'without a picture',
          stage.at === 'searching' && stage.isLong && 'for long',
          stage.at === 'nobody' && stage.wasLost && 'any more',
        ]
        seen.push(
          [stage.at, on, more, mixedUp, broken, who, ...note]
            .filter((word) => word !== null && word !== false)
            .join(' '),
        )
      },
      keep: (ticket) => seen.push(`keeps ${ticket}`),
      takeOver: () => {
        place.taken++
      },
      isElsewhere: () => place.isElsewhere,
      isSomebodyThere: async () => {
        app.asked++
        return app.isThere
      },
      whenSomebodyIsThere: (onThere) => {
        app.tell = onThere
        return () => {
          app.tell = null
        }
      },
      restart: () => seen.push('restarts'),
      restartWaiting: ({ name, who, isBuilding }) =>
        seen.push(`restarts, ${name} ${isBuilding ? 'waits for' : 'goes back to'} ${who}`),
    },
    code,
    ticket,
    { now: () => clock.now, restMs: 5, momentMs: 5 },
  )
  return {
    guest,
    seen,
    asked,
    read,
    lines,
    picture,
    place,
    clock,
    app,
    answers: (next: typeof door) => {
      door = next
    },
    opensAfter: (until: Promise<void>) => {
      opened = until
    },
    isSilentAfter: (until: Promise<void>) => {
      silent = until
    },
    comes: (what: string) => until(() => seen.at(-1) === what),
  }
}

const WAY_IN = ['knocking', 'asked', 'keeps ticket 1', 'coming', 'opens /game/secret/game.json', 'playing']

export default async () => {
  await describe('a visit from a browser', async () => {
    await it('goes from the name to the picture, with the code of the address', async () => {
      const { guest, seen, asked, comes } = visit()
      guest.begin()
      guest.knock('Ida')
      await comes('playing')
      expect(seen).toStrictEqual(['name', ...WAY_IN])
      expect(asked).toStrictEqual([{ code: 'k7m2x9pq', name: 'Ida', ticket: undefined }])
      await guest.leave()
    })

    await it('asks for the code when the address had none, and once more when it was wrong', async () => {
      const { guest, seen, asked, comes, answers } = visit({ code: null })
      guest.begin()
      guest.knock('')
      expect(seen.at(-1)).toBe('code')
      answers(new JoinError('not-found'))
      guest.enterCode('aaaa bbbb')
      await comes('code true')
      expect(seen.at(-1)).toBe('code true')
      answers('yes')
      guest.enterCode('K7M2 x9pq')
      await comes('playing')
      expect(asked.map(({ code }) => code)).toStrictEqual(['aaaabbbb', 'k7m2x9pq'])
      await guest.leave()
    })

    await it('says which signs are in no code only when one of them was typed', async () => {
      const { guest, seen, comes, answers } = visit({ code: null })
      guest.begin()
      // They still have to type, so this tap does not lead in yet.
      expect(guest.knock('Ida')).toBe(false)
      answers(new JoinError('not-found'))
      for (const [typed, said] of [
        ['K7M2-X9PO', 'code true mixed up'],
        ['K7M2 X9P2', 'code true'],
        ['k7m2x9p1', 'code true mixed up'],
      ]) {
        guest.enterCode(typed)
        await until(() => seen.at(-1) !== 'asked' && seen.at(-1) !== 'knocking')
        expect(seen.at(-1)).toBe(said)
      }
      await comes('code true mixed up')
    })

    await it('says who is there and what they play as soon as the door says so, and asks once', async () => {
      const { guest, seen, read, comes, answers } = visit({ sign: { who: 'Mia', game: 'Harvest' } })
      guest.begin()
      expect(seen).toStrictEqual(['name'])
      await comes('name (Mia, Harvest)')
      answers(new Promise(() => {}))
      guest.knock('Ida')
      await comes('asked (Mia)')
      await guest.leave()
      expect(seen.at(-1)).toBe('name (Mia, Harvest)')
      expect(read).toStrictEqual(['k7m2x9pq'])
    })

    await it('asks nobody who is there before a code was right that somebody typed', async () => {
      const { guest, seen, read, comes, answers } = visit({ code: null, sign: { who: 'Mia', game: 'Harvest' } })
      guest.begin()
      guest.knock('Ida')
      answers(new Promise(() => {}))
      expect(read).toStrictEqual([])
      guest.enterCode('K7M2 X9PQ')
      await comes('asked (Mia)')
      expect(seen).toStrictEqual(['name', 'code', 'knocking', 'asked', 'asked (Mia)'])
      expect(read).toStrictEqual(['k7m2x9pq'])
    })

    await it('hears nothing any more of the door of a code from before', async () => {
      let late: (sign: DoorSign) => void = () => {}
      const { guest, seen, comes, answers } = visit({
        signOf: async (code) =>
          code === 'aaaabbbb' ? { who: 'Ben', game: 'Race' } : new Promise((resolve) => (late = resolve)),
      })
      guest.begin()
      answers(new JoinError('not-found'))
      guest.knock('Ida')
      await comes('code')
      answers(new Promise(() => {}))
      guest.enterCode('aaaabbbb')
      await comes('asked (Ben)')
      late({ who: 'Mia', game: 'Harvest' })
      await Promise.resolve()
      await guest.leave()
      expect(seen.at(-1)).toBe('name (Ben, Race)')
    })

    await it('says that the place waits, and goes back to it with one press', async () => {
      const { guest, seen, asked, comes } = visit({ ticket: 'mine' })
      guest.begin(true)
      expect(seen).toStrictEqual(['back'])
      expect(guest.isInRun).toBe(false)
      guest.knock('Ida')
      await comes('playing')
      expect(asked).toStrictEqual([{ code: 'k7m2x9pq', name: 'Ida', ticket: 'mine' }])
      expect(guest.isInRun).toBe(true)
      await guest.leave()
      expect(guest.isInRun).toBe(false)
    })

    await it('gives the place up that waits when they do not want it any more', async () => {
      const { guest, seen, asked, comes } = visit({ ticket: 'mine' })
      guest.begin(true)
      await guest.leave()
      expect(seen).toContain('over left')
      await comes('goodbye')
      expect(asked).toStrictEqual([{ code: 'k7m2x9pq', name: undefined, ticket: 'mine', onlyBack: true }])
    })

    await it('is like the first time when the place is somebody else’s by then', async () => {
      const { guest, seen, comes, answers } = visit({ ticket: 'mine' })
      guest.begin(true)
      answers(new Promise(() => {}))
      guest.knock('Ida')
      await comes('asked')
      await guest.leave()
      expect(seen.at(-1)).toBe('name')
    })

    await it('is called off before somebody said Yes, and nothing comes of it later', async () => {
      const { guest, seen, lines, answers } = visit()
      let sayYes = () => {}
      answers(
        new Promise<void>((resolve) => {
          sayYes = resolve
        }),
      )
      guest.begin()
      guest.knock('Ida')
      await guest.leave()
      expect(seen).toStrictEqual(['name', 'knocking', 'asked', 'name'])
      sayYes()
      await until(() => lines.length > 0 && seen.includes('goodbye'))
      expect(seen).toStrictEqual(['name', 'knocking', 'asked', 'name', 'goodbye'])
    })

    await it('says why nobody opens, and knocks again on the same page', async () => {
      const { guest, seen, comes, answers } = visit()
      answers(new JoinError('turned-away'))
      guest.knock('Ida')
      await comes('over turned-away')
      expect(seen.at(-1)).toBe('over turned-away')
      answers('yes')
      // The tap is good for the whole screen: this page stays.
      expect(guest.again()).toBe(true)
      await comes('playing')
      expect(seen).not.toContain('restarts')
      await guest.leave()
    })

    await it('goes back by itself when the line breaks, with the picture of before and without a question', async () => {
      const { guest, seen, asked, lines, app, comes, answers } = visit()
      guest.knock('Ida')
      await comes('playing')
      seen.length = 0
      answers(new JoinError('no-answer'))
      app.isThere = false
      lines[0].events.emit('ended', { by: 'lost' })
      expect(seen).toStrictEqual(['hangs up', 'searching (Mia)'])
      await until(() => asked.length > 3)
      answers('yes')
      await comes('playing')
      expect(seen).toStrictEqual(['hangs up', 'searching (Mia)', 'keeps ticket 2', 'playing'])
      expect(asked[1]).toStrictEqual({ code: 'k7m2x9pq', name: 'Ida', ticket: 'ticket 1', onlyBack: true })
      await guest.leave()
    })

    await it('lets the place be when they went back to it on another page, and takes it again when asked to', async () => {
      const { guest, seen, asked, lines, place, comes } = visit({ ticket: 'mine' })
      guest.begin(true)
      expect(place.taken).toBe(0)
      guest.knock('Ida')
      expect([place.taken, asked[0].ticket]).toStrictEqual([1, 'mine'])
      await comes('playing')
      seen.length = 0
      place.isElsewhere = true
      lines[0].events.emit('ended', { by: 'lost' })
      expect(seen).toStrictEqual(['hangs up', 'stops', 'keeps null', 'over elsewhere'])
      guest.again()
      await comes('restarts')
      expect(asked.length).toBe(1)
    })

    await it('does not knock anew when it was elsewhere before a game was open here', async () => {
      const { guest, asked, place, comes } = visit({ ticket: 'mine' })
      place.isElsewhere = true
      guest.goOn({ name: 'Ida', who: 'Mia', isBuilding: false })
      await comes('over elsewhere')
      // Not good for the whole screen: a page that is loaded anew leaves it.
      expect(guest.again()).toBe(false)
      await comes('restarts')
      expect(asked.length).toBe(0)
    })

    await it('takes the place when it goes back in by itself', async () => {
      const { guest, place, comes } = visit({ ticket: 'mine' })
      guest.goOn({ name: 'Ida', who: 'Mia', isBuilding: false })
      expect(place.taken).toBe(1)
      await comes('playing')
      await guest.leave()
    })

    await it('hangs up and goes back when the page slept and nothing comes over its line any more', async () => {
      const { guest, seen, clock, lines, comes } = visit()
      guest.knock('Ida')
      await comes('playing')
      lines[0].isAsleep = true
      clock.now += 60_000
      await until(() => seen.includes('asks'))
      clock.now += 3_000
      await until(() => seen.includes('keeps ticket 2'))
      await comes('playing')
      expect(seen.filter((one) => one !== 'asks').slice(-4)).toStrictEqual([
        'hangs up',
        'searching (Mia)',
        'keeps ticket 2',
        'playing',
      ])
      await guest.leave()
    })

    await it('stays on a line that says something after the sleep', async () => {
      const { guest, seen, clock, lines, comes } = visit()
      guest.knock('Ida')
      await comes('playing')
      lines[0].isAsleep = true
      clock.now += 60_000
      await until(() => seen.includes('asks'))
      lines[0].hears('play/anything')
      clock.now += 3_000
      // Longer than between two looks.
      await new Promise((done) => setTimeout(done, 250))
      expect(lines.length).toBe(1)
      expect(seen.at(-1)).toBe('asks')
      await guest.leave()
    })

    await it('gives a long search the whole page, and says when nobody is found', async () => {
      const { guest, seen, clock, lines, app, comes, answers } = visit()
      guest.knock('Ida')
      await comes('playing')
      answers(new JoinError('no-answer'))
      app.isThere = false
      lines[0].events.emit('ended', { by: 'lost' })
      clock.now += 16_000
      await comes('searching (Mia) for long')
      clock.now += 170_000
      await comes('nobody any more')
      expect(seen.slice(-3)).toStrictEqual(['stops', 'keeps null', 'nobody any more'])
    })

    await it('is told that it took too long when another door is there by then, and is not asked for the code in vain', async () => {
      const { guest, asked, lines, comes, answers } = visit()
      guest.knock('Ida')
      await comes('playing')
      answers(new JoinError('not-found'))
      lines[0].events.emit('ended', { by: 'lost' })
      await comes('over too-late')
      // Every wrong code counts at the door.
      expect(asked.length).toBe(2)
    })

    await it('stops in the middle of a search, and says goodbye when they are there again', async () => {
      const { guest, seen, asked, lines, app, comes, answers } = visit()
      guest.knock('Ida')
      await comes('playing')
      answers(new JoinError('no-answer'))
      app.isThere = false
      lines[0].events.emit('ended', { by: 'lost' })
      await guest.leave()
      expect(seen.at(-1)).toBe('over left')
      const tries = asked.length
      await until(() => asked.length > tries)
      answers('yes')
      await comes('goodbye')
      expect(asked.at(-1)).toStrictEqual({ code: 'k7m2x9pq', name: undefined, ticket: 'ticket 1', onlyBack: true })
      expect(lines.length).toBe(2)
    })

    await it('takes a new page when the app answers and yet no line comes about', async () => {
      const { guest, seen, asked, lines, comes, answers } = visit()
      guest.knock('Ida')
      await comes('playing')
      answers(new JoinError('no-answer'))
      lines[0].events.emit('ended', { by: 'lost' })
      await comes('restarts, Ida goes back to Mia')
      expect(asked.length).toBe(3)
      expect(seen).toContain('stops')
    })

    await it('takes a new page when they play another game by now', async () => {
      const { guest, lines, app, comes } = visit()
      guest.knock('Ida')
      await comes('playing')
      app.at = '/game/other/game.json'
      lines[0].events.emit('ended', { by: 'lost' })
      await comes('restarts, Ida goes back to Mia')
    })

    await it('goes back on a new page without a press, and does not load that one anew again and again', async () => {
      const { guest, seen, asked, comes, answers } = visit({ ticket: 'mine' })
      answers(new JoinError('no-answer'))
      guest.goOn({ name: 'Ida', who: 'Mia', isBuilding: false })
      expect(seen).toStrictEqual(['searching (Mia) without a picture'])
      await until(() => asked.length > 6)
      answers('yes')
      await comes('playing')
      expect(seen).not.toContain('restarts, Ida goes back to Mia')
      await guest.leave()
    })

    await it('asks whether somebody is there before it is loaded anew, and stays where it is when nobody is', async () => {
      const { guest, seen, app, comes } = visit()
      guest.knock('Ida')
      await comes('playing')
      await guest.leave()
      app.isThere = false
      seen.length = 0
      for (const time of [1, 2]) {
        guest.again()
        expect(seen.at(-1)).toBe('looking')
        await comes('nobody')
        expect(app.asked).toBe(time)
      }
      expect(seen).not.toContain('restarts')
      app.tell?.()
      await comes('restarts')
    })

    await it('says that nobody is there when the app is gone before the first knock', async () => {
      const { guest, app, comes, answers } = visit()
      answers(new JoinError('no-answer'))
      app.isThere = false
      guest.knock('Ida')
      await comes('nobody')
    })

    await it('says that nobody answers when the app is there and yet no line comes about', async () => {
      const { guest, comes, answers } = visit()
      answers(new JoinError('no-answer'))
      guest.knock('Ida')
      await comes('over no-answer')
    })

    await it('asks for the code without calling it wrong when it is one from before', async () => {
      const { guest, comes, answers } = visit()
      answers(new JoinError('not-found'))
      guest.knock('Ida')
      await comes('code')
    })

    await it('comes back to the place it had before the page was loaded anew', async () => {
      const { guest, asked, comes } = visit({ ticket: 'from before' })
      guest.knock('Ida')
      await comes('playing')
      expect(asked[0].ticket).toBe('from before')
      await guest.leave()
    })

    await it('gives the place up, stops the game and begins anew after every other end', async () => {
      for (const end of ['left', 'they-left', 'sent-away', 'other-version', 'no-game']) {
        const { guest, seen, lines, picture, comes } = visit()
        guest.knock('Ida')
        await comes('playing')
        seen.length = 0
        if (end === 'left') await guest.leave()
        else if (end === 'they-left') lines[0].events.emit('ended', { by: 'peer' })
        else picture.problem = end === 'other-version' ? 'other-app' : end === 'no-game' ? 'failed' : 'sent-away'
        await until(() => seen.includes(`over ${end}`))
        expect(seen.slice(0, 3)).toStrictEqual(['stops', 'keeps null', `over ${end}`])
        guest.again()
        await comes('restarts')
      }
    })

    await it('says when the game does not open, and does not try to open it a second time', async () => {
      const { guest, seen, comes } = visit({ fails: true })
      guest.knock('Ida')
      await comes('goodbye')
      expect(seen).toContain('over no-game')
      guest.again()
      await comes('restarts')
    })

    await it('opens the game once, also when the line breaks meanwhile', async () => {
      const { guest, seen, lines, comes, opensAfter } = visit()
      const { promise, resolve } = Promise.withResolvers<void>()
      opensAfter(promise)
      guest.knock('Ida')
      await comes('opens /game/secret/game.json')
      lines[0].events.emit('ended', { by: 'lost' })
      expect(seen.at(-1)).toBe('searching (Mia) without a picture')
      resolve()
      await comes('playing')
      expect(seen.filter((one) => one.startsWith('opens'))).toStrictEqual(['opens /game/secret/game.json'])
      await guest.leave()
    })

    await it('fetches the page anew when the app there is another version by now', async () => {
      const { guest, comes, answers } = visit()
      answers(new JoinError('other-version'))
      guest.knock('Ida')
      await comes('over other-version')
      guest.again()
      await comes('restarts')
    })

    await it('waits when they go back to building, on a page that is loaded anew for the next game', async () => {
      const { guest, seen, lines, comes } = visit()
      guest.knock('Ida')
      await comes('playing')
      seen.length = 0
      lines[0].hears('play/building')
      // Without a goodbye: the place is kept for that page.
      await comes('restarts, Ida waits for Mia')
      expect(seen).toStrictEqual(['waiting (Mia)', 'hangs up', 'stops', 'restarts, Ida waits for Mia'])
    })

    await it('goes to a new page only once the music is let go, or WebKit locks up', async () => {
      const [first, second] = [visit(), visit()]
      for (const { guest, seen, lines, comes, isSilentAfter } of [first, second]) {
        const { promise, resolve } = Promise.withResolvers<void>()
        isSilentAfter(promise)
        guest.knock('Ida')
        await comes('playing')
        if (guest === first.guest) lines[0].hears('play/building')
        else {
          await guest.leave()
          guest.again()
        }
        await until(() => seen.includes('stops'))
        // Ten times as long as this page takes to see that somebody is there.
        await new Promise((passed) => setTimeout(passed, 50))
        expect(seen.some((one) => one.startsWith('restarts'))).toBe(false)
        resolve()
        await until(() => seen.at(-1)?.startsWith('restarts') === true)
      }
    })

    await it('does not go to a new page for the next game either when nobody answers, and looks for them instead', async () => {
      const { guest, seen, asked, lines, app, comes, answers } = visit()
      guest.knock('Ida')
      await comes('playing')
      answers(new JoinError('no-answer'))
      app.isThere = false
      lines[0].hears('play/building')
      await until(() => asked.length > 3)
      expect(seen).not.toContain('restarts, Ida waits for Mia')
      expect(seen.at(-1)).toBe('stops')
      app.isThere = true
      await comes('restarts, Ida waits for Mia')
    })

    await it('goes back in by itself after that, and is in the next run without a press', async () => {
      const { guest, seen, asked, lines, comes } = visit({ ticket: 'mine', isBuilding: true })
      guest.goOn({ name: 'Ida', who: 'Mia', isBuilding: true })
      await until(() => seen.includes('keeps ticket 1'))
      expect(asked).toStrictEqual([{ code: 'k7m2x9pq', name: 'Ida', ticket: 'mine', onlyBack: true }])
      expect(seen).toStrictEqual(['waiting (Mia)', 'keeps ticket 1'])
      lines[0].tells()
      await comes('playing')
      expect(seen.slice(-3)).toStrictEqual(['coming', 'opens /game/secret/game.json', 'playing'])
      await guest.leave()
    })

    await it('waits on the same page when it comes back in the middle of the building', async () => {
      const { guest, seen, lines, comes } = visit({ ticket: 'mine', isBuilding: true })
      guest.knock('Ida')
      await comes('waiting (Mia)')
      lines[0].tells()
      await comes('playing')
      expect(seen).not.toContain('restarts, Ida waits for Mia')
      await guest.leave()
    })

    await it('stops while it waits, by a press or because they let this player go', async () => {
      for (const end of ['left', 'sent-away', 'they-left']) {
        const { guest, seen, lines, comes } = visit({ ticket: 'mine', isBuilding: true })
        guest.knock('Ida')
        await comes('waiting (Mia)')
        if (end === 'left') await guest.leave()
        else if (end === 'sent-away') lines[0].hears('play/sent-away')
        else lines[0].events.emit('ended', { by: 'peer' })
        expect(seen).toContain(`over ${end}`)
        expect(seen).toContain('keeps null')
      }
    })

    await it('says when the changed game does not open, and waits for the one after it', async () => {
      const { guest, seen, lines, comes } = visit({ ticket: 'mine', isBuilding: true, fails: true })
      guest.knock('Ida')
      await comes('waiting (Mia)')
      lines[0].tells()
      await comes('waiting broken (Mia)')
      expect(seen).toContain('says play/cannot')
      lines[0].hears('play/building')
      await comes('restarts, Ida waits for Mia')
    })

    await it('does the same when the changed game breaks only once its picture is on', async () => {
      const { guest, seen, lines, picture, comes } = visit({ ticket: 'mine', isBuilding: true })
      guest.goOn({ name: 'Ida', who: 'Mia', isBuilding: true })
      await until(() => seen.includes('keeps ticket 1'))
      lines[0].tells()
      await comes('playing')
      seen.length = 0
      picture.problem = 'failed'
      await comes('waiting broken (Mia)')
      expect(seen).toStrictEqual(['stops', 'says play/cannot', 'waiting broken (Mia)'])
      lines[0].hears('play/building')
      await comes('restarts, Ida waits for Mia')
    })

    await it('says who is building to somebody who knocks meanwhile', async () => {
      const { guest, comes, answers } = visit()
      answers(new JoinError('is-building', undefined, 'Mia'))
      guest.knock('Ida')
      await comes('over is-building (Mia)')
      await guest.leave()
    })

    await it('says when somebody only looks on, and when the others are looked for', async () => {
      const { guest, lines, picture, comes } = visit()
      guest.knock('Ida')
      await comes('playing')
      picture.plays = null
      await comes('playing looks on')
      lines[0].events.emit('link-changed', { reconnecting: true })
      picture.isLooking = false
      await comes('searching (Mia)')
      lines[0].events.emit('link-changed', { reconnecting: false })
      picture.isLooking = true
      await comes('playing looks on')
      await guest.leave()
    })
  })
}
