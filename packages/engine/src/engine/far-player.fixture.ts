/**
 * Somebody at another device in a game that is played in this process: the
 * leader hears of them only what goes over a line, and that line breaks and
 * comes back when a spec says so. What is on their screen they see in the game
 * itself, on the map their hero is on, so there is no second engine and it is as fast as one.
 */

import { frames, type Hands, type PlayedPage, until } from '../../../../scripts/browser/player.mjs'
import { AskStateComponent, DialogueStateComponent } from '../components/index.ts'
import { HANDS_KIND } from '../play-line/hands.ts'
import { HandsOut } from '../play-line/hands-out.ts'
import { madeUpLine } from '../play-line/made-up-line.fixture.ts'
import { LOOK_ON_KIND, READY_KIND, REPLY_KIND, SCENE_KIND, sceneWordIn } from '../play-line/messages.ts'
import { GuestSeats } from '../sync/guest-seats.ts'
import type { DeviceLine } from '../sync/device-line.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { heroOf } from '../services/heroes.ts'
import { livingMaps } from '../services/scene-life.ts'
import { SessionState } from '../utils/session-state.ts'
import type { harvestPage } from './harvest-page.fixture.ts'

const FRAME_MS = 16
/**
 * Half of the way the stick goes: a real device shows the own hero at once, this one only when the
 * leader has moved them, and at full speed they are a tile further by then and circle around every door.
 */
const TILT = 0.5
const STICK: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-TILT, 0],
  ArrowRight: [TILT, 0],
  ArrowUp: [0, -TILT],
  ArrowDown: [0, TILT],
}
const NOTHING = { moveX: 0, moveY: 0, actionHeld: false, attackHeld: false }

export function farPlayer(game: Awaited<ReturnType<typeof harvestPage>>, who: string, name: string) {
  const { engine } = game
  const { together } = engine
  const scene = () => (livingMaps(game.scene().engine).find((one) => heroOf(one, who)) ?? game.scene()) as MapScene
  const page = game.pageElsewhere(scene)
  // The door waits by the clock of this machine, so here it is told when it is over.
  const door = new GuestSeats(3, 600_000, (list) => together.doorKeeps(list))
  let now = 0
  let line: ReturnType<typeof madeUpLine> | null = null
  let ticket: string | undefined
  let seat = 0
  let sceneNumber = 0
  let out: HandsOut | null = null
  let wish = { ...NOTHING }

  const come = () => {
    const made = madeUpLine(() => now, { delayMs: 40, jitterMs: 20, loss: 0.02 })
    const answer = door.admit({ events: made.host.events, replace: made.hangUp } as unknown as DeviceLine, ticket)
    if (!('ticket' in answer)) throw new Error(answer.refused)
    ;({ ticket, seat } = answer)
    line = made
    out = null
    made.guest.events.on('message', ({ kind, payload }) => {
      const word = kind === SCENE_KIND ? sceneWordIn(payload) : null
      if (!word) return
      sceneNumber = word.scene
      out = new HandsOut(word.scene)
      if (word.map) made.guest.send({ kind: READY_KIND, payload: { scene: word.scene } })
    })
    const { isBack } = answer
    together.lead(made.host, { name, place: seat, isBack, onSentAway: () => door.giveUp(seat) })
    made.guest.send({ kind: LOOK_ON_KIND, payload: { plays: true } })
  }
  const say = (number: number, optionId?: string) => {
    const payload = { scene: sceneNumber, number, ...(optionId !== undefined && { optionId }) }
    line?.guest.send({ kind: REPLY_KIND, payload })
  }
  const ask = () => SessionState.get(scene(), AskStateComponent)
  const press = async (button: 'actionHeld' | 'attackHeld') => {
    wish = { ...wish, [button]: true }
    await frames(page, 2)
    wish = { ...wish, [button]: false }
    await frames(page, 2)
  }
  const act = async () => {
    const question = ask()
    const text = SessionState.get(scene(), DialogueStateComponent)
    if (question) say(question.number, question.ids[question.highlight])
    else if (text) say(text.number)
    else return press('actionHeld')
    await frames(page, 8)
  }
  const hands: Hands = {
    async steer([code]) {
      const [moveX, moveY] = STICK[code]
      wish = { ...wish, moveX, moveY }
    },
    async stop() {
      wish = { ...wish, moveX: 0, moveY: 0 }
    },
    act,
    async strike() {
      wish = { ...wish, attackHeld: true }
    },
    async struck() {
      wish = { ...wish, attackHeld: false }
    },
    turnPage: act,
    async leave() {
      const question = ask()
      if (question?.cancelIndex != null) say(question.number, question.ids[question.cancelIndex])
      await frames(page, 8)
    },
    async answer(row) {
      await until(page as PlayedPage, 'the answers', (run) => run.ask?.rowsOpen)
      const question = ask()
      if (question) say(question.number, question.ids[row])
      await frames(page, 8)
    },
  }
  return {
    hands,
    page,
    come,
    /** Their device goes out of reach. */
    break() {
      line?.hangUp()
      line = null
      out = null
      wish = { ...NOTHING }
    },
    /** The leader waits no longer. Whoever comes after this is new. */
    giveUp: () => door.giveUp(seat),
    get isHere() {
      return line !== null
    },
    /** After every frame of the leader. */
    frame() {
      now += FRAME_MS
      line?.deliver()
      if (!line || !out) return
      out.ask(wish)
      const said = out.take(now)
      if (said) line.guest.sendFast({ kind: HANDS_KIND, payload: said })
      out.pass(FRAME_MS)
    },
  }
}
