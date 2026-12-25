// MUST stay the first import — read the module's comment.
import '@pixelrpg/engine/node-test-globals'
// NOTE: HAND-MAINTAINED, like `test.mts` — and GJS-ONLY. The suites here
// build real widgets, so they run on a workstation and, in CI, under
// `scripts/with-display.sh`; without a display they skip (counted as ignored).
import { run } from '@gjsify/unit'

import newMapPaintingSuite from './services/new-map-painting.gjs.spec.js'
import actionAskerSuite from './services/action-asker.gjs.spec.js'
import animationChangesSuite from './services/animation-changes.gjs.spec.js'
import drawingsCrossSuite from './services/drawings-cross.gjs.spec.js'
import arrivalFlowSuite from './services/arrival-flow.gjs.spec.js'
import allGamesSuite from './services/all-games.gjs.spec.js'
import gameShelfSuite from './services/game-shelf.gjs.spec.js'
import joinControllerSuite from './services/join-controller.gjs.spec.js'
import mapPlacesSuite from './services/map-places.gjs.spec.js'
import nameAskerSuite from './services/name-asker.gjs.spec.js'
import newThingPicturesSuite from './services/new-thing-pictures.gjs.spec.js'
import checkupListSuite from './widgets/game/checkup-list.gjs.spec.js'
import collabIdentitySuite from './services/collab-identity.gjs.spec.js'
import starterNamesSuite from './services/starter-names.probe.spec.js'
import ownCopySuite from './services/own-copy.gjs.spec.js'
import pieceWordsSuite from './services/piece-words.gjs.spec.js'
import projectLifecycleSuite from './services/project-lifecycle.gjs.spec.js'
import sessionCoordinatorSuite from './services/session-coordinator.gjs.spec.js'
import sessionSentencesSuite from './services/session-sentences.gjs.spec.js'
import applicationWindowProbeSuite from './widgets/application-window.probe.spec.js'
import castDetailSuite from './widgets/cast/cast-detail.gjs.spec.js'
import longNameProbeSuite from './widgets/cast/long-name.probe.spec.js'
import rosterTapProbeSuite from './widgets/cast/roster-tap.probe.spec.js'
import largePictureProbeSuite from './widgets/large-picture.probe.spec.js'
import choicesFollowSuite from './services/choices-follow.gjs.spec.js'
import coverKeySuite from './widgets/game/cover-key.gjs.spec.js'
import gameViewProbeSuite from './widgets/game-view.probe.spec.js'
import heartsEmptyRowProbeSuite from './widgets/game/hearts-empty-row.probe.spec.js'
import keptRowsProbeSuite from './widgets/game/kept-rows.probe.spec.js'
import lookScreenProbeSuite from './widgets/game/look-screen.probe.spec.js'
import lookSectionProbeSuite from './widgets/game/look-section.probe.spec.js'
import playerOptionsRowProbeSuite from './widgets/game/player-options-row.probe.spec.js'
import itemDialogProbeSuite from './widgets/game/item-dialog.probe.spec.js'
import routineDialogProbeSuite from './widgets/game/routine-dialog.probe.spec.js'
import ruleUsageSuite from './widgets/game/rule-usage.spec.js'
import tasksPageProbeSuite from './widgets/game/tasks-page.probe.spec.js'
import textsPageProbeSuite from './widgets/game/texts-page.probe.spec.js'
import mapSizeDialogSuite from './widgets/world/map-size-dialog.gjs.spec.js'
import addGraphicsDialogProbeSuite from './widgets/tiles/add-graphics-dialog.probe.spec.js'
import newThingDialogProbeSuite from './widgets/objects/new-thing-dialog.probe.spec.js'
import firstStepsHelpSuite from './widgets/scene-editor/first-steps-help.gjs.spec.js'
import objectDescriptorsSuite from './widgets/scene-editor/object-descriptors.gjs.spec.js'
import recentProjectRowSuite from './widgets/recent-project-row.gjs.spec.js'
import preferencesDialogProbeSuite from './widgets/preferences-dialog.probe.spec.js'
import sceneEditorTierProbeSuite from './widgets/scene-editor-tier.probe.spec.js'
import typingTogetherProbeSuite from './widgets/typing-together.probe.spec.js'
import zonesPageProbeSuite from './widgets/zones-page.probe.spec.js'
import rowContextMenuProbeSuite from './widgets/row-context-menu.probe.spec.js'
import scrollToTopProbeSuite from './widgets/scroll-to-top.probe.spec.js'
import welcomeViewProbeSuite from './widgets/welcome-view.probe.spec.js'
import windowShortcutsProbeSuite from './widgets/window-shortcuts.probe.spec.js'
import mapSidebarProbeSuite from './widgets/world/map-sidebar.probe.spec.js'

run({
  newMapPaintingSuite,
  actionAskerSuite,
  animationChangesSuite,
  drawingsCrossSuite,
  arrivalFlowSuite,
  choicesFollowSuite,
  coverKeySuite,
  allGamesSuite,
  gameShelfSuite,
  joinControllerSuite,
  mapPlacesSuite,
  nameAskerSuite,
  newThingPicturesSuite,
  checkupListSuite,
  collabIdentitySuite,
  starterNamesSuite,
  ownCopySuite,
  pieceWordsSuite,
  projectLifecycleSuite,
  sessionCoordinatorSuite,
  sessionSentencesSuite,
  applicationWindowProbeSuite,
  gameViewProbeSuite,
  castDetailSuite,
  longNameProbeSuite,
  rosterTapProbeSuite,
  largePictureProbeSuite,
  heartsEmptyRowProbeSuite,
  keptRowsProbeSuite,
  lookScreenProbeSuite,
  lookSectionProbeSuite,
  playerOptionsRowProbeSuite,
  itemDialogProbeSuite,
  routineDialogProbeSuite,
  ruleUsageSuite,
  tasksPageProbeSuite,
  textsPageProbeSuite,
  mapSizeDialogSuite,
  addGraphicsDialogProbeSuite,
  newThingDialogProbeSuite,
  firstStepsHelpSuite,
  rowContextMenuProbeSuite,
  scrollToTopProbeSuite,
  welcomeViewProbeSuite,
  windowShortcutsProbeSuite,
  mapSidebarProbeSuite,
  objectDescriptorsSuite,
  recentProjectRowSuite,
  preferencesDialogProbeSuite,
  sceneEditorTierProbeSuite,
  zonesPageProbeSuite,
  typingTogetherProbeSuite,
})
