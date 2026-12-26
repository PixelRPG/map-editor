/**
 * The scene editor's chrome, measured by GTK instead of by eye.
 *
 * Phone: the docked bar and the Brush sheet must fit the ladder's floor
 * width, because `Adw.BreakpointBin` ignores its child's minimum — a
 * child that wants more is allocated past the window's edge with a
 * warning nobody reads, not refused. The wide layout's pill table is
 * checked against the real widget for the same reason. Needs GTK and a
 * display, so it runs on a workstation and skips (counted as ignored,
 * never as passed) under the node target and on a headless runner —
 * see `pixel-probe.ts` for why the display question is asked once.
 */

import { describe, expect, it } from '@gjsify/unit'

import { CHROME_STAGES, CONTEXT_PILL_PX, STAGE_EDITING_PILL_PX } from './chrome-stages.ts'
import type { PhoneChromeReport } from './phone-chrome.probe.ts'
import { RECENT_BUTTON_PX, RECENT_PITCH_PX, RECENT_TILES_MAX, wholeCount } from './recent-tiles.geometry.ts'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

/**
 * The probe pins the UI font, so every rung — the icon-only ones and the
 * ones with "World", the brush sentence and the six verbs — reads the
 * same on a workstation and in CI; a rounding pixel or
 * two is all that is allowed. A table LOWER than the widget is the
 * dangerous direction (it lets a rung in whose pills then overlap), but
 * with a pinned font there is no reason to allow slack in the other one.
 */
const EXACT_PX = 2

/** What TERRAIN.md § 10.6 budgeted for the Ground row: a 56 px chip, its name, and theme padding. */
const TERRAIN_ROW_BUDGET_PX = 76

