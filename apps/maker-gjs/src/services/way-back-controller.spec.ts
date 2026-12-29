/** A guest whose session is over, and the ways back into the friend's game. */

import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'

import type { DiscoveredService } from './lan-discovery-parse.ts'
import type { SharedCopies } from './shared-copies.ts'
import { leadsBack, type WayBack } from './way-back.ts'
import { type WayBackAnswer, WayBackController } from './way-back-controller.ts'

const COPY = '/shared/abc/game-project.json'
const MIAS: WayBack = { code: 'abc', who: 'Mia', game: 'Meadow', alone: false }

const game = (txt: Record<string, string>): DiscoveredService => ({ name: 'x', host: 'h', address: 'a', port: 1, txt })
const SHARED = game({ room: 'abc', host: 'Mia', project: 'Meadow' })

/** A guest with a copy of Mia's game, on a network that a test fills. */
function guest(answer: WayBackAnswer = null) {
  const copies = { alone: false }
  const at = {
    path: null as string | null,
    onTheirOwn: true,
    nearby: [] as DiscoveredService[],
    hidden: null as DiscoveredService | null,
    looking: false,
    awake: true,
    knocks: 0,
  }
  const said: string[] = []
  const joined: { service: DiscoveredService | null; alone?: () => void }[] = []
  const asked: boolean[] = []
  let press = () => {}
  const wayBack = new WayBackController(
    {
      getProjectPath: () => at.path,
      isOnTheirOwn: () => at.onTheirOwn,
      getNearby: () => at.nearby,
      findByCode: (code) => at.nearby.find(({ txt }) => txt.room === code) ?? at.hidden,
      isAwake: async () => {
        at.knocks++
        return at.awake
      },
      setLooking: (looking) => {
        at.looking = looking
      },
      changed() {},
      sayShared: ({ who, game }, join) => {
        said.push(`${who}: ${game}`)
        press = join
      },
      ask: async (_back, isShared) => {
        asked.push(isShared)
        return answer
      },
      join: async (_back, service, alone) => joined.push({ service, alone }),
    },
    {
      wayBack: (path: string) => (path === COPY ? { ...MIAS, alone: copies.alone } : null),
      goAlone: () => {
        copies.alone = true
      },
    } as unknown as SharedCopies,
    20,
    20,
  )
  /** The network says something new. */
  const nearby = (...games: DiscoveredService[]) => {
    at.nearby = games
    wayBack.look()
  }
  const open = (path: string | null) => {
    at.path = path
    wayBack.refresh()
  }
  return { wayBack, at, said, joined, asked, copies, nearby, open, press: () => press() }
}

/** Only for what must NOT be said: without a pause to wait for, it would be said before the next timer. */
const moment = () => new Promise((resolve) => setTimeout(resolve, 0))
const TOLD = 'Mia: Meadow'

