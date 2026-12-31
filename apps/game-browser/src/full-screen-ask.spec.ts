import { describe, expect, it } from '@gjsify/unit'
import { EngineBus, EngineEvent } from '@pixelrpg/engine'
import { screenRig } from './full-screen.fixture.ts'
import { type AskContext, FullScreenAsk, offerFullScreen } from './full-screen-ask.ts'

/** A part of a page without a browser: it keeps what is in it, and says who has the focus. */
class Part extends EventTarget {
  id = ''
  lang = ''
  tabIndex = 0
  textContent = ''
  children: Part[] = []
  constructor(
    readonly tag: string,
    private readonly rig: { focus: Part | null; body: Part | null },
  ) {
    super()
  }
  setAttribute() {}
  append(...parts: Part[]) {
    this.children.push(...parts)
  }
  remove() {
    const { body } = this.rig
    if (body) body.children = body.children.filter((part) => part !== this)
  }
  focus() {
    this.rig.focus = this
  }
  contains(other: Part): boolean {
    return other === this || this.children.some((part) => part.contains(other))
  }
}

const settled = () => new Promise((done) => setTimeout(done, 5))

function asking(options: Parameters<typeof screenRig>[0] = {}, language = 'de', run: Partial<AskContext> = {}) {
  const rig = screenRig(options)
  const parts: { focus: Part | null; body: Part | null } = { focus: null, body: null }
  const game = new Part('canvas', parts)
  parts.focus = game
  parts.body = new Part('body', parts)
  const { body } = parts
  const page = {
    body,
    createElement: (tag: string) => new Part(tag, parts),
    get activeElement() {
      return parts.focus
    },
  }
  let tick: (() => void) | null = null
  const pad = { isDown: false }
  const ask = new FullScreenAsk(rig.screen, {
    page: page as unknown as Document,
    language: () => language,
    isPadDown: () => pad.isDown,
    nextFrame: (next) => (tick = next),
    ...run,
  })
  const all = (part: Part): Part[] => [part, ...part.children.flatMap(all)]
  const card = () => body.children[0] ?? null
  const buttons = () => (card() ? all(card()).filter(({ tag }) => tag === 'button') : [])
  return {
    ...rig,
    ask,
    game,
    pad,
    card,
    buttons,
    focus: () => parts.focus,
    says: () =>
      card() ? all(card()).flatMap(({ tag, textContent }) => (tag === 'style' ? [] : textContent || [])) : [],
    frame: () => tick?.(),
    async press(at: number) {
      buttons()[at].dispatchEvent(new Event('click'))
      await settled()
    },
    /** Answers whether the game behind it hears the key too. */
    key(key: string): boolean {
      let isHeard = true
      const event = Object.assign(new Event('keydown', { cancelable: true }), { key })
      event.stopPropagation = () => {
        isHeard = false
      }
      card().dispatchEvent(event)
      return isHeard
    },
  }
}

