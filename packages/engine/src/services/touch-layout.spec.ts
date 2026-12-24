/** The on-screen controls keep apart from each other and from everything else on screen. */
import { describe, expect, it } from '@gjsify/unit'

import { askLayout } from './ask-layout.ts'
import { dialogueGeometry } from './dialogue-layout.ts'
import { pixelAdvance } from './pixel-font.ts'
import { SKIP_LABEL, skipLayout } from './skip-layout.ts'
import { SKIN_ICON_SIZE } from './skin-sheet.ts'
import {
  TOUCH_BOTTOM_MARGIN,
  TOUCH_BUTTON_GAP,
  TOUCH_MIN_TARGET,
  TOUCH_SIDE_MARGIN,
  type TouchHand,
  type TouchLayout,
  type TouchVerb,
  touchControlAt,
  touchLayout,
} from './touch-layout.ts'
import type { UiRect } from './ui-anchor.ts'
import type { UiInset } from './ui-inset.ts'

const SIZES = [
  { width: 360, height: 640 },
  { width: 640, height: 360 },
  { width: 1280, height: 720 },
]
const HANDS: TouchHand[] = ['right', 'left']
const VERBS: Record<string, TouchVerb[]> = { 'combat on': ['attack', 'action'], 'combat off': ['action'] }
const NOTCH: UiInset = { top: 24, right: 30, bottom: 20, left: 30 }