export default async () => {
  await describe('the way back into a friend’s game', async () => {
    await it('is there as long as the copy is open and nobody is connected', async () => {
      const { wayBack, at, open } = guest()
      open('/mine/game-project.json')
      expect(wayBack.current).toBeNull()
      open(COPY)
      expect(wayBack.current).toStrictEqual(MIAS)
      expect(at.looking).toBe(true)
      at.onTheirOwn = false
      wayBack.refresh()
      expect(wayBack.current).toBeNull()
      expect(at.looking).toBe(false)
    })

    await it('says once that the friend is there again, and once more after they were gone', async () => {
      const { said, open, nearby, joined, press } = guest()
      open(COPY)
      nearby(game({ room: 'xyz', host: 'Ben', project: 'Meadow' }))
      expect(said).toStrictEqual([])
      nearby(SHARED)
      nearby(SHARED)
      await until(() => said.length > 0)
      expect(said).toStrictEqual([TOLD])
      press()
      await until(() => joined.length > 0)
      expect(joined[0].service).toBe(SHARED)
      nearby()
      nearby(SHARED)
      await until(() => said.length > 1)
      expect(said).toStrictEqual([TOLD, TOLD])
    })

    await it('does not say so while the connection broke only just now', async () => {
      const { wayBack, said, open, nearby } = guest()
      wayBack.connected(1)
      wayBack.ended('lost')
      open(COPY)
      nearby(SHARED)
      expect(said).toStrictEqual([])
      await until(() => said.length > 0)
      expect(said).toStrictEqual([TOLD])
    })

    await it('does not say so of a friend whose laptop is closed, until it is open again', async () => {
      const { at, said, open, nearby } = guest()
      at.awake = false
      open(COPY)
      nearby(SHARED)
      nearby(SHARED)
      // The third knock comes after the answer to the second.
      await until(() => at.knocks > 2)
      expect(said).toStrictEqual([])
      at.awake = true
      await until(() => said.length > 0)
      expect(said).toStrictEqual([TOLD])
    })

    await it('offers only a share that began after the last one ended', async () => {
      const again = { ...SHARED, port: 2 }
      const [hidden, hiddenAgain] = [1, 2].map((port) => ({ ...game({ find: '1234' }), port }))
      for (const by of ['peer', 'me'] as const) {
        const { wayBack, at, said, open, nearby } = guest()
        wayBack.connected(SHARED.port)
        // The state is back before anybody says how it ended.
        open(COPY)
        nearby(SHARED)
        wayBack.ended(by)
        nearby(SHARED)
        at.hidden = hidden
        nearby()
        await moment()
        expect(said).toStrictEqual([])
        at.hidden = null
        nearby(SHARED, again)
        await until(() => said.length > 0)
        expect(said).toStrictEqual([TOLD])
        nearby()
        at.hidden = hiddenAgain
        wayBack.look()
        await until(() => said.length > 1)
        expect(said).toStrictEqual([TOLD, TOLD])
      }
    })

    await it('knocks at no share its host ended, but at one they only left', async () => {
      for (const by of ['peer', 'me'] as const) {
        const { wayBack, at, open, joined, asked } = guest('back')
        wayBack.connected(SHARED.port)
        wayBack.ended(by)
        open(COPY)
        at.nearby = [SHARED]
        await wayBack.pick(COPY, () => {})
        expect(asked).toStrictEqual([by === 'me'])
        expect(joined[0].service).toBe(by === 'me' ? SHARED : null)
      }
    })

    await it('tells again when it breaks a second time', async () => {
      const { wayBack, said, open, nearby } = guest()
      open(COPY)
      nearby(SHARED)
      await until(() => said.length > 0)
      wayBack.connected(null)
      wayBack.refresh()
      await until(() => said.length > 1)
      expect(said.length).toBe(2)
    })

    await it('knows the friend who began anew by the names, and one who is not listed by the code', async () => {
      expect(leadsBack(MIAS, game({ room: 'new', host: 'Mia', project: 'Meadow' }))).toBe(true)
      expect(leadsBack(MIAS, game({ room: 'new', host: 'Mia', project: 'Cave' }))).toBe(false)
      expect(leadsBack({ ...MIAS, who: null }, game({ room: 'new', project: 'Meadow' }))).toBe(false)
      const { at, said, open, joined, press } = guest()
      at.hidden = game({ find: '1234' })
      open(COPY)
      await until(() => said.length > 0)
      expect(said).toStrictEqual([TOLD])
      press()
      await until(() => joined.length > 0)
      expect(joined[0].service).toBeNull()
    })

    await it('goes by the code before the names, which anybody can take', async () => {
      const namesake = game({ room: 'new', host: 'Mia', project: 'Meadow' })
      const { at, wayBack, open, joined } = guest()
      open(COPY)
      at.nearby = [namesake, SHARED]
      await wayBack.goBack()
      at.nearby = [namesake]
      at.hidden = game({ find: '1234' })
      await wayBack.goBack()
      at.hidden = null
      await wayBack.goBack()
      expect(joined.map(({ service }) => service)).toStrictEqual([SHARED, null, namesake])
    })
  })

  await describe('going on with a game from the start page', async () => {
    const pick = async (one: ReturnType<typeof guest>, path = COPY) => {
      let opened = false
      await one.wayBack.pick(path, () => {
        opened = true
      })
      return opened
    }

    await it('opens a game of one’s own without a question', async () => {
      const one = guest('back')
      expect(await pick(one, '/mine/game-project.json')).toBe(true)
      expect(one.asked).toStrictEqual([])
    })

    await it('asks for a copy, and does nothing when nobody answers', async () => {
      const one = guest(null)
      expect(await pick(one)).toBe(false)
      expect(one.asked).toStrictEqual([false])
      expect(one.joined.length).toBe(0)
    })

    await it('goes back to the friend, and offers to go on alone where that does not work', async () => {
      const one = guest('back')
      one.at.nearby = [SHARED]
      expect(await pick(one)).toBe(false)
      expect(one.asked).toStrictEqual([true])
      expect(one.joined[0].service).toBe(SHARED)
      one.joined[0].alone?.()
      expect(one.copies.alone).toBe(true)
    })

    await it('asks somebody who goes on alone no more, until the friend is there', async () => {
      const one = guest('alone')
      expect(await pick(one)).toBe(true)
      expect(await pick(one)).toBe(true)
      expect(one.asked.length).toBe(1)
      one.at.nearby = [SHARED]
      expect(await pick(one)).toBe(true)
      expect(one.asked).toStrictEqual([false, true])
      // They know, and have just said no.
      one.open(COPY)
      await moment()
      expect(one.said).toStrictEqual([])
    })
  })
}
