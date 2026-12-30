/** Waiting for somebody with a device of their own, and the question about them. Really played, so it needs a canvas. */

import { describe, expect, it } from '@gjsify/unit'
import { Keys } from 'excalibur'
import { DialogueStateComponent, MenuStateComponent, PausedComponent } from '../components/index.ts'
import { endLinesWith, leaveLineSeat, sendLineAway, setLineSeatAway, takeLineSeat } from '../services/line-seats.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { MENU_WORDS } from '../services/menu-words.ts'
import { resolveText } from '../types/data/LocalizedText.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { company } from './play-along-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { GUEST, playTwo } from './two-devices-rig.ts'
import { ME } from './two-heroes-rig.ts'

async function withDoor() {
  const game = await company(2)
  const { together } = game.engine
  const seen = { opened: 0, answers: [] as string[] }
  together.offerDoor(() => {
    seen.opened++
    together.doorIs({ at: 'opening' })
  })
  const knock = (name: string | null) =>
    together.knock({
      name,
      answer: (yes) => {
        seen.answers.push(`${name} ${yes}`)
        together.knock(null)
      },
    })
  const toDoor = () => {
    game.press('keys', 'pause')
    game.pick('keys', 'players')
    game.pick('keys', 'other-device')
    game.frame()
  }
  return { ...game, together, seen, knock, toDoor }
}

