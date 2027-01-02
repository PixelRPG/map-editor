/**
 * The scene editor's chrome, measured by GTK instead of by eye.
 *
 * Phone: the bars and the Brush sheet must fit the ladder's floor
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

    await it('keeps every part of the bars and the sheet page within the floor', async () => {
      for (const part of report.parts) expect(part.min).toBeLessThanOrEqual(report.floorPx)
    })

    await it('has the verbs of a selected thing in one row as slim as the tools, every word whole in German', async () => {
      const row = probe.probeSelectionRow()
      expect(row.sheetAllocPx).toBe(row.floorPx)
      expect(row.cut).toStrictEqual([false, false, false, false])
      expect(row.height).toBe(row.toolsHeight)
    })

    await it('comes to rest with a name that does not fit beside the verbs', async () => {
      // Hidden, the label measured 0 px: it fitted, was shown, did not fit, and so on in every frame.
      const long = probe.probeSelectionName('A name far too long for the bar', 360)
      expect(long.isShown).toBe(false)
      expect(long.changes).toBeLessThanOrEqual(1)
      const short = probe.probeSelectionName('Sign', 560)
      expect(short.isShown).toBe(true)
      expect(short.changes).toBeLessThanOrEqual(1)
    })

    await it('never moves the tools when undo and redo come and go', async () => {
      for (const [layout, width, low] of [
        ['phone', 360, false],
        ['wide', 640, true],
        ['wide', 1000, false],
        ['wide', 1280, false],
      ] as const) {
        const { tools, seen } = probe.probeHistoryComes(layout, width, low)
        expect(seen).toStrictEqual(['', 'win.undo', 'win.undo (dim) win.redo', ''])
        expect(tools[0][1]).toBeGreaterThan(0)
        for (const place of tools) expect(place).toStrictEqual(tools[0])
      }
    })

    await it('offers where a door leads in place of its copy, and every word still fits', async () => {
      const verbs = (of: 'thing' | 'door' | 'house') =>
        probe.probeSelectionRow(of).actions.filter((action) => action !== '')
      const [first, last] = [['win.delete-placement', 'win.edit-placement'], 'win.move-placement']
      expect(verbs('thing')).toStrictEqual([...first, 'win.copy-placement', last])
      expect(verbs('door')).toStrictEqual([...first, 'win.door-target', last])
      expect(verbs('house')).toStrictEqual(['win.delete-placement', 'win.copy-placement', last])
      const door = probe.probeSelectionRow('door')
      expect([door.sheetAllocPx, ...door.cut]).toStrictEqual([door.floorPx, false, false, false, false])
      expect(probe.probeSelectionRow('house').cut).toStrictEqual([false, false, false])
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
      const expected = wholeCount(
        Array.from({ length: RECENT_TILES_MAX }, () => RECENT_BUTTON_PX),
        RECENT_PITCH_PX - RECENT_BUTTON_PX,
        strip?.alloc ?? 0,
      )
      expect(report.recent.shown).toBe(expected)
      expect(report.recent.shown).toBeGreaterThanOrEqual(7)
      expect(report.recent.allWhole).toBe(true)
    })

    await it('measures both pills within a few px of the tables chrome-stages.ts reasons with', async () => {
      const pills = probe.probePillWidths()
      console.log(
        `[phone-chrome] editing pill natural width per rung: ${CHROME_STAGES.map((s) => `${s} ${pills.editing[s]} (table ${STAGE_EDITING_PILL_PX[s]})`).join(' · ')} · context pill solo ${pills.contextSolo} (table ${CONTEXT_PILL_PX})`,
      )
      for (const stage of CHROME_STAGES) {
        expect(Math.abs(pills.editing[stage] - STAGE_EDITING_PILL_PX[stage])).toBeLessThanOrEqual(EXACT_PX)
      }
      expect(Math.abs(pills.contextSolo - CONTEXT_PILL_PX)).toBeLessThanOrEqual(EXACT_PX)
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
      const [place, arrival, marked, nothing] = probe.probeSelectedAsks()
      expect(place).toBe('Where should it go? Click or tap the map to put “Cat &amp; &lt;dog&gt;” there.')
      expect(arrival).toContain('Where does the hero arrive?')
      expect(marked).toBe('A picture is selected Drag it to move it.')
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
      expect(probe.overflowMenu(false, '').entries).toContain('Ground of the map…')
      expect(probe.overflowMenu(false, '').entries).toContain('Size of the map…')
      expect(probe.overflowMenu(false, '').entries).toContain('Mood…')
      expect(probe.overflowMenu(false, 'Old_Forest $&').entries).toContain('Music: Old__Forest $&')
    })

    await it('fits a phone: what is about the map in sight, the rest in a submenu', async () => {
      const { entries, nowAndThen } = probe.overflowMenu(true, '', 'phone')
      expect(nowAndThen).toStrictEqual(['Proposals of the assistant', 'Show how it begins'])
      expect(entries.length - nowAndThen.length).toBeLessThanOrEqual(12)
      expect(entries).toContain('Size of the map…')
      expect(entries.at(-1)).toBe('More')
      expect(entries).not.toContain('Zoom in')
    })

    await it('has the whole menu on a phone of 640 px, also while a proposal waits and with large letters', async () => {
      for (const letters of [1, 1.5]) {
        const { usual, whileOneWaits, withFriends } = probe.phoneMenuEnd(letters)
        console.log(
          `[phone-chrome] the menu ends at ${usual} px, ${whileOneWaits} px while a proposal waits, ${withFriends} px with friends in`,
        )
        expect(whileOneWaits).toBeGreaterThan(usual)
        expect(whileOneWaits).toBeLessThanOrEqual(640)
        expect(withFriends).toBeGreaterThan(usual)
        expect(withFriends).toBeLessThanOrEqual(640)
      }
    })

    await it('names no keys to a finger, and leaves out the list of them', async () => {
      const mouse = probe.overflowMenu(false, '')
      const finger = probe.overflowMenu(true, '')
      expect(mouse.entries).toContain('Keyboard shortcuts')
      expect(mouse.noKeys).toBe(0)
      expect(finger.entries).toStrictEqual(mouse.entries.filter((entry) => entry !== 'Keyboard shortcuts'))
      expect(finger.noKeys).toBe(finger.entries.length)
    })

    await it('has nothing that ends the game of friends where Stop lay, after Stop with friends in', async () => {
      for (const layout of ['phone', 'wide'] as const) {
        const after = probe.afterStopWithFriends(layout)
        console.log(`after Stop with friends in, ${layout}:`, JSON.stringify(after))
        expect(after.stop.width).toBeGreaterThan(0)
        expect(after.enders.filter((ender) => ender.onStop)).toStrictEqual([])
        expect(['win.stop-for-all', 'window.close', 'app.quit', 'win.close-project']).not.toContain(after.secondTap)
        // A child taps twice: on a phone the button for it is not in the pill at all.
        const buttons = after.enders.filter((ender) => ender.action === 'win.stop-for-all').length
        expect(buttons).toBe(layout === 'phone' ? 0 : 1)
        expect([after.inMenu, after.frame]).toStrictEqual([true, true])
        // Friends hear and see all of it at once.
        expect(after.ofTheMap).toStrictEqual(['win.map-music', 'win.map-mood', 'win.map-ground', 'win.map-size'])
      }
    })

    await it('has room for the button that holds the world while one builds alone', async () => {
      for (const layout of ['phone', 'wide'] as const) {
        const hold = probe.whereHoldLies(layout)
        console.log(`hold, ${layout}:`, JSON.stringify(hold))
        expect(hold.width).toBeGreaterThan(30)
        expect(hold.covers).toStrictEqual([])
      }
    })

    await it('says how much of the map the bar at the top hides, and nothing where a door is asked for', async () => {
      const bar = probe.probePickBanner()
      expect(bar.round).toBeGreaterThan(44)
      // The note is small enough for a second line in the same bar.
      expect(bar.withNote).toBeGreaterThanOrEqual(bar.round)
      expect(bar.door).toBe(0)
      expect(bar.pills).toBeGreaterThan(44)
      expect(bar.pills).toBeLessThan(80)
    })
  })
}