export default async () => {
  await describe('scene editor chrome — measured by GTK', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./phone-chrome.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the phone bar and sheet fit the floor, the pill table matches the widget')
      return
    }

    // Built inside an `it`, so a throw fails one test instead of aborting
    // the run; the assertions below read the same report.
    let phone: PhoneChromeReport | null = null
    await it('builds the phone chrome at the ladder floor and logs what GTK measured', async () => {
      phone = probe.probePhoneChrome()
      const table = phone.parts.map((p) => `${p.name.padEnd(18)} min ${p.min}  nat ${p.nat}  alloc ${p.alloc}`)
      console.log(
        `[phone-chrome] floor ${phone.floorPx} px · sheet min ${phone.sheetMinPx} · sheet alloc ${phone.sheetAllocPx}` +
          ` · ground row ${phone.terrainRowHeightPx} px tall\n  ${table.join('\n  ')}`,
      )
      expect(phone.parts.length).toBeGreaterThan(5)
    })
    if (!phone) return
    const report: PhoneChromeReport = phone

    await it('fits the three brush modes in German beside the page margins', async () => {
      // 12 px of the page on each side of the floor width; 16 px less for a scrollbar.
      expect(report.germanModeTogglePx).toBeLessThan(report.floorPx - 24 - 16)
    })

    await it('asks the window for no more than the ladder floor, sheet closed', async () => {
      expect(report.sheetMinPx).toBeLessThanOrEqual(report.floorPx)
      // Not just the minimum: the allocation at the floor IS the floor.
      expect(report.sheetAllocPx).toBe(report.floorPx)
    })

    await it('keeps every part of the bar and the sheet page within the floor', async () => {
      for (const part of report.parts) expect(part.min).toBeLessThanOrEqual(report.floorPx)
    })

    await it('lets the hidden selection verbs stay out of the bar minimum', async () => {
      // A homogeneous stack made the unseen Edit/Copy/Move/Delete page
      // (397 px in German) the bar's minimum, so the whole editor was
      // allocated wider than a 360 px window and clipped on the right.
      const rowB = report.parts.find((p) => p.name.trim() === 'row B')
      const recent = report.parts.find((p) => p.name.trim() === 'recent tiles')
      expect(rowB).toBeDefined()
      expect(rowB?.min).toBe(recent?.min)
    })

    await it('keeps the "⌃" in its place while something is selected, and the bin away from it', async () => {
      const row = probe.probeSelectionRow()
      expect(row.sheetAllocPx).toBe(row.floorPx)
      expect(row.arrowX).toBe(row.recentArrowX)
      expect(row.binX).toBeLessThan(row.floorPx / 4)
      // Every verb has its word, and in German it is read whole.
      expect(row.cut).toStrictEqual([false, false, false, false])
      expect(row.height).toBeLessThanOrEqual(row.recentHeight)
    })

    await it('offers where a door leads in place of its copy, and every word still fits', async () => {
      const verbs = (isDoor: boolean) => probe.probeSelectionRow(isDoor).actions.filter((action) => action !== '')
      const [first, last] = [['win.delete-placement', 'win.edit-placement'], 'win.move-placement']
      expect(verbs(false)).toStrictEqual([...first, 'win.copy-placement', last])
      expect(verbs(true)).toStrictEqual([...first, 'win.door-target', last])
      const door = probe.probeSelectionRow(true)
      expect([door.sheetAllocPx, ...door.cut]).toStrictEqual([door.floorPx, false, false, false, false])
    })

    await it('keeps the Ground chip row inside its height budget', async () => {
      // TERRAIN.md § 10.6 budgeted 76 px for the row — a 56 px chip and
      // its name. The slack is for theme padding, not for a second line:
      // the row is the tallest thing between the mode toggle and the
      // sheet, and the sheet is what a Half detent has left to give.
      expect(report.terrainRowHeightPx).toBeGreaterThan(0)
      expect(report.terrainRowHeightPx).toBeLessThanOrEqual(TERRAIN_ROW_BUDGET_PX)
    })

    await it('sizes a recent swatch button to RECENT_BUTTON_PX — CSS and constant agree', async () => {
      expect(report.recent.buttonPx).toBe(RECENT_BUTTON_PX)
    })

    await it('shows a whole number of recent tiles at the floor, none sliced', async () => {
      const strip = report.parts.find((p) => p.name.trim() === 'recent tiles')
      expect(strip).toBeDefined()
      // The "⌃" and its gap come off the strip's allocation; the rest is swatches.
      const expandPx = 44 + 4
      const expected = wholeCount(
        Array.from({ length: RECENT_TILES_MAX }, () => RECENT_BUTTON_PX),
        RECENT_PITCH_PX - RECENT_BUTTON_PX,
        (strip?.alloc ?? 0) - expandPx,
      )
      expect(report.recent.shown).toBe(expected)
      expect(report.recent.shown).toBeGreaterThanOrEqual(6)
      expect(report.recent.allWhole).toBe(true)
    })

    await it('measures both pills within a few px of the tables chrome-stages.ts reasons with', async () => {
      const pills = probe.probePillWidths()
      console.log(
        `[phone-chrome] editing pill natural width per rung: ${CHROME_STAGES.map((s) => `${s} ${pills.editing[s]} (table ${STAGE_EDITING_PILL_PX[s]})`).join(' · ')} · context pill solo ${pills.contextSolo} (table ${CONTEXT_PILL_PX.solo})`,
      )
      for (const stage of CHROME_STAGES) {
        expect(Math.abs(pills.editing[stage] - STAGE_EDITING_PILL_PX[stage])).toBeLessThanOrEqual(EXACT_PX)
      }
      expect(Math.abs(pills.contextSolo - CONTEXT_PILL_PX.solo)).toBeLessThanOrEqual(EXACT_PX)
    })

    await it('keeps a selected gate with a condition and a counter action within the floor', async () => {
      const cond = probe.probeConditionEditor()
      console.log(
        `[phone-chrome] sheet with a gate min ${cond.sheetMinPx} alloc ${cond.sheetAllocPx} (floor ${cond.floorPx})\n  ${cond.offenders.map((r) => `${r.name} min ${r.min}`).join('\n  ')}`,
      )
      expect(cond.sheetMinPx).toBeLessThanOrEqual(cond.floorPx)
      expect(cond.sheetAllocPx).toBe(cond.floorPx)
      expect(cond.offenders.length).toBe(0)
      console.log(
        `[phone-chrome] state cards ${cond.stateCards} widest min ${cond.stateCardMinPx} (floor ${cond.floorPx})`,
      )
      expect(cond.stateCards).toBe(2)
      expect(cond.stateCardMinPx).toBeLessThanOrEqual(cond.floorPx)
    })

    await it('keeps the Game memory page, every row kind and the experts group, within the floor', async () => {
      const mem = probe.probeGameMemory()
      console.log(
        `[phone-chrome] game memory sheet min ${mem.sheetMinPx} alloc ${mem.sheetAllocPx} (floor ${mem.floorPx})\n  ${mem.offenders.map((r) => `${r.name} min ${r.min}`).join('\n  ')}`,
      )
      expect(mem.sheetMinPx).toBeLessThanOrEqual(mem.floorPx)
      expect(mem.sheetAllocPx).toBe(mem.floorPx)
      expect(mem.offenders.length).toBe(0)
      // A page switched to opens at its top, never at the offset the last one was left at.
      expect(mem.scrollAfterSwitchPx).toBe(0)
    })

    await it('gives the empty Selected page its own height, not the height of the rows it had', async () => {
      const { filled, empty } = probe.probeSelectedEmpty()
      // Taller than the sheet at half height, its words would be out of sight.
      expect(empty).toBeGreaterThan(0)
      expect(empty).toBeLessThan(filled)
    })

    await it('begins another thing at its top, and leaves the same one where it was', async () => {
      expect(probe.probeNextThing()).toStrictEqual([60, 60, 60, 0])
    })

    await it('keeps the tabs of the brush in sight above the tiles', async () => {
      expect(probe.probeModesStay()).toStrictEqual([true, true, true])
    })

    await it('says on the empty Selected page what the map waits for', async () => {
      const [place, arrival, nothing] = probe.probeSelectedAsks()
      expect(place).toBe('Where should it go? Click or tap the map to put “Cat &amp; &lt;dog&gt;” there.')
      expect(arrival).toContain('Where does the hero arrive?')
      expect(nothing).toContain('Nothing selected')
    })

    await it('says that players do not see a way without a picture', async () => {
      expect(probe.probeUnseenWay()).toStrictEqual([true, false, false])
    })

    await it('shows all of "Nothing selected" in the phone sheet at half height', async () => {
      const { page, room } = probe.probeEmptySelectedInSheet()
      console.log(`[phone-chrome] empty Selected page ${page} px in ${room} px of sheet`)
      expect(page).toBeLessThanOrEqual(room)
    })

    await it('says in the menu over a map what music it has, and leads to its size', async () => {
      expect(probe.overflowMenu(false, '').entries).toContain('Music: none yet')
      expect(probe.overflowMenu(false, '').entries).toContain('Size of the map…')
      expect(probe.overflowMenu(false, '').entries).toContain('Mood…')
      expect(probe.overflowMenu(false, 'Old_Forest $&').entries).toContain('Music: Old__Forest $&')
    })

    await it('fits a phone: what is about the map in sight, the rest in two submenus', async () => {
      const phone = probe.overflowMenu(true, '', 'phone').entries
      expect(phone.length <= 12).toBe(true)
      expect(phone).toContain('Size of the map…')
      expect(phone.slice(-2)).toStrictEqual(['Zoom', 'More'])
    })

    await it('names no keys to a finger, and leaves out the list of them', async () => {
      const mouse = probe.overflowMenu(false, '')
      const finger = probe.overflowMenu(true, '')
      expect(mouse.entries).toContain('Keyboard shortcuts')
      expect(mouse.noKeys).toBe(0)
      expect(finger.entries).toStrictEqual(mouse.entries.filter((entry) => entry !== 'Keyboard shortcuts'))
      expect(finger.noKeys).toBe(finger.entries.length)
    })

    await it('has Play out of the way of a tip above the bar, on a phone only', async () => {
      expect(probe.liftedPlay('phone', 60)).toStrictEqual([60, 0])
      expect(probe.liftedPlay('wide', 60)).toStrictEqual([0, 0])
    })

    await it('says how much of the map the bar at the top hides, and nothing where a door is asked for', async () => {
      const bar = probe.probePickBanner()
      expect(bar.round).toBeGreaterThan(44)
      expect(bar.withNote).toBeGreaterThan(bar.round)
      expect(bar.door).toBe(0)
      expect(bar.pills).toBeGreaterThan(44)
      expect(bar.pills).toBeLessThan(80)
    })
  })
}
