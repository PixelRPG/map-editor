// NOTE: HAND-MAINTAINED, like `test.mts` — and GJS-ONLY. The suites here
// build real widgets and read them back through a display, so they run
// on a workstation and, in CI, under `scripts/with-display.sh`; headless they skip
// (counted as ignored, never as passed). They cannot share `test.mts`:
// even behind a lazy `import()` the widget graph's `gettext` and `gi://`
// externals are hoisted to the top of the single-file node bundle, and
// Node fails at load for code it would never run. The package's `test`
// script runs this entry with `--runtime gjs` after the GTK-free one, and
// the root `check:specs` guard accepts a spec registered in either.
import '@pixelrpg/engine/needs-test-home'
import GLib from '@girs/glib-2.0'
import { run } from '@gjsify/unit'

import gdkSpritePaintableSuite from './sprite/objects/GdkSpritePaintable.spec.js'
import ownIconsProbeSuite from './own-icons.probe.spec.js'
import atlasCanvasProbeSuite from './widgets/editor/atlas-canvas.probe.spec.js'
import projectFieldProbeSuite from './widgets/common/project-field.probe.spec.js'
import pictureRowProbeSuite from './widgets/editor/picture-row.probe.spec.js'
import stateCardProbeSuite from './widgets/editor/state-card.probe.spec.js'
import movesButtonProbeSuite from './widgets/picture/moves-button.probe.spec.js'
import picturePageProbeSuite from './widgets/picture/picture-page.probe.spec.js'
import earlierBesideProbeSuite from './widgets/picture/earlier-beside.probe.spec.js'
import proposalBesideProbeSuite from './widgets/picture/proposal-beside.probe.spec.js'
import dialogsProbeSuite from './widgets/common/dialogs.probe.spec.js'
import numberRowProbeSuite from './widgets/common/number-row.probe.spec.js'
import rightInspectorProbeSuite from './widgets/editor/right-inspector.probe.spec.js'
import actionDirectionMatrixProbeSuite from './widgets/cast/action-direction-matrix.probe.spec.js'
import addAnimationDialogProbeSuite from './widgets/cast/add-animation-dialog.probe.spec.js'
import drawingSizeRowProbeSuite from './widgets/cast/drawing-size-row.probe.spec.js'
import spriteSetImportDialogProbeSuite from './widgets/cast/sprite-set-import-dialog.probe.spec.js'
import sequenceStripProbeSuite from './widgets/cast/sequence-strip.probe.spec.js'
import barsStepBackProbeSuite from './widgets/common/bars-step-back.probe.spec.js'
import coachMarksProbeSuite from './widgets/common/coach-marks.probe.spec.js'
import componentRowsProbeSuite from './widgets/editor/component-rows.probe.spec.js'
import conditionRowsProbeSuite from './widgets/editor/condition-rows.probe.spec.js'
import brushBadgeProbeSuite from './widgets/editor/brush-badge.probe.spec.js'
import choicesProbeSuite from './widgets/editor/searchable-choices.probe.spec.js'
import depthGlyphProbeSuite from './widgets/editor/depth-glyph.probe.spec.js'
import removalFocusProbeSuite from './widgets/editor/removal-focus.probe.spec.js'
import eventActionFocusProbeSuite from './widgets/editor/event-action-focus.probe.spec.js'
import firstStepsCardProbeSuite from './widgets/editor/first-steps-card.probe.spec.js'
import followBannerProbeSuite from './widgets/editor/follow-banner.probe.spec.js'
import mapDetailProbeSuite from './widgets/editor/map-detail.probe.spec.js'
import mapPreviewFilesSuite from './widgets/editor/map-preview.files.gjs.spec.js'
import actionSearchSuite from './widgets/editor/event-action-summary.gjs.spec.js'
import mapPreviewProbeSuite from './widgets/editor/map-preview.probe.spec.js'
import mapSwitcherProbeSuite from './widgets/editor/map-switcher.probe.spec.js'
import mapSelectionBarProbeSuite from './widgets/editor/map-selection-bar.probe.spec.js'
import rosterChipProbeSuite from './widgets/editor/roster-chip.probe.spec.js'
import moodPickerProbeSuite from './widgets/editor/mood-picker.probe.spec.js'
import shopStockProbeSuite from './widgets/editor/shop-stock.probe.spec.js'
import phoneChromeProbeSuite from './widgets/editor/phone-chrome.probe.spec.js'
import runFocusProbeSuite from './widgets/editor/run-focus.probe.spec.js'
import mapKeysProbeSuite from './widgets/editor/map-keys.probe.spec.js'
import withoutAMouseProbeSuite from './widgets/editor/without-a-mouse.probe.spec.js'
import tilePaletteProbeSuite from './widgets/editor/tile-palette.probe.spec.js'
import sceneEditorEngineProbeSuite from './widgets/editor/scene-editor-engine.probe.spec.js'
import terrainDefineDialogProbeSuite from './widgets/tiles/terrain-define-dialog.probe.spec.js'
import tileInspectorProbeSuite from './widgets/tiles/tile-inspector.probe.spec.js'
import toastClearanceProbeSuite from './widgets/editor/toast-clearance.probe.spec.js'
import routineVisitProbeSuite from './widgets/editor/routine-visit.probe.spec.js'
import showSignProbeSuite from './widgets/editor/show-sign.probe.spec.js'
import enterPressesProbeSuite from './widgets/common/enter-presses.probe.spec.js'
import wholeChoicesProbeSuite from './widgets/common/whole-choices.probe.spec.js'
import textRowProbeSuite from './widgets/common/text-row.probe.spec.js'
import newActionFocusProbeSuite from './widgets/editor/new-action-focus.probe.spec.js'
import personPictureProbeSuite from './widgets/editor/person-picture.probe.spec.js'
import picturePickerProbeSuite from './widgets/editor/picture-picker.probe.spec.js'
import pictureWordsSuite from './widgets/editor/picture-words.gjs.spec.js'
import thingKeepsAllProbeSuite from './widgets/editor/thing-keeps-all.probe.spec.js'
import itemRowNewProbeSuite from './widgets/editor/item-row-new.probe.spec.js'
import teleportRowProbeSuite from './widgets/editor/teleport-row.probe.spec.js'
import thingsPaletteProbeSuite from './widgets/editor/things-palette.probe.spec.js'
import triggerWhenProbeSuite from './widgets/editor/trigger-when.probe.spec.js'
import zoneDialogProbeSuite from './widgets/editor/zone-dialog.probe.spec.js'
import brushFinderProbeSuite from './widgets/editor/brush-finder.probe.spec.js'
import animationPickerRowProbeSuite from './widgets/editor/animation-picker-row.probe.spec.js'
import sheetZoomProbeSuite from './widgets/editor/sheet-zoom.probe.spec.js'
import tileReachProbeSuite from './widgets/editor/tile-reach.probe.spec.js'
import touchSeenSuite from './widgets/engine/touch-seen.spec.js'
import stageBesideScreenProbeSuite from './widgets/engine/stage-beside-screen.probe.spec.js'
import engineHandSuite from './widgets/engine/engine-hand.gjs.spec.js'
import discardProbeSuite from './utils/discard.probe.spec.js'
import lastFocusProbeSuite from './utils/last-focus.probe.spec.js'
import rowsLetGoProbeSuite from './utils/rows-let-go.probe.spec.js'
import releaseGesturesProbeSuite from './utils/release-gestures.probe.spec.js'
import revealWordsProbeSuite from './utils/reveal-words.probe.spec.js'
import swipePastFieldsProbeSuite from './utils/swipe-past-fields.probe.spec.js'
import inputKindSuite from './utils/input-kind.gjs.spec.js'
import keyRepeatSuite from './utils/key-repeat.gjs.spec.js'
import lastFolderSuite from './utils/last-folder.gjs.spec.js'
import signalScopeSuite from './utils/signal-scope.spec.js'

