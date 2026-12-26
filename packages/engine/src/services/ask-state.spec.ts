import { describe, expect, it } from '@gjsify/unit'
import { createAdvanceFn } from './font-metrics.ts'
import { FUSION_PIXEL_12_METRICS } from './fusion-pixel-12-metrics.ts'
import { askLayout, hitRow } from './ask-layout.ts'
import { type AskBoxData, type AskData, newAskData, optionsOpen, stepAsk, tapAsk } from './ask-state.ts'
import { overlaps } from './ui-anchor.ts'
import { dialogueGeometry, hasRoomForAnswers, TALK_PLACES } from './dialogue-layout.ts'

const advance = createAdvanceFn(FUSION_PIXEL_12_METRICS)
const idle = { menuY: 0, confirmHeld: false, cancelHeld: false }

function fresh(count = 3, cancel: number | null = null): AskData {
  const d = newAskData(count, cancel)
  stepAsk(d, idle) // the opening press is released
  return d
}

function box(over: Partial<AskBoxData> = {}): AskBoxData {
  return { pages: [['a'], ['b']], page: 1, revealed: 99, confirmWasHeld: false, tapQueued: false, hold: true, ...over }
}

export default async () => {
  await describe('ask state machine', async () => {
    await it('opens its rows only on the last, fully revealed page of a held box', async () => {
      expect(optionsOpen(box())).toBe(true)
      expect(optionsOpen(box({ page: 0 }))).toBe(false)
      expect(optionsOpen(box({ revealed: 0 }))).toBe(false)
      expect(optionsOpen(box({ hold: false }))).toBe(false)
    })

    await it('ignores the press that was still held when the question opened', async () => {
      const d = newAskData(2, null)
      expect(stepAsk(d, { ...idle, confirmHeld: true })).toBe(null)
      stepAsk(d, idle)
      expect(stepAsk(d, { ...idle, confirmHeld: true })).toBe(0)
    })

    await it('moves the highlight once per press and wraps', async () => {
      const d = fresh(3)
      stepAsk(d, { ...idle, menuY: 1 })
      stepAsk(d, { ...idle, menuY: 1 }) // held: no repeat
      expect(d.highlight).toBe(1)
      stepAsk(d, idle)
      stepAsk(d, { ...idle, menuY: -1 })
      stepAsk(d, idle)
      stepAsk(d, { ...idle, menuY: -1 })
      expect(d.highlight).toBe(2)
    })

    await it('picks the highlighted row on confirm, with no timer', async () => {
      const d = fresh(3)
      stepAsk(d, { ...idle, menuY: 1 })
      for (let i = 0; i < 1000; i++) expect(stepAsk(d, { ...idle, menuY: 0 })).toBe(null)
      expect(stepAsk(d, { ...idle, confirmHeld: true })).toBe(1)
    })

    await it('cancels only when a cancel option is set', async () => {
      const without = fresh(3)
      expect(stepAsk(without, { ...idle, cancelHeld: true })).toBe(null)
      const withCancel = fresh(3, 2)
      expect(stepAsk(withCancel, { ...idle, cancelHeld: true })).toBe(2)
    })

    await it('reads a shortened answer on with each press and picks it at its end', async () => {
      const confirm = { ...idle, confirmHeld: true }
      const cut = { next: 40, isLong: true }
      const d = fresh(3)
      expect([stepAsk(d, confirm, cut), d.read]).toStrictEqual([null, 0])
      expect(stepAsk(d, confirm, cut)).toBe(null) // held: no second press
      stepAsk(d, idle, cut)
      // Longer than the whole picture: it goes on where it stopped.
      expect([stepAsk(d, confirm, cut), d.read]).toStrictEqual([null, 40])
      stepAsk(d, idle, cut)
      expect(stepAsk(d, confirm, { next: null, isLong: true })).toBe(0)
      const moved = fresh(3)
      stepAsk(moved, { ...idle, menuY: 1 }, cut)
      expect([moved.highlight, moved.read]).toStrictEqual([1, 0])
    })

    await it('lets a tap choose first where the answers are too long, and take where they are not', async () => {
      expect(tapAsk(fresh(3), 2, { next: null, isLong: false })).toBe(2)
      const d = fresh(3)
      const whole = { next: null, isLong: true }
      expect([tapAsk(d, 2, whole), d.highlight, d.read]).toStrictEqual([null, 2, 0])
      expect(tapAsk(d, 2, whole)).toBe(2)
      expect(tapAsk(fresh(3), 0, whole)).toBe(0)
      expect(tapAsk(fresh(3), 0, { next: 40, isLong: true })).toBe(null)
    })
  })

  await describe('ask layout', async () => {
    const long = 'Ja, ich helfe dir gerne bei der Suche nach dem verlorenen Schlüssel im Wald'
    const labels = [long, long, long, long]

    await it('stacks four long German rows above the box on a 400x880 phone, clear of the inset', async () => {
      const inset = 200
      const g = dialogueGeometry({ width: 400, height: 880 }, { bottom: inset })
      const l = askLayout(g, labels, advance)
      expect(l.fits).toBe(true)
      expect(l.rows.length).toBe(4)
      for (const row of l.rows) {
        expect(row.x >= 0 && row.x + row.width <= 400).toBe(true)
        expect(row.y + row.height <= g.originY).toBe(true)
        expect(row.y + row.height <= 880 - inset).toBe(true)
        expect(row.height >= 44 * g.k).toBe(true)
      }
    })

    const more = `${long} und dann noch einmal zurück bis zur alten Mühle am Fluss, wo der Müller wohnt`
    const lists = [
      [more, more, more, more],
      ['Ja', more, 'Nein', long],
      [long, 'Ja', more],
    ]
    const picture = (width: number, height: number, k = 1) => ({ x: 0, y: 0, width, height, k })
    const surfaces = [picture(240, 160), picture(320, 180, 2), { width: 360, height: 640 }, { width: 640, height: 300 }]
    const everywhere = surfaces
      .flatMap((surface) =>
        [...TALK_PLACES, { ...TALK_PLACES[0], room: 90 }].map((at) => dialogueGeometry(surface, {}, at)),
      )
      .filter(hasRoomForAnswers)

    /** What the lines of a row say, without the mark that more follows. */
    const words = (lines: readonly string[]) => lines.join(' ').replace('…', '')

    await it('opens the chosen answer to its end, over the question where it must', async () => {
      const parts = new Set<number>()
      for (const g of everywhere)
        for (const answers of lists)
          for (const chosen of answers.keys()) {
            const said: string[] = []
            for (let read: number | null = 0; read !== null && said.length < 9; ) {
              const l = askLayout(g, answers, advance, [], chosen, read)
              said.push(words(l.rows[chosen].lines))
              expect(l.y >= g.safeTop && l.y + l.height <= g.safeBottom).toBe(true)
              read = l.next
            }
            expect(said.join(' ')).toBe(answers[chosen])
            parts.add(said.length)
          }
      // In one piece nearly everywhere; the smallest picture turns pages.
      expect(parts.has(1) && parts.size > 1).toBe(true)
    })

    await it('takes with a finger only what was there to read, wherever and however often it taps', async () => {
      for (const g of everywhere)
        for (const answers of lists) {
          const isLong = answers.some((_, i) => askLayout(g, answers, advance, [], i).cut > 0)
          for (let y = g.safeTop; y < g.safeBottom; y += 7) {
            const d = fresh(answers.length)
            const said = answers.map(() => '')
            for (let tap = 0; tap < 20; tap++) {
              const l = askLayout(g, answers, advance, [], d.highlight, d.read)
              const shown = words(l.rows[d.highlight].lines)
              said[d.highlight] = d.read ? `${said[d.highlight]} ${shown}` : shown
              const row = hitRow(l, l.x + 1, y)
              if (row < 0) break
              const picked = tapAsk(d, row, { next: l.next, isLong })
              if (picked === null) continue
              expect([picked, isLong ? said[picked] : words(l.rows[row].lines)]).toStrictEqual([row, answers[picked]])
              break
            }
          }
        }
    })

    await it('keeps rows from overlapping and tall enough to tap', async () => {
      const g = dialogueGeometry({ width: 1920, height: 1200 })
      const l = askLayout(g, ['A', 'B', 'C'], advance)
      for (let i = 1; i < l.rows.length; i++) expect(l.rows[i].y >= l.rows[i - 1].y + l.rows[i - 1].height).toBe(true)
      expect(l.rows[0].height).toBeGreaterThan(27 * g.k)
    })

    await it('stands clear of a toolbar that leaves no width beside it, above the box and below', async () => {
      const surface = { x: 0, y: 0, width: 640, height: 360, k: 2 }
      for (const place of TALK_PLACES.filter(({ answers }) => answers !== 'stack')) {
        const g = dialogueGeometry(surface, {}, { ...place, lines: 1 })
        const toolbar = { x: 0, y: place.edge === 'bottom' ? 0 : 330, width: 640, height: 30 }
        for (const read of [null, 0]) {
          const l = askLayout(g, labels, advance, [toolbar], 1, read)
          expect(l.rows.filter((row) => overlaps(row, toolbar))).toStrictEqual([])
          if (read === 0) expect(l.rows[1].lines.join(' ')).toBe(long)
        }
      }
    })

    await it('hit-tests a tap onto its row and nothing outside', async () => {
      const g = dialogueGeometry({ width: 1920, height: 1200 })
      const l = askLayout(g, ['A', 'B', 'C'], advance)
      for (const row of l.rows) expect(hitRow(l, row.x + row.width / 2, row.y + row.height / 2)).toBe(row.index)
      expect(hitRow(l, l.x - 1, l.y + 1)).toBe(-1)
      expect(hitRow(l, l.x + 1, g.originY + 1)).toBe(-1)
    })
  })
}
