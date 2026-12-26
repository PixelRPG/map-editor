/**
 * The disclosure ladder's rules, without a display.
 *
 * The two invariants at the top are the ones the layout this replaces
 * broke, so they are asserted across the whole cross product rather than
 * at the one width that happened to be looked at.
 */

import { describe, expect, it } from '@gjsify/unit'

import {
  type ChromeLayout,
  type ChromeStage,
  CHROME_STAGES,
  chromeFlags,
  CONTEXT_PILL_PX,
  effectiveStage,
  pillsFit,
  STAGE_EDITING_PILL_PX,
  STAGE_MIN_CANVAS_PX,
  stageForCanvasWidth,
  withoutClose,
  withoutSizeButtons,
} from './chrome-stages.ts'

const LAYOUTS: readonly ChromeLayout[] = ['wide', 'phone'] as const

/** Every (stage, layout, playing) the chrome can be in. */
function everyState(): Array<{ stage: ChromeStage; layout: ChromeLayout; playing: boolean }> {
  const out = []
  for (const stage of CHROME_STAGES) {
    for (const layout of LAYOUTS) {
      for (const playing of [false, true]) out.push({ stage, layout, playing })
    }
  }
  return out
}

export default async () => {
  await describe('chromeFlags — invariants', async () => {
    await it('offers undo in exactly one place whenever editing is possible', async () => {
      for (const { stage, layout, playing } of everyState()) {
        const f = chromeFlags(stage, layout, playing)
        const undos = [f.undoButton, f.phoneUndo].filter(Boolean).length
        expect(undos).toBe(playing ? 0 : 1)
      }
    })

    await it('offers the Game memory button during a run and only then', async () => {
      for (const { stage, layout, playing } of everyState()) {
        expect(chromeFlags(stage, layout, playing).memoryButton).toBe(playing)
      }
    })

    await it('never hides undo behind the overflow menu', async () => {
      // The bar this replaces put undo inside "⋯" below 460sp, which on
      // a phone made the only undo on touch two taps deep.
      for (const { stage, layout } of everyState()) {
        const f = chromeFlags(stage, layout, false)
        expect(f.undoButton || f.phoneUndo).toBe(true)
      }
    })

    await it('offers redo in exactly one place whenever editing is possible', async () => {
      // Redo used to be a "⋯" item on phone. It is a button now, so the
      // same one-place rule that holds undo honest holds it too.
      for (const { stage, layout, playing } of everyState()) {
        const f = chromeFlags(stage, layout, playing)
        expect([f.redoButton, f.phoneRedo].filter(Boolean).length).toBe(playing ? 0 : 1)
      }
    })

    await it('shows the history pill exactly when it has buttons', async () => {
      // An empty 44 px OSD pill in the corner a thumb owns is worse than
      // no pill: it covers the map and does nothing.
      for (const { stage, layout, playing } of everyState()) {
        const f = chromeFlags(stage, layout, playing)
        expect(f.historyPill).toBe(f.phoneUndo || f.phoneRedo)
      }
    })

    await it('keeps the badge on screen wherever the tool group is dropped', async () => {
      // The badge is never hidden by the ladder, so the armed tool is
      // always nameable — its corner disc carries the tool's icon.
      for (const { stage, layout } of everyState()) {
        const f = chromeFlags(stage, layout, false)
        if (!f.toolGroup) expect(layout === 'wide' && stage === 'tight').toBe(true)
      }
    })

    await it('shows exactly one of the editing pill and the back circle', async () => {
      for (const { stage, layout } of everyState()) {
        const f = chromeFlags(stage, layout, false)
        expect([f.editingPill, f.backCircle].filter(Boolean).length).toBe(1)
      }
    })

    await it('shows neither of them while a run is going', async () => {
      // Both are editing chrome, and the run is a Test run in both
      // layouts; Stop, Esc and the system back are what leave it.
      for (const { stage, layout } of everyState()) {
        const f = chromeFlags(stage, layout, true)
        expect([f.editingPill, f.backCircle].filter(Boolean).length).toBe(0)
      }
    })

    await it('offers exactly one Stop and one Restart during a run', async () => {
      // Two visible stops is the bug this catches: the FAB already says
      // Stop on wide, so the pill's ■ is the phone's alone, while ↺ has
      // no second home and therefore shows in both layouts.
      for (const { stage, layout } of everyState()) {
        const f = chromeFlags(stage, layout, true)
        const stops = [f.stopButton, f.playFab].filter(Boolean).length
        expect(stops).toBe(1)
        expect(f.restartButton).toBe(true)
      }
    })

    await it('has no button that closes the app beside those, and has it back after the run', async () => {
      for (const { stage, layout } of everyState()) {
        expect(chromeFlags(stage, layout, true).closeButton).toBe(false)
        expect(chromeFlags(stage, layout, false).closeButton).toBe(true)
        expect(chromeFlags(stage, layout, false, true).closeButton).toBe(true)
      }
      expect(withoutClose(':close')).toBe(':')
      expect(withoutClose('icon:minimize,maximize,close')).toBe('icon:minimize,maximize')
      expect(withoutClose('close,minimize:')).toBe('minimize:')
    })

    await it('leaves the way out where the buttons for the size have no room', async () => {
      expect(withoutSizeButtons(':minimize,maximize,close')).toBe(':close')
      expect(withoutSizeButtons('close,minimize,maximize:appmenu')).toBe('close:appmenu')
      expect(withoutSizeButtons(':close')).toBe(':close')
    })

    await it('keeps Stop and Restart out of the editor', async () => {
      for (const { stage, layout } of everyState()) {
        const f = chromeFlags(stage, layout, false)
        expect(f.stopButton).toBe(false)
        expect(f.restartButton).toBe(false)
        expect(f.runBorder).toBe(false)
      }
    })

    await it('gives the run the whole screen on phone', async () => {
      const f = chromeFlags('tight', 'phone', true)
      expect(f.bottomBar).toBe(false)
      expect(f.playFab).toBe(false)
      expect(f.backCircle).toBe(false)
      expect(f.historyPill).toBe(false)
      expect(f.overflowButton).toBe(false)
      expect(f.stopButton).toBe(true)
      expect(f.restartButton).toBe(true)
      // No border on phone: the run already owns every pixel, and a
      // frame would only take two of them from the map.
      expect(f.runBorder).toBe(false)
    })

    await it('clears the wide chrome for a run and frames the canvas', async () => {
      // §4.6's Test-run row. The wide run is a Test run because the
      // engine's markers are mutually exclusive — `EditorMode` is gone
      // the moment `RuntimeMode` arrives — so the editing pill would
      // arm tools the engine no longer honours.
      const f = chromeFlags('roomy', 'wide', true)
      expect(f.editingPill).toBe(false)
      expect(f.toolGroup).toBe(false)
      expect(f.undoButton).toBe(false)
      expect(f.inspectorToggle).toBe(false)
      expect(f.runBorder).toBe(true)
      // The pill and the FAB stay: Stop is the FAB, ↺ is in the pill.
      expect(f.overflowButton).toBe(true)
      expect(f.playFab).toBe(true)
      expect(f.stopButton).toBe(false)
      expect(f.restartButton).toBe(true)
    })
  })

  await describe('chromeFlags — pick mode', async () => {
    await it('leaves the banner as the only chrome, in both layouts', async () => {
      // §6.2 step 2: "all tools replaced by one tap". The engine already
      // makes the tap exclusive; this is the half the person can see, so
      // it is asserted across the whole cross product rather than at the
      // one width the flow was first tried at.
      for (const { stage, layout } of everyState()) {
        const f = chromeFlags(stage, layout, false, true)
        expect(f.pickBanner).toBe(true)
        const everythingElse = [
          f.editingPill,
          f.backCircle,
          f.undoButton,
          f.phoneUndo,
          f.redoButton,
          f.phoneRedo,
          f.historyPill,
          f.toolGroup,
          f.inspectorToggle,
          f.overflowButton,
          f.playFab,
          f.bottomBar,
        ].filter(Boolean)
        expect(everythingElse.length).toBe(0)
      }
    })

    await it('keeps both ways into a run shut', async () => {
      // A run started from the target map would leave the pick armed
      // behind a runtime that never consumes it, and Stop would come
      // back to a banner for a flow the person had forgotten.
      for (const { stage, layout } of everyState()) {
        const f = chromeFlags(stage, layout, false, true)
        expect(f.playFab).toBe(false)
        expect(f.overflowButton).toBe(false)
        expect(f.stopButton).toBe(false)
        expect(f.restartButton).toBe(false)
      }
    })

    await it('shows no banner in any editing or running state', async () => {
      for (const { stage, layout, playing } of everyState()) {
        expect(chromeFlags(stage, layout, playing).pickBanner).toBe(false)
      }
    })
  })

  await describe('chromeFlags — the wide ladder', async () => {
    await it('adds one thing per stage and never takes one away', async () => {
      const rows = CHROME_STAGES.map((stage) => chromeFlags(stage, 'wide', false))
      const keys = ['toolGroup', 'backLabel', 'badgeLabel', 'toolLabels'] as const
      for (const key of keys) {
        let seenTrue = false
        for (const row of rows) {
          if (row[key]) seenTrue = true
          else expect(seenTrue).toBe(false)
        }
        // Every disclosed item does eventually appear.
        expect(seenTrue).toBe(true)
      }
    })

    await it('drops the tool group first and the toggle labels last', async () => {
      expect(chromeFlags('tight', 'wide', false).toolGroup).toBe(false)
      expect(chromeFlags('compact', 'wide', false).toolGroup).toBe(true)
      expect(chromeFlags('compact', 'wide', false).backLabel).toBe(false)
      expect(chromeFlags('normal-1', 'wide', false).backLabel).toBe(true)
      expect(chromeFlags('normal-1', 'wide', false).badgeLabel).toBe(false)
      expect(chromeFlags('normal-2', 'wide', false).badgeLabel).toBe(true)
      expect(chromeFlags('normal-2', 'wide', false).toolLabels).toBe(false)
      expect(chromeFlags('roomy', 'wide', false).toolLabels).toBe(true)
    })

    await it('gives the phone four tools and the desktop six', async () => {
      expect(chromeFlags('tight', 'phone', false).toolsArePhoneSet).toBe(true)
      expect(chromeFlags('roomy', 'wide', false).toolsArePhoneSet).toBe(false)
    })
  })

  await describe('effectiveStage — the fit check', async () => {
    await it('refuses the two rungs that overlapped in the running app', async () => {
      // Measured: a 620 px canvas with a roster (192 px context pill)
      // cannot afford `compact`'s 447 px editing pill, and a 784 px one
      // cannot afford `normal-2`'s 652 px pill.
      expect(effectiveStage('compact', 620, CONTEXT_PILL_PX.withRoster)).toBe('tight')
      expect(effectiveStage('normal-2', 784, CONTEXT_PILL_PX.withRoster)).toBe('normal-1')
      // And a roster of three, which the thresholds do not carry.
      expect(effectiveStage('roomy', 1140, 257)).toBe('normal-2')
    })

    await it('keeps the proposed rung when the pills do fit', async () => {
      // Solo, `compact` needs 447 + 186 + 32 = 665 px.
      expect(effectiveStage('compact', 680, CONTEXT_PILL_PX.solo)).toBe('compact')
      expect(effectiveStage('roomy', 1280, CONTEXT_PILL_PX.withRoster)).toBe('roomy')
      expect(effectiveStage('normal-1', 768, CONTEXT_PILL_PX.withRoster)).toBe('normal-1')
    })

    await it('never proposes a rung whose pills do not fit', async () => {
      for (const stage of CHROME_STAGES) {
        for (const contextPx of [CONTEXT_PILL_PX.solo, CONTEXT_PILL_PX.withRoster, 220]) {
          for (let canvas = 360; canvas <= 1600; canvas += 17) {
            const chosen = effectiveStage(stage, canvas, contextPx)
            if (chosen === 'tight') continue
            expect(pillsFit(STAGE_EDITING_PILL_PX[chosen], contextPx, canvas)).toBe(true)
          }
        }
      }
    })

    await it('uses a measured editing pill when one is given', async () => {
      // German at 1440 px: `roomy` measured 1230 px, wider than the table's 952.
      const wide = (stage: ChromeStage): number => STAGE_EDITING_PILL_PX[stage] + 278
      expect(effectiveStage('roomy', 1440, CONTEXT_PILL_PX.withRoster)).toBe('roomy')
      expect(effectiveStage('roomy', 1440, CONTEXT_PILL_PX.withRoster, wide)).toBe('normal-2')
    })

    await it('falls back to tight rather than to nothing', async () => {
      // A canvas too small even for the tight pill still has to render
      // something; `tight` is the floor, and the pill clips rather than
      // the chrome vanishing.
      expect(effectiveStage('roomy', 200, 300)).toBe('tight')
    })

    await it('never climbs above what the bin proposed', async () => {
      for (const stage of CHROME_STAGES) {
        const chosen = effectiveStage(stage, 4000, CONTEXT_PILL_PX.solo)
        expect(CHROME_STAGES.indexOf(chosen)).toBeLessThan(CHROME_STAGES.indexOf(stage) + 1)
      }
    })
  })

  await describe('STAGE_EDITING_PILL_PX', async () => {
    await it('grows with every rung, because each one only adds', async () => {
      let previous = -1
      for (const stage of CHROME_STAGES) {
        expect(STAGE_EDITING_PILL_PX[stage]).toBeGreaterThan(previous)
        previous = STAGE_EDITING_PILL_PX[stage]
      }
    })

    await it('is affordable at its own breakpoint even with a roster', async () => {
      // The thresholds carry the with-roster case on purpose: the AI
      // assistant is in the session whenever an agent drives the editor,
      // so a solo-width threshold would overlap in the common case.
      for (const stage of CHROME_STAGES) {
        if (stage === 'tight') continue
        expect(pillsFit(STAGE_EDITING_PILL_PX[stage], CONTEXT_PILL_PX.withRoster, STAGE_MIN_CANVAS_PX[stage])).toBe(
          true,
        )
      }
    })
  })

  await describe('stageForCanvasWidth', async () => {
    await it('maps each threshold to its own stage', async () => {
      for (const stage of CHROME_STAGES) {
        expect(stageForCanvasWidth(STAGE_MIN_CANVAS_PX[stage])).toBe(stage)
      }
    })

    await it('stays one stage below its own threshold', async () => {
      expect(stageForCanvasWidth(671)).toBe('tight')
      expect(stageForCanvasWidth(767)).toBe('compact')
      expect(stageForCanvasWidth(879)).toBe('normal-1')
      expect(stageForCanvasWidth(1175)).toBe('normal-2')
    })

    await it('places the measured canvas widths where the app showed them', async () => {
      // Each of these was captured from the running editor. 660 was
      // `compact` on the first ladder; GTK's own measure of the pills
      // (`phone-chrome.probe.spec.ts`) moved that rung to 672.
      expect(stageForCanvasWidth(1300)).toBe('roomy')
      expect(stageForCanvasWidth(1000)).toBe('normal-2')
      expect(stageForCanvasWidth(850)).toBe('normal-1')
      expect(stageForCanvasWidth(750)).toBe('compact')
      expect(stageForCanvasWidth(700)).toBe('compact')
      expect(stageForCanvasWidth(464)).toBe('tight')
      expect(stageForCanvasWidth(360)).toBe('tight')
    })
  })
}
