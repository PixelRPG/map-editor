import { describe, expect, it } from '@gjsify/unit'
import { type DeviceLine, type DeviceLineEvents, JoinError, LineEvents, type LookOnProblem } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { GuestVisit, type VisitStage } from './guest-visit.ts'

/** A page and the device at the other end, both without a net between them. */
function visit({
  code = 'k7m2x9pq' as string | null,
  ticket = null as string | null,
  fails = false,
  isBuilding = false,
} = {}) {
  const seen: string[] = []
  const asked: { code: string; name: string; ticket?: string }[] = []
  const lines: {
    events: LineEvents<DeviceLineEvents>
    isReconnecting: boolean
    /** Where the game is. */
    tells(): void
    hears(kind: string): void
  }[] = []
  const picture = { problem: null as LookOnProblem | null, plays: 'player-2' as string | null, isLooking: true }
  let opened: Promise<void> | null = null
  let door: 'yes' | JoinError | Promise<void> = 'yes'
  function line() {
    const events = new LineEvents<DeviceLineEvents>()
    const one = {
      events,
      ticket: `ticket ${lines.length + 1}`,
      isReconnecting: false,
      otherName: 'Mia',
      send: ({ kind }: { kind: string }) => {
        if (kind !== 'game/where') seen.push(`says ${kind}`)
        else if (isBuilding) events.emit('message', { kind: 'play/building' })
        else one.tells()
      },
      tells: () => events.emit('message', { kind: 'game/there', payload: { at: '/game/secret/game.json' } }),
      hears: (kind: string) => events.emit('message', { kind }),
      leave: async () => {
        seen.push('goodbye')
        events.emit('ended', { by: 'me' })
      },
    }
    lines.push(one)
    return one
  }
  const guest = new GuestVisit(
    {
      join: async (code, { name, ticket, onWaiting }) => {
        asked.push({ code, name, ticket })
        onWaiting()
        if (door instanceof Promise) await door
        if (door instanceof JoinError) throw door
        return line() as unknown as DeviceLine
      },
      open: async (file) => {
        seen.push(`opens ${file}`)
        await opened
        if (fails) throw new Error('broken')
        return { playAlong: () => picture, stop: () => seen.push('stops') }
      },
      show: (stage: VisitStage) => {
        const more = stage.at === 'over' ? stage.why : stage.at === 'code' ? stage.isWrong : null
        const who = 'who' in stage && stage.who ? `(${stage.who})` : null
        const broken = stage.at === 'waiting' && stage.isBroken && 'broken'
        const note = stage.at === 'playing' ? [stage.looksOn && 'looks on', stage.isSearching && 'searches'] : []
        seen.push([stage.at, more, broken, who, ...note].filter((word) => word !== null && word !== false).join(' '))
      },
      keep: (ticket) => seen.push(`keeps ${ticket}`),
      restart: () => seen.push('restarts'),
      restartWaiting: ({ name, who }) => seen.push(`restarts, ${name} waits for ${who}`),
    },
    code,
    ticket,
  )
  return {
    guest,
    seen,
    asked,
    lines,
    picture,
    answers: (next: typeof door) => {
      door = next
    },
    opensAfter: (until: Promise<void>) => {
      opened = until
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
      guest.again()
      await comes('playing')
      expect(seen).not.toContain('restarts')
      await guest.leave()
    })

    await it('keeps the place and the game when the line breaks, and comes back without a question', async () => {
      const { guest, seen, asked, lines, comes } = visit()
      guest.knock('Ida')
      await comes('playing')
      lines[0].events.emit('ended', { by: 'lost' })
      expect(seen.at(-1)).toBe('over lost')
      seen.length = 0
      guest.again()
      await comes('playing')
      expect(seen).toStrictEqual(['knocking', 'asked', 'keeps ticket 2', 'playing'])
      expect(asked[1].ticket).toBe('ticket 1')
      await guest.leave()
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
        expect(seen.at(-1)).toBe('restarts')
      }
    })

    await it('says when the game does not open, and does not try to open it a second time', async () => {
      const { guest, seen, comes } = visit({ fails: true })
      guest.knock('Ida')
      await comes('goodbye')
      expect(seen).toContain('over no-game')
      guest.again()
      expect(seen.at(-1)).toBe('restarts')
    })

    await it('plays nothing when the line broke while the game was opened', async () => {
      const { guest, seen, lines, comes, opensAfter } = visit()
      const { promise, resolve } = Promise.withResolvers<void>()
      opensAfter(promise)
      guest.knock('Ida')
      await comes('opens /game/secret/game.json')
      lines[0].events.emit('ended', { by: 'lost' })
      resolve()
      // Longer than the page takes to look whether there is a picture.
      await new Promise((done) => setTimeout(done, 250))
      expect(seen.at(-1)).toBe('over lost')
    })

    await it('fetches the page anew when the app there is another version by now', async () => {
      const { guest, seen, comes, answers } = visit()
      answers(new JoinError('other-version'))
      guest.knock('Ida')
      await comes('over other-version')
      guest.again()
      expect(seen.at(-1)).toBe('restarts')
    })

    await it('waits when they go back to building, on a page that is loaded anew for the next game', async () => {
      const { guest, seen, lines, comes } = visit()
      guest.knock('Ida')
      await comes('playing')
      seen.length = 0
      lines[0].hears('play/building')
      // Without a goodbye: the place is kept for that page.
      expect(seen).toStrictEqual(['stops', 'restarts, Ida waits for Mia'])
      lines[0].events.emit('ended', { by: 'lost' })
      expect(seen.length).toBe(2)
    })

    await it('goes back in by itself after that, and is in the next run without a press', async () => {
      const { guest, seen, asked, lines, comes } = visit({ ticket: 'mine', isBuilding: true })
      guest.goOn({ name: 'Ida', who: 'Mia' })
      await until(() => seen.includes('keeps ticket 1'))
      expect(asked).toStrictEqual([{ code: 'k7m2x9pq', name: 'Ida', ticket: 'mine' }])
      await comes('waiting (Mia)')
      expect(seen.at(0)).toBe('waiting (Mia)')
      expect(seen.at(-1)).toBe('waiting (Mia)')
      // Nothing comes before the others play again.
      expect(seen).not.toContain('coming')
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
      expect(seen.at(-1)).toBe('restarts, Ida waits for Mia')
    })

    await it('does the same when the changed game breaks only once its picture is on', async () => {
      const { guest, seen, lines, picture, comes } = visit({ ticket: 'mine', isBuilding: true })
      guest.goOn({ name: 'Ida', who: 'Mia' })
      await until(() => lines.length > 0)
      lines[0].tells()
      await comes('playing')
      seen.length = 0
      picture.problem = 'failed'
      await comes('waiting broken (Mia)')
      expect(seen).toStrictEqual(['stops', 'says play/cannot', 'waiting broken (Mia)'])
      lines[0].hears('play/building')
      expect(seen.at(-1)).toBe('restarts, Ida waits for Mia')
    })

    await it('says who is building to somebody who knocks meanwhile', async () => {
      const { guest, comes, answers } = visit()
      answers(new JoinError('is-building', undefined, 'Mia'))
      guest.knock('Ida')
      await comes('over is-building (Mia)')
      await guest.leave()
    })

    await it('says when somebody only looks on, and when the others are looked for', async () => {
      const { guest, seen, lines, picture, comes } = visit()
      guest.knock('Ida')
      await comes('playing')
      picture.plays = null
      await comes('playing looks on')
      lines[0].isReconnecting = true
      picture.isLooking = false
      await comes('playing looks on searches')
      expect(seen.slice(-2)).toStrictEqual(['playing looks on', 'playing looks on searches'])
      await guest.leave()
    })
  })
}