export default async () => {
  await describe('somebody with another device', async () => {
    if (!DOM_AVAILABLE) return

    await it('is not offered where the host knows no way', async () => {
      const game = await company(2)
      game.press('keys', 'pause')
      game.pick('keys', 'players')
      expect(game.rows()).not.toContain('other-device')
    })

    await it('is waited for on a page that follows the door, and it is opened once', async () => {
      const { together, seen, ...game } = await withDoor()
      game.toDoor()
      expect(game.labels()).toStrictEqual(['Back', 'One moment …'])
      together.doorIs({ at: 'open', code: 'k7m2p9qr', isListed: true })
      game.frame()
      expect(game.labels()[2]).toBe('Code: k7m2 p9qr')
      game.pick('keys', 'back')
      game.pick('keys', 'other-device')
      expect(game.labels()[2]).toBe('Code: k7m2 p9qr')
      expect(seen.opened).toBe(1)
      together.doorIs({ at: 'failed', why: 'No network.' })
      game.frame()
      expect(game.labels()).toStrictEqual(['Back', 'No network.'])
      game.pick('keys', 'back')
      game.pick('keys', 'other-device')
      expect(seen.opened).toBe(2)
    })

    await it('is tried once more where a browser had no way in, and not where it has one', async () => {
      const { together, seen, ...game } = await withDoor()
      game.toDoor()
      const open = { at: 'open', code: 'k7m2p9qr', isListed: true } as const
      const again = () => {
        game.frame()
        game.pick('keys', 'back')
        game.pick('keys', 'other-device')
        return seen.opened
      }
      together.doorIs({ ...open, browser: { lacks: 'no-home' } })
      expect(again()).toBe(2)
      together.doorIs({ ...open, browser: { address: '192.168.0.2:4280' } })
      expect(again()).toBe(2)
    })

    await it('reads what may be in the way when nobody comes for a while, and not once the page is new', async () => {
      const { together, engine, ...game } = await withDoor()
      game.toDoor()
      together.doorIs({ at: 'open', code: 'k7m2p9qr', isListed: true })
      const hint = () => {
        const menu = SessionState.get(engine.excalibur.currentScene, MenuStateComponent)
        return menu && topMenuPage(menu).rows.at(-1)?.details?.length
      }
      const wait = (seconds: number) => game.frame(seconds * 10, 100)
      wait(40)
      expect(hint()).toBe(undefined)
      wait(10)
      expect(hint()).toBe(2)
      game.pick('keys', 'back')
      game.pick('keys', 'other-device')
      expect(hint()).toBe(undefined)
    })

    await it('comes in with a Yes, and the run goes on', async () => {
      const { seen, ...game } = await withDoor()
      game.toDoor()
      game.knock('Fox')
      game.look()
      expect(game.pageId()).toBe('knock')
      game.pick('keys', 'yes')
      game.frame()
      expect(seen.answers).toStrictEqual(['Fox true'])
      expect(game.pageId()).toBe(null)
      expect(SessionState.get(game.scene(), PausedComponent)).toBeFalsy()
    })

    await it('the run stands still as long as the question is there', async () => {
      const { together, ...game } = await withDoor()
      game.keyDown(Keys.Right)
      expect(game.went(4)).toStrictEqual({ local: [1, 0] })
      game.knock('Fox')
      game.frame()
      expect(SessionState.get(game.scene(), PausedComponent)).toBeTruthy()
      expect(game.went(120)).toStrictEqual({ local: [0, 0] })
      together.knock(null)
      game.frame()
      expect(game.went(4)).toStrictEqual({ local: [1, 0] })
    })

    await it('is on the page of who plays by name, and stops there without a second seat at this device', async () => {
      const game = await withDoor()
      const excalibur = game.scene().engine
      const sent: string[] = []
      endLinesWith(excalibur, (playerId) => {
        sent.push(playerId)
        leaveLineSeat(excalibur, playerId, 'local')
      })
      expect(takeLineSeat(excalibur, 'local', 'Fox')).toBe('player-2')
      game.frame(2)
      game.press('keys', 'pause')
      expect(game.labels()).toContain('Who plays')
      game.pick('keys', 'players')
      const row = game.page()?.rows.find(({ id }) => id === 'player:player-2')
      expect(row?.details?.[0].text).toBe('Fox')
      game.pick('keys', 'player:player-2')
      game.pick('keys', 'player:player-2')
      game.frame()
      expect(sent).toStrictEqual(['player-2'])
      expect(game.pageId()).toBe(null)
      expect(game.engine.seats).toStrictEqual([])
    })

    await it('keeps the name when the line is lost for a while', async () => {
      const game = await withDoor()
      const excalibur = game.scene().engine
      takeLineSeat(excalibur, 'local', 'Fox')
      setLineSeatAway(excalibur, 'player-2', 29_000, 'local')
      expect(game.engine.seats[1].source).toStrictEqual({ kind: 'line', name: 'Fox', awayMs: 20_000 })
      setLineSeatAway(excalibur, 'player-2', null, 'local')
      expect(game.engine.seats[1].source).toStrictEqual({ kind: 'line', name: 'Fox' })
    })

    await it('is said to be away, with the way to where the waiting is ended, and to be back', async () => {
      const game = await withDoor()
      const excalibur = game.scene().engine
      takeLineSeat(excalibur, 'local', 'Fox')
      game.news()
      setLineSeatAway(excalibur, 'player-2', 0, 'local')
      expect(game.news()).toStrictEqual(['Fox is away. Pause and look at “Who plays”'])
      // The longer they are gone, the page says so, but the line at the top does not again.
      setLineSeatAway(excalibur, 'player-2', 20_000, 'local')
      expect(game.news()).toStrictEqual([])
      setLineSeatAway(excalibur, 'player-2', null, 'local')
      expect(game.news()).toStrictEqual(['Fox is back'])
      leaveLineSeat(excalibur, 'player-2', 'local')
      expect(game.news()).toStrictEqual(['Player 2 has stopped'])
    })

    await it('the page of who plays says since when somebody is away, and a press there ends the waiting', async () => {
      const game = await withDoor()
      const excalibur = game.scene().engine
      const sent: string[] = []
      endLinesWith(excalibur, (playerId) => sent.push(playerId))
      takeLineSeat(excalibur, 'local', 'Fox')
      setLineSeatAway(excalibur, 'player-2', 0, 'local')
      game.frame(2)
      game.press('keys', 'pause')
      game.pick('keys', 'players')
      const details = () => {
        const row = game.page()?.rows.find(({ id }) => id === 'player:player-2')
        return row?.details?.map(({ text }) => resolveText(text ?? '', 'en', 'en'))
      }
      expect(details()).toStrictEqual(['Fox', 'Just gone', 'The place is kept for now', 'Stop waiting'])
      setLineSeatAway(excalibur, 'player-2', 61_000, 'local')
      game.frame()
      expect(details()?.[1]).toBe('Away for a minute')
      game.pick('keys', 'player:player-2')
      expect(resolveText(game.page()?.title ?? '', 'en', 'en')).toBe('Stop waiting for Fox?')
      // Time goes on behind the question, and it stays.
      setLineSeatAway(excalibur, 'player-2', 70_000, 'local')
      game.frame()
      expect(game.pageId()).toBe('player-stops')
      game.pick('keys', 'player:player-2')
      expect([sent, game.pageId()]).toStrictEqual([['player-2'], null])
    })

    await it('takes the question back when the one it is about comes back meanwhile', async () => {
      const game = await withDoor()
      const excalibur = game.scene().engine
      takeLineSeat(excalibur, 'local', 'Fox')
      setLineSeatAway(excalibur, 'player-2', 0, 'local')
      game.frame(2)
      game.press('keys', 'pause')
      game.pick('keys', 'players')
      game.pick('keys', 'player:player-2')
      setLineSeatAway(excalibur, 'player-2', null, 'local')
      game.frame()
      expect(game.pageId()).toBe('players')
    })

    await it('reads why it stands still while the leader is asked about one more, and what comes after it', async () => {
      const rig = await playTwo()
      const { engine } = rig.leader.game
      const page = () => {
        const menu = SessionState.get(rig.guest.game.scene(), MenuStateComponent)
        return menu && topMenuPage(menu).rows.map(({ label }) => label)
      }
      // The last row leads to their own menu.
      const asked = [MENU_WORDS.oneMore, MENU_WORDS.goesOnSoon, MENU_WORDS.menu]
      engine.together.offerDoor(() => {})
      const knock = () => engine.together.knock({ name: 'Fox', answer: () => {} })
      knock()
      // Longer than a line may be silent: a question says that somebody is there.
      await rig.pass(4000)
      expect(page()).toStrictEqual(asked)
      // However long the leader thinks about it, one may look into one's own bag, or leave.
      rig.guest.game.engine.pauseRun()
      await rig.pass()
      expect(page()?.[0]).toBe(MENU_WORDS.continue)
      rig.guest.game.engine.resumeRun()
      await rig.pass()
      expect(page()).toStrictEqual(asked)
      engine.together.knock(null)
      await rig.pass()
      expect(page()).toBe(null)
      engine.pauseRun()
      await rig.pass()
      expect(page()).toStrictEqual([MENU_WORDS.theyPaused, MENU_WORDS.menu])
      knock()
      await rig.pass()
      expect(page()).toStrictEqual(asked)
      engine.together.knock(null)
      await rig.pass()
      expect(page()).toStrictEqual([MENU_WORDS.theyPaused, MENU_WORDS.menu])
    })

    await it('hears that they were let go, and comes back only as somebody new', async () => {
      const rig = await playTwo()
      const { together } = rig.leader.game.engine
      expect(rig.along.plays).toBe('player-2')
      let ended = 0
      rig.leave()
      together.lead(rig.line.host, { name: 'Fox', onSentAway: () => ended++ })
      const again = rig.guest.game.engine.together.playAlong(rig.line.guest)
      await rig.pass(800)
      expect(rig.leader.game.engine.seats[1].source).toStrictEqual({ kind: 'line', name: 'Fox' })
      sendLineAway(rig.leader.game.scene().engine, 'player-2')
      await rig.pass(400)
      expect([ended, again.problem, together.guestCount]).toStrictEqual([1, 'sent-away', 0])
      expect(rig.leader.game.engine.seats).toStrictEqual([])
    })

    await it('leaves their things to the first player when they are let go, and has them again when let in anew', async () => {
      const rig = await playTwo()
      const { engine } = rig.leader.game
      const bags = () => [ME, GUEST].map((playerId) => engine.getRuntimeSnapshot()?.players[playerId]?.bag)
      engine.setBagItem(GUEST, 'apple', 2)
      sendLineAway(rig.leader.game.scene().engine, GUEST)
      await rig.pass(400)
      expect(bags()).toStrictEqual([{ apple: 2 }, {}])
      rig.leave()
      engine.together.lead(rig.line.host, { name: 'Fox' })
      const again = rig.guest.game.engine.together.playAlong(rig.line.guest)
      await rig.pass(800)
      expect([again.plays, bags()]).toStrictEqual([GUEST, [{}, { apple: 2 }]])
    })

    await it('stays outside with a No, and the page that waits is there again', async () => {
      const { seen, ...game } = await withDoor()
      game.toDoor()
      game.knock('Fox')
      game.look()
      game.press('keys', 'back')
      expect(seen.answers).toStrictEqual(['Fox false'])
      expect(game.pageId()).toBe('other-device')
    })

    await it('is asked about in the middle of a run and of a text, and hammering lets nobody in', async () => {
      const { seen, ...game } = await withDoor()
      game.scene().mapEvents.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hello.' })
      game.frame(2)
      game.knock(null)
      game.frame()
      expect(game.pageId()).toBe('knock')
      for (let i = 0; i < 3; i++) game.press('keys', 'ok')
      expect(seen.answers).toStrictEqual([])
      game.look()
      game.press('keys', 'ok')
      expect(seen.answers).toStrictEqual(['null false'])
      expect(game.pageId()).toBe(null)
      expect(SessionState.get(game.scene(), DialogueStateComponent)).toBeTruthy()
    })

    await it('takes the question with them when they leave, and the next one is asked about', async () => {
      const { together, ...game } = await withDoor()
      game.knock('Fox')
      game.frame()
      together.knock(null)
      game.frame()
      expect(game.pageId()).toBe(null)
      expect(SessionState.get(game.scene(), PausedComponent)).toBeFalsy()
      game.knock('Badger')
      game.frame()
      expect(game.pageId()).toBe('knock')
    })
  })
}
