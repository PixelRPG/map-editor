/** Which message gives way to which, and when. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { afterEach, describe, expect, it } from '@gjsify/unit'
import { Matter } from '../services/matters.ts'
import type { ToastHost, ToastWindow } from './window-toasts.ts'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate it. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('what the window says in passing', async () => {
    const display = isGjs ? await import('./display.probe.ts') : null
    if (!display?.hasDisplay()) {
      await it.skip('needs GJS + a display: which message gives way to which')
      return
    }
    const { WindowToasts } = await import('./window-toasts.ts')
    Adw.init()

    const isOpen = new Set<Set<Adw.Toast>>()
    // One that is still open when its overlay is thrown away calls back while the memory is swept.
    afterEach(() => {
      for (const live of isOpen) for (const toast of [...live]) toast.dismiss()
      isOpen.clear()
    })

    const setUp = (
      host: Partial<ToastHost> = {},
      dialog: { place: Adw.ToastOverlay | null; width?: number } | null = null,
    ) => {
      const inFront = { dialog }
      const overlays = { toast: new Adw.ToastOverlay(), kept: new Adw.ToastOverlay(), top: new Adw.ToastOverlay() }
      // They are on no screen, and a message waits for a place with a width.
      for (const overlay of Object.values(overlays)) overlay.get_width = () => 1200
      const copied: string[] = []
      const window = {
        get_width: () => 1200,
        get_visible_dialog: () =>
          inFront.dialog && {
            get_child: () => inFront.dialog?.place,
            get_content_width: () => inFront.dialog?.width ?? 420,
          },
        get_clipboard: () => ({ set: (words: string) => copied.push(words) }),
      } as unknown as ToastWindow
      const toasts = new WindowToasts(window, {
        overlays: () => overlays,
        map: { isOnMap: () => false, canvas: () => null, mapId: () => null, sheet: () => 'peek' },
        page: () => 'world',
        thing: () => 'world',
        barsBelow: () => ({ tabs: false, mapBar: false, pageEndsThere: false, chosenBar: false }),
        isTextBoxOpen: () => false,
        peerName: () => 'Mia',
        thingsCalled: () => 0,
        ...host,
      })
      const live = (toasts as unknown as { _liveToasts: Set<Adw.Toast> })._liveToasts
      isOpen.add(live)
      const said = () =>
        [...live].map((toast) => (toast.get_custom_title() as { label?: string } | null)?.label ?? toast.get_title())
      const present = (next: typeof dialog) => {
        inFront.dialog = next
        toasts.dialogChanged()
      }
      return { toasts, overlays, said, live, copied, present }
    }

    await it('lifts what is said over a delete that stays, until that is gone', async () => {
      const { toasts, overlays, live } = setUp()
      const isLifted = () => overlays.toast.has_css_class('above-kept')
      toasts.showDeleted('Deleted “Key”', { undo: () => {}, left: () => null })
      expect([isLifted(), overlays.kept.has_css_class('above-kept')]).toStrictEqual([true, false])
      // The card of a tile makes room for it.
      expect(overlays.kept.has_css_class('keeps-one')).toBe(true)
      for (const toast of [...live]) toast.dismiss()
      expect([isLifted(), overlays.kept.has_css_class('keeps-one')]).toStrictEqual([false, false])
    })

    await it('keeps both places above the bars of a phone', async () => {
      const bars = { tabs: true, mapBar: false, pageEndsThere: false, chosenBar: false }
      const { toasts, overlays } = setUp({ barsBelow: () => bars })
      const classes = () => [overlays.toast, overlays.kept].map((one) => one.has_css_class('above-tabs'))
      toasts.liftToasts()
      expect(classes()).toStrictEqual([true, true])
      bars.tabs = false
      bars.chosenBar = true
      toasts.liftToasts()
      expect(classes()).toStrictEqual([false, false])
      expect(overlays.kept.has_css_class('above-chosen')).toBe(true)
    })

    await it('goes off the tabs of a sheet that opens, and out of the way of the tap it asks for', async () => {
      let sheet: 'peek' | 'half' | 'full' = 'peek'
      const map = { isOnMap: () => true, canvas: () => null, mapId: () => 'village', sheet: () => sheet }
      const { toasts, overlays, present } = setUp({ map })
      const placed: string[] = []
      for (const [name, overlay] of Object.entries(overlays)) {
        const add = overlay.add_toast.bind(overlay)
        overlay.add_toast = (toast: Adw.Toast) => {
          placed.push(`${toast.get_title() || (toast.get_custom_title() as Gtk.Label | null)?.label}: ${name}`)
          add(toast)
        }
      }
      toasts.showToast('Water')
      sheet = 'half'
      toasts.sheetMoved()
      sheet = 'full'
      toasts.sheetMoved()
      expect(placed.splice(0)).toStrictEqual(['Water: toast', 'Water: top', 'Water: toast'])
      sheet = 'peek'
      // Said while the dialog that made the thing is still closing.
      present({ place: null })
      toasts.askForMap(() => toasts.showNotice('Tap'))
      present(null)
      toasts.showToast('Saved')
      expect(placed).toStrictEqual(['Tap: top', 'Saved: toast'])
    })

    await it('offers the Undo of the newest stroke, and after it that of the one before', async () => {
      const { toasts, said, live } = setUp()
      const gone = new Set<string>()
      const undone: string[] = []
      const stroke = (words: string) =>
        toasts.showStroke(words, {
          left: () => !gone.has(words) && !undone.includes(words),
          undo: () => undone.push(words),
        })
      const press = () => [...live][0].emit('button-clicked')
      for (const words of ['one', 'two', 'three', 'four']) stroke(words)
      expect(said()).toStrictEqual(['four'])
      expect([...live][0].get_timeout()).toBe(0)
      press()
      expect(said()).toStrictEqual(['three'])
      // Another change took that one's place: there is nothing to take back in it.
      gone.add('two')
      press()
      expect(said()).toStrictEqual(['one'])
      press()
      expect([said(), undone]).toStrictEqual([[], ['four', 'three', 'one']])
    })

    await it('does not go on in another thing after an Undo', async () => {
      const { toasts, said, live } = setUp()
      const offer = { left: () => true, undo: () => {} }
      toasts.showStroke('of Mia', offer, 'mia')
      toasts.showStroke('of Anna', offer, 'anna')
      expect(said()).toStrictEqual(['of Anna'])
      ;[...live][0].emit('button-clicked')
      expect(said()).toStrictEqual([])
    })

    await it('waits on the page of its thing while another one is open, and something is removed there too', async () => {
      let thing = 'mia'
      const { toasts, said, live } = setUp({ thing: () => thing })
      const undone: string[] = []
      const remove = (words: string) =>
        toasts.showStroke(words, { left: () => !undone.includes(words), undo: () => undone.push(words) }, thing)
      const look = (at: string) => {
        thing = at
        toasts.pageMoved()
      }
      const press = (words: string) => [...live].find((toast) => toast.get_title() === words)?.emit('button-clicked')
      for (const words of ['Hi', 'Bye']) remove(words)
      look('anna')
      remove('Moo')
      expect(said()).toStrictEqual(['Moo'])
      look('mia')
      expect(said()).toContain('Bye')
      press('Bye')
      press('Hi')
      look('anna')
      press('Moo')
      expect(undone).toStrictEqual(['Bye', 'Hi', 'Moo'])
      expect(said()).toStrictEqual([])
    })

    await it('takes the Undo of a stroke along when its dialog closes, to where those of the window are', async () => {
      const place = new Adw.ToastOverlay()
      place.get_width = () => 400
      const { toasts, overlays, said, live, present } = setUp({}, { place })
      const places: string[] = []
      place.add_toast = () => void places.push('dialog')
      overlays.kept.add_toast = () => void places.push('window')
      const undone: string[] = []
      const offer = { left: () => undone.length === 0, undo: () => undone.push('Hi') }
      toasts.showStroke('Removed “Hi”', offer, 'mia')
      present(null)
      expect(places).toStrictEqual(['dialog', 'window'])
      expect(said()).toStrictEqual(['Removed “Hi”'])
      expect(overlays.toast.has_css_class('above-kept')).toBe(true)
      ;[...live][0].emit('button-clicked')
      expect(undone).toStrictEqual(['Hi'])
    })

    await it('forgets the strokes with the project', async () => {
      const { toasts, said } = setUp()
      const offer = { left: () => true, undo: () => {} }
      toasts.showStroke('old', offer)
      toasts.clearUndo()
      expect(said()).toStrictEqual([])
      toasts.showStroke('new', offer)
      expect(said()).toStrictEqual(['new'])
    })

    await it('says one lost thing once, with all the words', async () => {
      const { toasts, said, live, copied } = setUp()
      toasts.sayGone('Anna', 'Hello', true)
      toasts.sayGone('Anna', 'Good night', true)
      expect(said()).toStrictEqual(['Mia removed “Anna”.'])
      const [toast] = live
      // Until it is answered: these words are nowhere else.
      expect(toast.get_timeout()).toBe(0)
      toast.emit('button-clicked')
      expect(copied).toStrictEqual(['Hello\nGood night'])
      toasts.sayGone('Anna', '', true)
      toasts.sayGone('Bert', '', true)
      expect(said()).toStrictEqual(['Mia removed “Anna”.', 'Mia removed “Bert”.'])
    })

    await it('says only the newest of a session', async () => {
      const { toasts, said } = setUp()
      toasts.showSessionNotice('The connection broke')
      toasts.showSessionNotice('Mia is back')
      expect(said()).toStrictEqual(['Mia is back'])
      toasts.dismissSessionNotice()
      expect(said()).toStrictEqual([])
    })

    await it('says who waits for the next run as long as somebody does, and never in another game', async () => {
      const { toasts, said } = setUp()
      toasts.sayWhoWaits('Ben is waiting')
      expect(said()).toStrictEqual(['Ben is waiting'])
      toasts.sayWhoWaits(null)
      expect(said()).toStrictEqual([])
      toasts.sayWhoWaits('Ben is waiting')
      toasts.gameChanged()
      expect(said()).toStrictEqual([])
    })

    await it('takes away what is about a game when another one opens, and only that', async () => {
      const { toasts, said } = setUp()
      const undo = { left: () => true, undo: () => {} }
      toasts.showSessionNotice('The connection broke', { label: 'Join again', press: () => {} })
      toasts.offer('There is a room', 'Open the room', () => {})
      toasts.showNotice('Mia changed it too', { label: 'Take mine', press: () => {} })
      toasts.about(Matter.NotOpened, () => toasts.showNotice('Something did not open'))
      toasts.showLostWords('“Anna” is gone', 'Hello')
      toasts.showUndoToast('Now it is off', undo)
      toasts.showToast('Saved')
      toasts.gameChanged()
      expect(said()).toStrictEqual(['The connection broke', '“Anna” is gone', 'Saved'])
    })

    await it('takes away what a friend did in the game with that game', async () => {
      const { toasts, said } = setUp()
      toasts.showSessionNotice('Mia is back')
      toasts.showFriendsDeed('Mia deleted the map “Cave”')
      expect(said()).toStrictEqual(['Mia deleted the map “Cave”'])
      toasts.gameChanged()
      expect(said()).toStrictEqual([])
    })

    await it('takes away what a change settled', async () => {
      const { toasts, said } = setUp()
      let isThere = true
      const show = () => toasts.offer('The eraser leaves “Tree” there', 'Delete', () => {})
      toasts.about(Matter.NotErased, show, { isOver: () => !isThere })
      toasts.somethingChanged()
      expect(said().length).toBe(1)
      isThere = false
      toasts.somethingChanged()
      expect(said()).toStrictEqual([])
    })

    await it('holds a message of the run while the text box is open', async () => {
      const box = { isOpen: true }
      const { toasts, said } = setUp({ isTextBoxOpen: () => box.isOpen })
      toasts.showRunToast('Locked')
      expect(said()).toStrictEqual([])
      toasts.textBoxClosed()
      expect(said()).toStrictEqual(['Locked'])
      box.isOpen = false
      toasts.showAfterTextBox('Well read')
      expect(said()).toStrictEqual(['Locked'])
      toasts.runEnded()
      toasts.textBoxClosed()
      expect(said()).toStrictEqual([])
    })

    await it('knows how long it stays before it is on screen: later is too late', async () => {
      const { toasts, overlays } = setUp()
      const times: number[] = []
      overlays.toast.add_toast = (toast) => void times.push(toast.get_timeout())
      toasts.offer('Where does this door lead?', 'Choose…', () => {}, 0)
      toasts.sayGone('Anna', 'Hello', true)
      toasts.showWrappingUndoToast('Now it happens in the game.', { undo: () => {}, left: () => null })
      expect(times).toStrictEqual([0, 0, 10])
    })

    await it('takes a question to the top once somebody paints at the bottom', async () => {
      const { toasts, overlays, said } = setUp()
      const shown: string[] = []
      for (const place of ['toast', 'top'] as const) {
        const add = overlays[place].add_toast.bind(overlays[place])
        overlays[place].add_toast = (toast) => {
          shown.push(`${place}: ${toast.get_title()}`)
          add(toast)
        }
      }
      let answers = 0
      const question = toasts.offer('You were on “Village”.', 'Back', () => answers++, 0)
      toasts.offer('It has a room now', 'Open', () => {}, 5)
      const paintedLow = () => (toasts as unknown as { _raiseQuestions(): void })._raiseQuestions()
      paintedLow()
      paintedLow()
      expect(shown).toStrictEqual([
        'toast: You were on “Village”.',
        'toast: It has a room now',
        'top: You were on “Village”.',
      ])
      expect(said()).toStrictEqual(['You were on “Village”.', 'It has a room now'])
      question.emit('button-clicked')
      expect([answers, said()]).toStrictEqual([1, ['It has a room now']])
    })

    await it('never shows what was over before the window had a size', async () => {
      const { toasts, overlays, said } = setUp()
      const shown: string[] = []
      const frames: (() => boolean)[] = []
      let width = 0
      overlays.toast.get_width = () => width
      overlays.toast.add_tick_callback = (frame) => frames.push(() => frame(overlays.toast, null as never))
      overlays.toast.add_toast = (toast) => void shown.push(toast.get_title())
      const loading = toasts.showToast('Loading project…')
      toasts.showToast('Saved')
      toasts.takeAway(loading)
      expect(said()).toStrictEqual(['Saved'])
      width = 1200
      expect(frames.map((frame) => frame())).toStrictEqual([false, false])
      expect(shown).toStrictEqual(['Saved'])
    })

    await it('answers a tap at once, whatever is being said', async () => {
      const { toasts } = setUp()
      toasts.showToast('Your friends play on.')
      const answer = toasts.answer('That is Mia.', 'Follow', () => {})
      expect([answer.get_priority(), answer.get_timeout()]).toStrictEqual([Adw.ToastPriority.HIGH, 5])
    })

    await it('says what is new before a question that stays', async () => {
      const { toasts } = setUp()
      expect(toasts.showToast('Saved').get_priority()).toBe(Adw.ToastPriority.NORMAL)
      const question = toasts.offer('Where does this door lead?', 'Choose…', () => {}, 0)
      expect(question.get_priority()).toBe(Adw.ToastPriority.NORMAL)
      expect(toasts.showToast('Saved').get_priority()).toBe(Adw.ToastPriority.HIGH)
      question.dismiss()
      expect(toasts.showToast('Saved').get_priority()).toBe(Adw.ToastPriority.NORMAL)
    })

    await it('says that something is back, and keeps the words that were typed into it', async () => {
      for (const words of ['', 'Once upon a time']) {
        // The page says it before the thing has left the game, where another one has the same name.
        let count = 2
        const { toasts, said, live, copied } = setUp({ thingsCalled: () => count })
        toasts.sayGone('Ida', words, true)
        const step = (now: number) => {
          count = now
          toasts.somethingChanged()
          return said()
        }
        expect(step(1)).toStrictEqual(['Mia removed “Ida”.'])
        expect(step(2)).toStrictEqual(['“Ida” is back'])
        const [toast] = [...live]
        expect(toast.get_button_label()).toBe(words ? 'Copy my words' : null)
        if (words) toast.emit('button-clicked')
        expect(copied).toStrictEqual(words ? [words] : [])
      }
    })

    await it('waits for a place with a width', async () => {
      const { toasts, overlays } = setUp()
      const added: string[] = []
      overlays.toast.add_toast = (toast) => void added.push(toast.get_title() ?? '')
      overlays.toast.get_width = () => 0
      toasts.showToast('Too early')
      expect(added).toStrictEqual([])
      overlays.toast.get_width = () => 1200
      toasts.showToast('Saved')
      expect(added).toStrictEqual(['Saved'])
    })

    /** A place on no screen that tells what was put there. */
    const listening = (overlay = new Adw.ToastOverlay()) => {
      const added: Adw.Toast[] = []
      const add = overlay.add_toast.bind(overlay)
      overlay.get_width = () => 400
      overlay.add_toast = (toast) => {
        added.push(toast)
        add(toast)
      }
      return { overlay, added }
    }

    await it('answers in the open dialog, and goes on in the window when that closes', async () => {
      const [inDialog, other] = [listening(), listening()]
      const { toasts, overlays, live, present } = setUp({}, { place: inDialog.overlay })
      const behind = listening(overlays.toast)
      const answer = toasts.showNotice('Mia is not sharing this game right now. Are you in the same Wi-Fi?')
      const title = answer.get_custom_title() as Gtk.Label
      expect([inDialog.added, behind.added]).toStrictEqual([[answer], []])
      expect(title.get_max_width_chars()).toBe(24)
      // One more dialog over it.
      present({ place: other.overlay })
      expect(other.added).toStrictEqual([answer])
      present(null)
      expect(behind.added).toStrictEqual([answer])
      expect([live.has(answer), answer.get_custom_title() === title, title.get_max_width_chars()]).toStrictEqual([
        ...[true, true, 48],
      ])
      answer.dismiss()
      expect(live.size).toBe(0)
      // What is over stays over.
      present({ place: other.overlay })
      expect(other.added.length).toBe(1)
    })

    await it('waits for the answer to a question, which has no place for more', async () => {
      const { toasts, overlays, live, present } = setUp({}, { place: null })
      const { added } = listening(overlays.toast)
      const [kept, gone] = [toasts.showToast('Saved'), toasts.showToast('Copied')]
      toasts.takeAway(gone)
      expect([added, [...live]]).toStrictEqual([[], [kept]])
      present(null)
      expect(added).toStrictEqual([kept])
    })

    await it('brings nothing up from behind while a newer message takes the place of an older', async () => {
      const offer = { undo: () => {}, left: () => 'still there' }
      type Say = (toasts: ReturnType<typeof setUp>['toasts'], words: string) => void
      const again: readonly Say[] = [
        (toasts, words) => toasts.about(Matter.StopFirst, () => toasts.answer(words, 'To the map', () => {})),
        (toasts, words) => toasts.showStroke(words, offer),
        (toasts, words) => toasts.sayGone('Bob', words, true),
      ]
      const cameUp = again.map((say) => {
        const { toasts } = setUp()
        let times = 0
        const waits = (toast: Adw.Toast) => {
          toast.set_custom_title(new Gtk.Label({ label: 'waits' }))
          toast.get_custom_title()?.connect('notify::parent', () => times++)
        }
        waits(toasts.showToast('Mia plays on'))
        toasts.showDeleted('Deleted “Key”', offer, waits)
        say(toasts, 'one')
        times = 0
        say(toasts, 'two')
        return times
      })
      expect(cameUp).toStrictEqual([0, 0, 0])
    })
  })
}
