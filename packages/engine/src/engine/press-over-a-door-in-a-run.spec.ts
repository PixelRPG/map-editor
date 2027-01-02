/** What a guest presses while the map behind a door is still being built: whole engines with a line between them. */

import { describe, expect, it } from '@gjsify/unit'
import { MenuInputComponent, MenuStateComponent } from '../components/index.ts'
import { HANDS_KIND, type Hands } from '../play-line/hands.ts'
import type { LookOnStart } from '../play-line/onlooker.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { EngineEvent } from '../types/index.ts'
import { until } from '../until.test-data.ts'
import type { InputIntent } from '../utils/player-input.ts'
import { SessionState } from '../utils/session-state.ts'
import { FRAME_MS, together } from './over-a-line-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { SECOND } from './seated-rig.ts'

const ACT = { actionHeld: true }
const SHORT_MS = 3 * FRAME_MS
/** Longer than a press counts, and longer than the picture of before stays without a page over it. */
const LONG_MS = 40 * FRAME_MS

/** A guest who has gone to the cave, and whose device still builds it. */
async function atTheDoor() {
  const rig = await together(1)
  const [guest] = rig.devices
  const { loader } = guest.game.engine as unknown as { loader: { lookOn(start: LookOnStart): Promise<void> } }
  const lookOn = loader.lookOn.bind(loader)
  let isBuilt = () => {}
  const building = new Promise<void>((resolve) => {
    isBuilt = resolve
  })
  let isAsked = false
  let isThere = false
  loader.lookOn = async (start) => {
    isAsked = true
    await building
    await lookOn({
      ...start,
      begin: (...world) => {
        start.begin(...world)
        isThere = true
      },
    })
  }
  const swings = { count: 0 }
  const { sendFast } = guest.line.guest
  Object.assign(guest.line.guest, {
    sendFast: (message: Parameters<typeof sendFast>[0]) => {
      if (message.kind === HANDS_KIND) swings.count = (message.payload as Hands).attack.count
      sendFast(message)
    },
  })
  await rig.go(SECOND)
  let acted = 0
  rig.cave().mapEvents.on(EngineEvent.PLAYER_ACTION_PRESSED, ({ playerId }) => {
    if (playerId === SECOND) acted++
  })
  // Few frames and time for each, for after 0.3 s by the clock of the rig a page comes up.
  for (let i = 0; i < 100 && !isAsked; i++) {
    await rig.pass(FRAME_MS)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  expect(guest.sees()[0]).toBe('room')
  return {
    swings,
    acted: () => acted,
    wish: guest.wish,
    async holds(wish: Partial<InputIntent>, ms: number) {
      Object.assign(guest.wish, wish)
      await rig.pass(ms)
      for (const key of Object.keys(guest.wish)) delete guest.wish[key as keyof InputIntent]
    },
    pass: rig.pass,
    page: () => {
      const menu = SessionState.get(guest.game.scene(), MenuStateComponent)
      return menu && topMenuPage(menu).id
    },
    /** The page has been there for long enough, by a clock that is not that of the rig. */
    hearsKeys() {
      const input = SessionState.get(guest.game.scene(), MenuInputComponent)
      if (input) input.hearsKeysFrom = 0
    },
    /** The last words of the map they left, still open in the picture of before. */
    says: (text: string) => guest.game.scene().mapEvents.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text }),
    async comes() {
      isBuilt()
      // No frame meanwhile: how long this computer builds is not how old the press is.
      await until(() => isThere)
      await rig.pass(600)
      expect(guest.sees()[0]).toBe('cave')
    },
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('A press of a guest while the map behind the door is being built', async () => {
    await it('is done once when the map is there', async () => {
      const rig = await atTheDoor()
      await rig.holds(ACT, SHORT_MS)
      await rig.pass(SHORT_MS)
      await rig.comes()
      expect(rig.acted()).toBe(1)
      await rig.holds(ACT, SHORT_MS)
      await rig.pass(300)
      expect(rig.acted()).toBe(2)
    })

    await it('is one, however often they pressed, and also while the button is still down', async () => {
      const rig = await atTheDoor()
      for (let i = 0; i < 3; i++) {
        await rig.holds(ACT, FRAME_MS)
        await rig.pass(FRAME_MS)
      }
      Object.assign(rig.wish, ACT)
      await rig.pass(SHORT_MS)
      await rig.comes()
      expect(rig.acted()).toBe(1)
    })

    await it('is none any more when the map took longer', async () => {
      const rig = await atTheDoor()
      await rig.holds(ACT, SHORT_MS)
      await rig.pass(LONG_MS)
      await rig.comes()
      expect(rig.acted()).toBe(0)
    })

    await it('is done behind the page "One moment", too, which hears nothing yet', async () => {
      const rig = await atTheDoor()
      await rig.pass(LONG_MS)
      expect(rig.page()).toBe('looks-on-moment')
      await rig.holds(ACT, SHORT_MS)
      await rig.comes()
      expect(rig.acted()).toBe(1)
    })

    await it('is none when it opens their menu, which that page does once they can have read it', async () => {
      const rig = await atTheDoor()
      await rig.pass(LONG_MS)
      rig.hearsKeys()
      await rig.holds(ACT, SHORT_MS)
      await rig.comes()
      expect([rig.page(), rig.acted()]).toStrictEqual(['pause', 0])
    })

    await it('is none when it is for a text that is still open', async () => {
      const rig = await atTheDoor()
      rig.says('Mind the step.')
      await rig.holds(ACT, SHORT_MS)
      await rig.comes()
      expect(rig.acted()).toBe(0)
    })

    await it('was none when the button was down since before the door', async () => {
      const rig = await together(1)
      const [guest] = rig.devices
      let acted = 0
      Object.assign(guest.wish, ACT)
      await rig.pass(200)
      await rig.go(SECOND)
      rig.cave().mapEvents.on(EngineEvent.PLAYER_ACTION_PRESSED, () => {
        acted++
      })
      await rig.pass(800)
      expect([guest.sees()[0], acted]).toStrictEqual(['cave', 0])
    })

    await it('is no blow', async () => {
      const rig = await atTheDoor()
      await rig.holds({ attackHeld: true }, SHORT_MS)
      await rig.comes()
      expect(rig.swings.count).toBe(0)
    })
  })
}