export default async () => {
  await describe('the way to the whole screen', async () => {
    await it('is the tap that begins the game, without a question', async () => {
      const rig = asking()
      rig.ask.tapped()
      expect(rig.requests.length).toBe(1)
      await settled()
      expect([rig.screen.isOn, rig.card()]).toStrictEqual([true, null])
      rig.ask.tapped()
      expect(rig.requests.length).toBe(1)
    })

    await it('is a question where nobody has pressed anything, in the language of the game', async () => {
      const rig = asking()
      let isAnswered = false
      void rig.ask.ask().then(() => (isAnswered = true))
      expect(rig.requests).toStrictEqual([])
      expect(rig.says()).toStrictEqual([
        'Soll das Spiel den ganzen Bildschirm füllen?',
        'Du kannst es im Menü jederzeit ändern.',
        'Ja, Vollbild',
        'Ohne Vollbild spielen',
      ])
      expect(rig.focus()).toBe(rig.buttons()[0])
      await settled()
      expect(isAnswered).toBe(false)
      await rig.press(0)
      expect([isAnswered, rig.screen.isOn, rig.card()]).toStrictEqual([true, true, null])
      expect(rig.focus()).toBe(rig.game)
      const french = asking({}, 'fr')
      void french.ask.ask()
      expect(french.says()[0]).toBe('Shall the game fill the whole screen?')
    })

    await it('is a question where the browser refused the tap, and says what it needs', async () => {
      const rig = asking({ refuses: true })
      rig.ask.tapped()
      await settled()
      expect(rig.says()[1]).toBe('Dein Browser braucht dafür einen Fingertipp, einen Klick oder eine Taste.')
      rig.refuse(false)
      await rig.press(0)
      expect([rig.screen.isOn, rig.card()]).toStrictEqual([true, null])
    })

    await it('is not asked twice of a browser that refuses the button as well', async () => {
      const rig = asking({ refuses: true })
      void rig.ask.ask()
      await rig.press(0)
      expect(rig.card()).toBe(null)
      rig.ask.tapped()
      await rig.ask.ask()
      expect([rig.requests.length, rig.card()]).toStrictEqual([1, null])
    })

    await it('is not asked again of whoever said no, by button or by Escape', async () => {
      for (const no of [
        (rig: ReturnType<typeof asking>) => rig.press(1),
        (rig: ReturnType<typeof asking>) => rig.key('Escape'),
      ]) {
        const rig = asking()
        void rig.ask.ask()
        await no(rig)
        expect(rig.card()).toBe(null)
        rig.ask.tapped()
        await rig.ask.ask()
        expect([rig.requests.length, rig.card()]).toStrictEqual([0, null])
      }
    })

    await it('is never asked where the page cannot do it, or fills the screen already', async () => {
      for (const options of [{ isKnown: false }, { isEnabled: false }, { fillsAlready: true }, { isOn: true }]) {
        const rig = asking(options)
        rig.ask.tapped()
        await rig.ask.ask()
        expect([rig.requests.length, rig.card()]).toStrictEqual([0, null])
      }
    })
  })

  await describe('the question of the whole screen', async () => {
    await it('keeps its keys from the game, and the arrows go between the buttons', async () => {
      const rig = asking()
      void rig.ask.ask()
      const [yes, no] = rig.buttons()
      expect([rig.key('Enter'), rig.key('ArrowDown')]).toStrictEqual([false, false])
      expect(rig.focus()).toBe(no)
      rig.key('ArrowUp')
      expect(rig.focus()).toBe(yes)
    })

    await it('takes the focus back when the page behind it gives it to the game', async () => {
      const rig = asking()
      void rig.ask.ask()
      rig.game.focus()
      rig.card().dispatchEvent(Object.assign(new Event('focusout'), { relatedTarget: rig.game }))
      await settled()
      expect(rig.focus()).toBe(rig.buttons()[0])
    })

    await it('is answered with "without" by a gamepad, but not by the press that led there', async () => {
      const rig = asking()
      rig.pad.isDown = true
      void rig.ask.ask()
      rig.frame()
      expect(rig.card()).not.toBe(null)
      rig.pad.isDown = false
      rig.frame()
      rig.pad.isDown = true
      rig.frame()
      expect([rig.card(), rig.screen.isWelcome]).toStrictEqual([null, false])
    })

    await it('lets a run stand still that begins behind it, and go on with the answer', async () => {
      const said: string[] = []
      let hasRun = false
      const rig = asking({ refuses: true }, 'en', {
        hold: () => hasRun && said.push('held') > 0,
        letGo: () => said.push('let go'),
      })
      rig.ask.tapped()
      await settled()
      rig.frame()
      expect(said).toStrictEqual([])
      hasRun = true
      rig.frame()
      rig.frame()
      expect(said).toStrictEqual(['held'])
      await rig.press(1)
      expect(said).toStrictEqual(['held', 'let go'])
    })

    await it('goes away with the game, and nobody has said no', async () => {
      const rig = asking()
      const asked = rig.ask.ask()
      rig.ask.close()
      await asked
      expect([rig.card(), rig.screen.isWelcome]).toStrictEqual([null, true])
    })
  })

  await describe('the row for the whole screen', async () => {
    const offered = (options: Parameters<typeof screenRig>[0] = {}) => {
      const rig = asking(options)
      const told: (boolean | undefined)[] = []
      const events = new EngineBus()
      offerFullScreen({ events, setFullScreen: (isOn) => void told.push(isOn) }, rig.ask)
      return { ...rig, told, pick: (on: boolean) => events.emit(EngineEvent.FULL_SCREEN_REQUESTED, { on }) }
    }

    await it('is there only where it can do something, and says what is so', async () => {
      expect(offered({ isKnown: false }).told).toStrictEqual([undefined])
      const rig = offered()
      rig.pick(true)
      await settled()
      rig.left()
      expect(rig.told).toStrictEqual([false, true, false])
    })

    await it('leads back whoever left or said no, and that counts from then on', async () => {
      const rig = offered()
      rig.screen.sayNo()
      rig.pick(true)
      await settled()
      expect(rig.screen.isOn).toBe(true)
      rig.pick(false)
      await settled()
      expect([rig.screen.isOn, rig.screen.isWelcome]).toStrictEqual([false, false])
    })

    await it('asks for a hand where a gamepad picked it', async () => {
      const rig = offered({ refuses: true })
      rig.pick(true)
      await settled()
      expect(rig.buttons().length).toBe(2)
    })
  })
}
