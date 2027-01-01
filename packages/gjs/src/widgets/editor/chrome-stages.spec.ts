/**
 * The disclosure ladder's rules, without a display.
 *
 * The two invariants at the top are the ones the layout this replaces
 * broke, so they are asserted across the whole cross product rather than
 * at the one width that happened to be looked at.
 */

import { describe, expect, it } from '@gjsify/unit'

import {
  builtInRun,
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
    await it('has the tools and undo at every stage of both layouts while one builds, and in no run', async () => {
      // They go where `editingPill` goes; whether there is something to undo is what the buttons know.
      for (const { stage, layout, playing } of everyState()) {
        expect(chromeFlags(stage, layout, playing).editingPill).toBe(!playing)
      }
    })

    await it('offers the Game memory button during a run and only then', async () => {
      for (const { stage, layout, playing } of everyState()) {
        expect(chromeFlags(stage, layout, playing).memoryButton).toBe(playing)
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
      expect(f.playFab).toBe(false)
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
        const everythingElse = [f.editingPill, f.toolGroup, f.inspectorToggle, f.overflowButton, f.playFab].filter(
          Boolean,
        )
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
  })

  await describe('effectiveStage — the fit check', async () => {
    await it('refuses a rung whose bars would lie on one another', async () => {
      // Three people make the context pill wider, which the thresholds do not carry.
      expect(effectiveStage('compact', 544, 210)).toBe('tight')
      expect(effectiveStage('normal-2', 760, 210)).toBe('normal-1')
      expect(effectiveStage('roomy', 1072, 210)).toBe('normal-2')
    })

    await it('keeps the proposed rung when the bars do fit', async () => {
      expect(effectiveStage('compact', 544, CONTEXT_PILL_PX)).toBe('compact')
      expect(effectiveStage('normal-1', 648, CONTEXT_PILL_PX)).toBe('normal-1')
      expect(effectiveStage('roomy', 1280, CONTEXT_PILL_PX)).toBe('roomy')
    })

    await it('never proposes a rung whose pills do not fit', async () => {
      for (const stage of CHROME_STAGES) {
        for (const contextPx of [CONTEXT_PILL_PX, 210, 260]) {
          for (let canvas = 360; canvas <= 1600; canvas += 17) {
            const chosen = effectiveStage(stage, canvas, contextPx)
            if (chosen === 'tight') continue
            expect(pillsFit(STAGE_EDITING_PILL_PX[chosen], contextPx, canvas)).toBe(true)
          }
        }
      }
    })

    await it('uses a measured editing pill when one is given', async () => {
      // Longer words, as in German: `roomy` no longer fits a window it fits in English.
      const wide = (stage: ChromeStage): number => STAGE_EDITING_PILL_PX[stage] + 400
      expect(effectiveStage('roomy', 1440, CONTEXT_PILL_PX)).toBe('roomy')
      expect(effectiveStage('roomy', 1440, CONTEXT_PILL_PX, wide)).toBe('normal-2')
    })

    await it('falls back to tight rather than to nothing', async () => {
      // A canvas too small even for the tight pill still has to render
      // something; `tight` is the floor, and the pill clips rather than
      // the chrome vanishing.
      expect(effectiveStage('roomy', 200, 300)).toBe('tight')
    })

    await it('never climbs above what the bin proposed', async () => {
      for (const stage of CHROME_STAGES) {
        const chosen = effectiveStage(stage, 4000, CONTEXT_PILL_PX)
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

    await it('is affordable at its own breakpoint', async () => {
      for (const stage of CHROME_STAGES) {
        if (stage === 'tight') continue
        expect(pillsFit(STAGE_EDITING_PILL_PX[stage], CONTEXT_PILL_PX, STAGE_MIN_CANVAS_PX[stage])).toBe(true)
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
      expect(stageForCanvasWidth(543)).toBe('tight')
      expect(stageForCanvasWidth(647)).toBe('compact')
      expect(stageForCanvasWidth(759)).toBe('normal-1')
      expect(stageForCanvasWidth(1071)).toBe('normal-2')
      expect(stageForCanvasWidth(360)).toBe('tight')
      expect(stageForCanvasWidth(1300)).toBe('roomy')
    })
  })

  await describe('builtInRun: the tools in a run that goes on for friends', async () => {
    await it('keeps all of the editing chrome, at every stage of both layouts', async () => {
      for (const stage of CHROME_STAGES) {
        for (const layout of LAYOUTS) {
          const editing = chromeFlags(stage, layout, false)
          const { stopForAllButton: _, runBorder: __, ...rest } = builtInRun(editing, layout, 'with-friends')
          const { stopForAllButton: ___, runBorder: ____, ...before } = editing
          expect(rest).toStrictEqual(before)
          expect([rest.editingPill, rest.playFab, rest.closeButton]).toStrictEqual([true, true, true])
        }
      }
    })

    await it('is the editing chrome and the button that holds the world for somebody alone', async () => {
      for (const stage of CHROME_STAGES) {
        for (const layout of LAYOUTS) {
          const editing = chromeFlags(stage, layout, false)
          expect(builtInRun(editing, layout, 'alone')).toStrictEqual({ ...editing, holdButton: true })
          expect(builtInRun(editing, layout, 'with-friends').holdButton).toBe(false)
          // A question on the map takes Play away, and this with it.
          expect(builtInRun(chromeFlags(stage, layout, false, true), layout, 'alone').holdButton).toBe(false)
        }
      }
    })

    await it('says that a run is on by its frame, and has the stop for all in the pill of a wide screen only', async () => {
      const wide = builtInRun(chromeFlags('roomy', 'wide', false), 'wide', 'with-friends')
      const phone = builtInRun(chromeFlags('tight', 'phone', false), 'phone', 'with-friends')
      expect([wide.stopForAllButton, wide.runBorder]).toStrictEqual([true, true])
      // The pill of a phone has Stop in a run, and comes up in the same place afterwards.
      expect([phone.stopForAllButton, phone.runBorder]).toStrictEqual([false, true])
      // The stop of somebody who plays is another one: it would bring the tools, which are here.
      expect([wide.stopButton, phone.stopButton, wide.restartButton, phone.memoryButton]).toStrictEqual(
        Array(4).fill(false),
      )
    })

    await it('is no part of any chrome by itself', async () => {
      for (const { stage, layout, playing } of everyState()) {
        expect(chromeFlags(stage, layout, playing).stopForAllButton).toBe(false)
        expect(chromeFlags(stage, layout, false, true).stopForAllButton).toBe(false)
      }
    })
  })
}