// Each part is a process of its own on a screen of its own
// (`scripts/run-display-tests.mjs`): all of them in one take
// minutes on a busy machine. No suite may count on what another one left behind.
// Move suites when one part gets much slower.
const PARTS = {
  editor: {
    atlasCanvasProbeSuite,
    brushBadgeProbeSuite,
    depthGlyphProbeSuite,
    firstStepsCardProbeSuite,
    mapDetailProbeSuite,
    mapPreviewFilesSuite,
    mapPreviewProbeSuite,
    mapSelectionBarProbeSuite,
    rosterChipProbeSuite,
    mapSwitcherProbeSuite,
    phoneChromeProbeSuite,
    brushFinderProbeSuite,
    animationPickerRowProbeSuite,
    sheetZoomProbeSuite,
    tileReachProbeSuite,
    runFocusProbeSuite,
    mapKeysProbeSuite,
    tilePaletteProbeSuite,
    withoutAMouseProbeSuite,
    sceneEditorEngineProbeSuite,
    terrainDefineDialogProbeSuite,
    tileInspectorProbeSuite,
    toastClearanceProbeSuite,
    personPictureProbeSuite,
    pictureRowProbeSuite,
    stateCardProbeSuite,
    picturePickerProbeSuite,
    pictureWordsSuite,
    thingsPaletteProbeSuite,
    zoneDialogProbeSuite,
  },
  widgets: {
    ownIconsProbeSuite,
    discardProbeSuite,
    lastFocusProbeSuite,
    rowsLetGoProbeSuite,
    releaseGesturesProbeSuite,
    revealWordsProbeSuite,
    swipePastFieldsProbeSuite,
    barsStepBackProbeSuite,
    coachMarksProbeSuite,
    componentRowsProbeSuite,
    conditionRowsProbeSuite,
    gdkSpritePaintableSuite,
    dialogsProbeSuite,
    picturePageProbeSuite,
    earlierBesideProbeSuite,
    movesButtonProbeSuite,
    proposalBesideProbeSuite,
    numberRowProbeSuite,
    enterPressesProbeSuite,
    textRowProbeSuite,
    wholeChoicesProbeSuite,
    projectFieldProbeSuite,
    rightInspectorProbeSuite,
    actionDirectionMatrixProbeSuite,
    addAnimationDialogProbeSuite,
    drawingSizeRowProbeSuite,
    spriteSetImportDialogProbeSuite,
    sequenceStripProbeSuite,
    choicesProbeSuite,
    eventActionFocusProbeSuite,
    removalFocusProbeSuite,
    followBannerProbeSuite,
    actionSearchSuite,
    moodPickerProbeSuite,
    shopStockProbeSuite,
    newActionFocusProbeSuite,
    routineVisitProbeSuite,
    showSignProbeSuite,
    thingKeepsAllProbeSuite,
    itemRowNewProbeSuite,
    teleportRowProbeSuite,
    triggerWhenProbeSuite,
    touchSeenSuite,
    engineHandSuite,
    signalScopeSuite,
    inputKindSuite,
    keyRepeatSuite,
    lastFolderSuite,
  },
  // A map in a window: a screen with GL, and alone, because the canvas sets the clock of its process anew.
  gl: {
    stageBesideScreenProbeSuite,
  },
}

// Unset, every part runs in this one process.
const part = GLib.getenv('PIXELRPG_TEST_PART')
if (part && !Object.hasOwn(PARTS, part)) throw new Error(`no test part "${part}"`)
run(part ? PARTS[part as keyof typeof PARTS] : Object.assign({}, ...Object.values(PARTS)))
