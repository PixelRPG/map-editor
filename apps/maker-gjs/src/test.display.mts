// MUST stay the first import — read the module's comment.
import '@pixelrpg/engine/node-test-globals'
// NOTE: HAND-MAINTAINED, like `test.mts` — and GJS-ONLY. The suites here
// build real widgets, so they run on a workstation and, in CI, under
// `gtk4-broadwayd`; without a display they skip (counted as ignored).
import { run } from '@gjsify/unit'

import newMapPaintingSuite from './services/new-map-painting.gjs.spec.js'
import actionAskerSuite from './services/action-asker.gjs.spec.js'
import arrivalFlowSuite from './services/arrival-flow.gjs.spec.js'
import gameShelfSuite from './services/game-shelf.gjs.spec.js'
import newThingPicturesSuite from './services/new-thing-pictures.gjs.spec.js'
import ownCopySuite from './services/own-copy.gjs.spec.js'
import projectLifecycleSuite from './services/project-lifecycle.gjs.spec.js'
import applicationWindowProbeSuite from './widgets/application-window.probe.spec.js'
import coverKeySuite from './widgets/game/cover-key.gjs.spec.js'
import gameViewProbeSuite from './widgets/game-view.probe.spec.js'
import heartsEmptyRowProbeSuite from './widgets/game/hearts-empty-row.probe.spec.js'
import lookScreenProbeSuite from './widgets/game/look-screen.probe.spec.js'
import lookSectionProbeSuite from './widgets/game/look-section.probe.spec.js'
import playerOptionsRowProbeSuite from './widgets/game/player-options-row.probe.spec.js'
import itemDialogProbeSuite from './widgets/game/item-dialog.probe.spec.js'
import routineDialogProbeSuite from './widgets/game/routine-dialog.probe.spec.js'
import ruleUsageSuite from './widgets/game/rule-usage.spec.js'
import tasksPageProbeSuite from './widgets/game/tasks-page.probe.spec.js'
import textsPageProbeSuite from './widgets/game/texts-page.probe.spec.js'
import newThingDialogProbeSuite from './widgets/objects/new-thing-dialog.probe.spec.js'
import firstStepsHelpSuite from './widgets/scene-editor/first-steps-help.gjs.spec.js'
import sceneEditorTierProbeSuite from './widgets/scene-editor-tier.probe.spec.js'
import zonesPageProbeSuite from './widgets/zones-page.probe.spec.js'
import scrollToTopProbeSuite from './widgets/scroll-to-top.probe.spec.js'
import welcomeViewProbeSuite from './widgets/welcome-view.probe.spec.js'
import windowShortcutsProbeSuite from './widgets/window-shortcuts.probe.spec.js'

run({
  newMapPaintingSuite,
  actionAskerSuite,
  arrivalFlowSuite,
  coverKeySuite,
  gameShelfSuite,
  newThingPicturesSuite,
  ownCopySuite,
  projectLifecycleSuite,
  applicationWindowProbeSuite,
  gameViewProbeSuite,
  heartsEmptyRowProbeSuite,
  lookScreenProbeSuite,
  lookSectionProbeSuite,
  playerOptionsRowProbeSuite,
  itemDialogProbeSuite,
  routineDialogProbeSuite,
  ruleUsageSuite,
  tasksPageProbeSuite,
  textsPageProbeSuite,
  newThingDialogProbeSuite,
  firstStepsHelpSuite,
  scrollToTopProbeSuite,
  welcomeViewProbeSuite,
  windowShortcutsProbeSuite,
  sceneEditorTierProbeSuite,
  zonesPageProbeSuite,
})