const overlaps = (a: UiRect, b: UiRect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const inside = (a: UiRect, b: UiRect) =>
  a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height

interface Case {
  readonly size: { width: number; height: number }
  readonly ratio: number
  readonly inset: UiInset
  readonly layout: (locked?: boolean, covered?: readonly UiRect[]) => TouchLayout
  readonly handed: TouchHand
}

/** Every size, density, hand and set of verbs. */
async function everywhere(title: string, check: (at: Case) => void): Promise<void> {
  for (const size of SIZES) {
    await it(`${title} at ${size.width}×${size.height}`, async () => {
      for (const ratio of [1, 1.5, 2, 3])
        for (const inset of [{ top: 0, right: 0, bottom: 0, left: 0 }, NOTCH])
          for (const handed of HANDS)
            for (const verbs of Object.values(VERBS)) {
              const viewport = { width: size.width * ratio, height: size.height * ratio }
              const scaled = Object.fromEntries(Object.entries(inset).map(([edge, css]) => [edge, css * ratio]))
              const layout = (locked = false, covered?: readonly UiRect[]) =>
                touchLayout({ viewport, inset: scaled, ratio, verbs, handed, locked, covered })
              check({ size, ratio, inset, layout, handed })
            }
    })
  }
}

export default async () => {
  await describe('touch layout beside what the host covers', async () => {
    const phone = { viewport: { width: 360, height: 640 }, ratio: 1, verbs: ['attack', 'action'] as TouchVerb[] }
    const plain = touchLayout(phone)

    await it('lifts both buttons over a host button in their corner, and leaves the stick', async () => {
      const stop = { x: 250, y: 584, width: 98, height: 44 }
      const lifted = touchLayout({ ...phone, covered: [stop] })
      expect(lifted.buttons.map(({ x }) => x)).toStrictEqual(plain.buttons.map(({ x }) => x))
      expect(lifted.buttons.map(({ y }) => y)).toStrictEqual(plain.buttons.map(({ y }) => y - 56))
      expect(lifted.stick).toStrictEqual(plain.stick)
    })

    await it('keeps the thumb buttons where they are for a toolbar at the top or something in the other corner', async () => {
      const elsewhere = [
        { x: 164, y: 12, width: 184, height: 58 },
        { x: 0, y: 600, width: 60, height: 40 },
      ]
      const { pause, ...thumbs } = touchLayout({ ...phone, covered: elsewhere })
      expect({ ...thumbs, pause: plain.pause }).toStrictEqual(plain)
      // The toolbar is in the corner of the pause button alone.
      expect(pause).toStrictEqual({ ...plain.pause, y: 12 + 58 + 8 })
    })

    await it('minds the corner of the hand that is on the buttons', async () => {
      const left = touchLayout({ ...phone, handed: 'left' })
      const inTheRight = [{ x: 250, y: 584, width: 98, height: 44 }]
      expect(touchLayout({ ...phone, handed: 'left', covered: inTheRight })).toStrictEqual(left)
      const inTheLeft = [{ x: 12, y: 584, width: 98, height: 44 }]
      const lifted = touchLayout({ ...phone, handed: 'left', covered: inTheLeft })
      expect(left.buttons[0].y - lifted.buttons[0].y).toBe(56)
    })
  })

  await describe('the pause button of a mouse', async () => {
    await it('is alone, smaller than for a thumb, and has room for its icon on every screen', async () => {
      for (const [width, height] of [
        [360, 640],
        [1280, 720],
        [1920, 1200],
      ])
        for (const ratio of [1, 2]) {
          const at = {
            viewport: { width: width * ratio, height: height * ratio },
            ratio,
            verbs: ['action'] as TouchVerb[],
          }
          const [thumb, mouse] = [touchLayout(at), touchLayout({ ...at, mouse: true })]
          expect([mouse.buttons, mouse.stick]).toStrictEqual([[], null])
          expect(mouse.pause.width <= thumb.pause.width && mouse.pause.width >= 24).toBe(true)
          for (const { scale, pause } of [thumb, mouse])
            expect((pause.width * ratio) / scale >= SKIN_ICON_SIZE + 4).toBe(true)
          expect(width - mouse.pause.x - mouse.pause.width).toBe(width - thumb.pause.x - thumb.pause.width)
        }
      const phone = { viewport: { width: 360, height: 640 }, ratio: 1, verbs: ['action'] as TouchVerb[] }
      expect(touchLayout({ ...phone, mouse: true }).pause.width < touchLayout(phone).pause.width).toBe(true)
    })
  })

  await describe('touch layout', async () => {
    await everywhere('keeps the controls apart, off the hearts and in the safe area', ({ size, inset, layout }) => {
      const { buttons, stick } = layout()
      const safe = {
        x: inset.left,
        y: inset.top,
        width: size.width - inset.left - inset.right,
        height: size.height - inset.top - inset.bottom,
      }
      // Room for two rows of hearts.
      const hearts = { x: inset.left, y: inset.top, width: size.width / 2, height: 110 }
      const all = [...buttons, ...(stick ? [stick] : [])]
      expect(all.length).toBe(buttons.length + 1)
      for (const [i, rect] of all.entries()) {
        expect(inside(rect, safe)).toBe(true)
        expect(overlaps(rect, hearts)).toBe(false)
        for (const other of all.slice(i + 1)) expect(overlaps(rect, other)).toBe(false)
      }
    })

    await everywhere('gives a thumb room, on whole device pixels', ({ ratio, layout }) => {
      const { buttons, stick } = layout()
      for (const { width, height, x, y } of [...buttons, ...(stick ? [stick] : [])]) {
        expect(width >= TOUCH_MIN_TARGET && height >= TOUCH_MIN_TARGET).toBe(true)
        for (const css of [x, y, width, height])
          expect(Math.abs(css * ratio - Math.round(css * ratio)) < 1e-6).toBe(true)
      }
    })

    await everywhere('has nothing on screen while a text box is open', ({ size, ratio, inset, layout }) => {
      const { buttons, stick } = layout(true)
      expect([buttons.length, stick]).toStrictEqual([0, null])
      // And the box goes down to the edge: the controls are no inset.
      const viewport = { width: size.width * ratio, height: size.height * ratio }
      const box = dialogueGeometry(viewport, { bottom: inset.bottom * ratio })
      const { stick: free, buttons: shown } = layout()
      const top = box.originY / ratio
      expect(shown.some((button) => button.y + button.height > top)).toBe(true)
      expect(free !== null && free.y + free.height > top).toBe(true)
    })

    // The maker's toolbar and Stop button, at their widest.
    const chromeOf = ({ width, height }: { width: number; height: number }): UiRect[] => [
      { x: width - 200, y: 12, width: 188, height: 58 },
      { x: width - 100, y: height - 50, width: 88, height: 38 },
    ]

    await everywhere('has room for the pause button, a text or not', ({ size, ratio, inset, layout }) => {
      const safe = {
        x: inset.left,
        y: inset.top,
        width: size.width - inset.left - inset.right,
        height: size.height - inset.top - inset.bottom,
      }
      const viewport = { width: size.width * ratio, height: size.height * ratio }
      const box = dialogueGeometry(viewport, {
        top: inset.top * ratio,
        right: inset.right * ratio,
        bottom: inset.bottom * ratio,
        left: inset.left * ratio,
      })
      const css = ({ x, y, width, height }: UiRect) => ({
        x: x / ratio,
        y: y / ratio,
        width: width / ratio,
        height: height / ratio,
      })
      const text = css({ x: box.originX, y: box.originY, width: box.boxWidth * box.k, height: viewport.height })
      const hearts = { x: inset.left, y: inset.top, width: size.width / 2 - 8, height: 110 }
      const skips = Object.values(SKIP_LABEL).map((label) => css(skipLayout(box, label, ratio, pixelAdvance)))
      const rows = css(askLayout(box, ['Yes', 'No', 'Maybe', 'Later'], pixelAdvance))
      for (const covered of [undefined, chromeOf(size)]) {
        const { pause, buttons, stick } = layout(false, covered)
        expect(inside(pause, safe)).toBe(true)
        expect(pause.width >= TOUCH_MIN_TARGET && pause.height >= TOUCH_MIN_TARGET).toBe(true)
        for (const value of Object.values(pause))
          expect(Math.abs(value * ratio - Math.round(value * ratio)) < 1e-6).toBe(true)
        const others = [text, hearts, rows, ...skips, ...buttons, ...(stick ? [stick] : [])]
        expect(others.filter((other) => overlaps(pause, other))).toStrictEqual([])
        if (covered) expect(overlaps(pause, { x: size.width - 200, y: 0, width: 200, height: 70 })).toBe(false)
        // It is where it was, a text on screen or not, whichever hand steers.
        expect(layout(true, covered).pause).toStrictEqual(pause)
        expect(pause.x > size.width / 2).toBe(true)
      }
    })

    await it('puts the pause button below a low picture when the toolbar pushes it onto the text', async () => {
      for (const ratio of [1, 2, 3]) {
        const viewport = { width: 360 * ratio, height: 640 * ratio }
        const picture = { x: 20 * ratio, y: 0, width: 320 * ratio, height: 180 * ratio }
        const at = { viewport, ratio, picture, verbs: ['attack', 'action'] as TouchVerb[] }
        const { pause, buttons } = touchLayout({ ...at, covered: chromeOf({ width: 360, height: 640 }) })
        expect(pause.y >= 180).toBe(true)
        expect(buttons.some((button) => overlaps(button, pause))).toBe(false)
        // Nothing in the corner, nothing to give way to.
        expect(touchLayout(at).pause.y < 40).toBe(true)
      }
    })

    await it('rests the most used verb in the corner, the other up and inwards', async () => {
      const at = (handed: TouchHand) =>
        touchLayout({ viewport: SIZES[0], ratio: 1, verbs: ['attack', 'action'], handed }).buttons
      const [attack, action] = at('right')
      expect([attack.verb, action.verb]).toStrictEqual(['attack', 'action'])
      expect([attack.width, action.width]).toStrictEqual([64, 56])
      expect(360 - attack.x - attack.width).toBe(TOUCH_SIDE_MARGIN)
      expect(640 - attack.y - attack.height).toBe(TOUCH_BOTTOM_MARGIN)
      const gap = Math.hypot(attack.x - action.x - action.width, attack.y - action.y - action.height)
      expect(Math.abs(gap - TOUCH_BUTTON_GAP) <= 2).toBe(true)

      const [left] = at('left')
      expect(left.x).toBe(TOUCH_SIDE_MARGIN)
      expect(left.y).toBe(attack.y)
    })

    await it('gives a lone verb the corner', async () => {
      const both = touchLayout({ viewport: SIZES[1], ratio: 1, verbs: ['attack', 'action'] })
      const one = touchLayout({ viewport: SIZES[1], ratio: 1, verbs: ['action'] })
      expect(one.buttons).toStrictEqual([{ ...both.buttons[0], verb: 'action' }])
    })

    await it('tells what is under a point', async () => {
      const layout = touchLayout({ viewport: SIZES[0], ratio: 1, verbs: ['action'] })
      const [{ x, y, width, height }] = layout.buttons
      expect(touchControlAt(layout, x, y)).toBe('action')
      expect(touchControlAt(layout, x + width, y + height)).toBe(null)
      expect(touchControlAt(layout, 40, 600)).toBe('stick')
      expect(touchControlAt(layout, 180, 100)).toBe(null)
      expect(touchControlAt(layout, 360 - 8 - 1, 8)).toBe('pause')
    })
  })
}
