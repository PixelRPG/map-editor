// MUST stay the first import — read the module's comment.
import '@pixelrpg/engine/node-test-globals'
import '@pixelrpg/engine/needs-test-home'
// NOTE: HAND-MAINTAINED, like `test.mts` — and GJS-ONLY. The suites here
// build real widgets, so they run on a workstation and, in CI, under
// `scripts/with-display.sh`; without a display they skip (counted as ignored).
import GLib from '@girs/glib-2.0'
import { run } from '@gjsify/unit'

import applicationSuite from './application.gjs.spec.js'
import buildSuite from './assistant/building/build.gjs.spec.js'
import buildThingsSuite from './assistant/building/build-things.gjs.spec.js'
import fightingSuite from './assistant/building/fighting.gjs.spec.js'
import roundsSuite from './assistant/building/rounds.gjs.spec.js'
import carryingSuite from './assistant/building/carrying.gjs.spec.js'
import buildMapAirSuite from './assistant/building/map-air.gjs.spec.js'
import doorLocksSuite from './assistant/building/door-locks.gjs.spec.js'
import buildMapsSuite from './assistant/building/maps.gjs.spec.js'
import whoPlaysSuite from './assistant/building/who-plays.gjs.spec.js'
import newMapToldSuite from './assistant/building/new-map-told.gjs.spec.js'
import wholeMapsSuite from './assistant/building/whole-maps.gjs.spec.js'
import beginningSuite from './assistant/building/beginning.gjs.spec.js'
import groundsSuite from './assistant/building/grounds.gjs.spec.js'
import paintSuite from './assistant/building/paint.gjs.spec.js'
import pictureMovesSuite from './assistant/building/picture-moves.gjs.spec.js'
import paintHousesSuite from './assistant/building/paint-houses.gjs.spec.js'
import checkSuite from './assistant/check.gjs.spec.js'
import drawingToolsSuite from './assistant/drawing-tools.gjs.spec.js'
import gameOnDiskSuite from './assistant/game-on-disk.gjs.spec.js'
import gameHoldsSuite from './services/game-holds.gjs.spec.js'
import keepGrowingSuite from './assistant/keep-growing.gjs.spec.js'
import keepInsteadSuite from './assistant/keep-instead.gjs.spec.js'
import proposeSuite from './assistant/propose.gjs.spec.js'
import morePicturesSuite from './assistant/more-pictures.gjs.spec.js'
import lookAtGameSuite from './assistant/look-at-game.gjs.spec.js'
import lookAtPlaceSuite from './assistant/look-at-place.gjs.spec.js'
import seenInWordsSuite from './assistant/seen-in-words.gjs.spec.js'
import playSuite from './assistant/play.gjs.spec.js'
import oldFirstHeroSuite from './services/old-first-hero.gjs.spec.js'
import oldGamesSuite from './services/old-games.gjs.spec.js'
import newMapPaintingSuite from './services/new-map-painting.gjs.spec.js'
import actionAskerSuite from './services/action-asker.gjs.spec.js'
import animationChangesSuite from './services/animation-changes.gjs.spec.js'
import drawingsCrossSuite from './services/drawings-cross.gjs.spec.js'
import borrowedPicturesSuite from './services/borrowed-pictures.gjs.spec.js'
import movesInGameSuite from './services/moves-in-game.gjs.spec.js'
import pictureEditsSuite from './services/picture-edits.gjs.spec.js'
import housesStaySuite from './widgets/houses-stay.gjs.spec.js'
import buildingsOfSheetsSuite from './widgets/buildings-of-sheets.gjs.spec.js'
import arrivalFlowSuite from './services/arrival-flow.gjs.spec.js'
import allGamesSuite from './services/all-games.gjs.spec.js'
import gameShelfSuite from './services/game-shelf.gjs.spec.js'
import joinControllerSuite from './services/join-controller.gjs.spec.js'
import collabPresenceSuite from './services/collab-presence-controller.gjs.spec.js'
import mapMessagesProbeSuite from './services/map-messages.probe.spec.js'
import toastFocusSuite from './services/toast-focus.gjs.spec.js'
import mapPlacesSuite from './services/map-places.gjs.spec.js'
import nameAskerSuite from './services/name-asker.gjs.spec.js'
import runNamesSuite from './services/run-names.gjs.spec.js'
import playOnQuestionSuite from './widgets/play-on-question.gjs.spec.js'
import pictureUseWordsSuite from './services/picture-use-words.gjs.spec.js'
import runGuestSentencesSuite from './services/run-guest-sentences.gjs.spec.js'
import guestViewSuite from './widgets/guest-view.gjs.spec.js'
import newThingPicturesSuite from './services/new-thing-pictures.gjs.spec.js'
import findDialogProbeSuite from './widgets/find/find-dialog.probe.spec.js'
import checkupWordsSuite from './widgets/game/checkup-words.gjs.spec.js'
import collabIdentitySuite from './services/collab-identity.gjs.spec.js'
import starterNamesSuite from './services/starter-names.probe.spec.js'
import ownCopySuite from './services/own-copy.gjs.spec.js'
import pieceWordsSuite from './services/piece-words.gjs.spec.js'
import buildingInRunSuite from './services/building-in-run.gjs.spec.js'
import leftOverFilesSuite from './services/left-over-files.gjs.spec.js'
import deletedPartsDiskSuite from './services/deleted-parts.disk.gjs.spec.js'
import earlierDaysSuite from './services/earlier-days.gjs.spec.js'
import earlierPicturesSuite from './services/earlier-pictures.gjs.spec.js'
import keptGamesSuite from './services/kept-games.gjs.spec.js'
import unfinishedDrawingSuite from './services/unfinished-drawing.gjs.spec.js'
import projectLifecycleSuite from './services/project-lifecycle.gjs.spec.js'
import sessionCoordinatorSuite from './services/session-coordinator.gjs.spec.js'
import sessionSentencesSuite from './services/session-sentences.gjs.spec.js'
import friendsMapsSuite from './services/friends-maps.gjs.spec.js'
import mapListsSuite from './services/map-lists.gjs.spec.js'
import mapBehindSuite from './services/map-behind.gjs.spec.js'
import mapSettingsSuite from './services/map-settings.gjs.spec.js'
import mapVerbsSuite from './services/map-verbs.gjs.spec.js'
import doorVerbsSuite from './services/door-verbs.gjs.spec.js'
import friendsInRunSuite from './services/friends-in-run.gjs.spec.js'
import ownRunSuite from './services/own-run.gjs.spec.js'
import mapThingsSuite from './services/map-things.gjs.spec.js'
import doorsOfGameSuite from './services/doors-of-game.gjs.spec.js'
import handOnMapSuite from './services/hand-on-map.gjs.spec.js'
import waysSuite from './services/ways.gjs.spec.js'
import newThingsSuite from './services/new-things.gjs.spec.js'
import thingReportsSuite from './services/thing-reports.gjs.spec.js'
import plainReportsSuite from './services/plain-reports.gjs.spec.js'
import placesOfPeopleSuite from './services/places-of-people.gjs.spec.js'
import proposalLineSuite from './services/proposal-line.gjs.spec.js'
import storeNoticesSuite from './services/store-notices.gjs.spec.js'
import twoAtRandomSuite from './services/two-at-random.gjs.spec.js'
import applicationWindowProbeSuite from './widgets/application-window.probe.spec.js'
import castDetailSuite from './widgets/cast/cast-detail.gjs.spec.js'
import longNameProbeSuite from './widgets/cast/long-name.probe.spec.js'
import rosterTapProbeSuite from './widgets/cast/roster-tap.probe.spec.js'
import handAndHeadProbeSuite from './widgets/cast/hand-and-head.probe.spec.js'
import largePictureProbeSuite from './widgets/large-picture.probe.spec.js'
import partRemovalSuite from './services/part-removal.gjs.spec.js'
import manyAtOnceSuite from './services/many-at-once.gjs.spec.js'
import choicesFollowSuite from './services/choices-follow.gjs.spec.js'
import coverKeySuite from './widgets/game/cover-key.gjs.spec.js'
import gameForSeveralProbeSuite from './widgets/game-for-several.probe.spec.js'
import gameControllerSuite from './services/game-controller.gjs.spec.js'
import gameViewProbeSuite from './widgets/game-view.probe.spec.js'
import playersRowProbeSuite from './widgets/game/players-row.probe.spec.js'
import moreHeroesRowsProbeSuite from './widgets/game/more-heroes-rows.probe.spec.js'
import heartsEmptyRowProbeSuite from './widgets/game/hearts-empty-row.probe.spec.js'
import keptRowsProbeSuite from './widgets/game/kept-rows.probe.spec.js'
import lookScreenProbeSuite from './widgets/game/look-screen.probe.spec.js'
import lookSectionProbeSuite from './widgets/game/look-section.probe.spec.js'
import playerOptionsRowProbeSuite from './widgets/game/player-options-row.probe.spec.js'
import itemDialogProbeSuite from './widgets/game/item-dialog.probe.spec.js'
import routineDialogProbeSuite from './widgets/game/routine-dialog.probe.spec.js'
import ruleUsageSuite from './widgets/game/rule-usage.spec.js'
import ownSoundsProbeSuite from './widgets/own-sounds.probe.spec.js'
import tasksPageProbeSuite from './widgets/game/tasks-page.probe.spec.js'
import textsPageProbeSuite from './widgets/game/texts-page.probe.spec.js'
import mapSizeDialogSuite from './widgets/world/map-size-dialog.gjs.spec.js'
import addGraphicsDialogProbeSuite from './widgets/tiles/add-graphics-dialog.probe.spec.js'
import newThingDialogProbeSuite from './widgets/objects/new-thing-dialog.probe.spec.js'
import firstStepsHelpSuite from './widgets/scene-editor/first-steps-help.gjs.spec.js'
import mapTipsSuite from './widgets/scene-editor/map-tips.gjs.spec.js'
import brushHandSuite from './widgets/scene-editor/brush-hand.gjs.spec.js'
import memoryWriterSuite from './widgets/scene-editor/memory-writer.gjs.spec.js'
import liveRefreshSuite from './services/live-refresh.gjs.spec.js'
import windowToastsSuite from './widgets/window-toasts.gjs.spec.js'
import objectDescriptorsSuite from './widgets/scene-editor/object-descriptors.gjs.spec.js'
import recentProjectRowSuite from './widgets/recent-project-row.gjs.spec.js'
import preferencesDialogProbeSuite from './widgets/preferences-dialog.probe.spec.js'
import sceneEditorTierProbeSuite from './widgets/scene-editor-tier.probe.spec.js'
import togetherDialogProbeSuite from './widgets/together-dialog.probe.spec.js'
import typingPlaceProbeSuite from './widgets/typing-place.probe.spec.js'
import typingTogetherProbeSuite from './widgets/typing-together.probe.spec.js'
import zonesPageProbeSuite from './widgets/zones-page.probe.spec.js'
import rowContextMenuProbeSuite from './widgets/row-context-menu.probe.spec.js'
import scrollToTopProbeSuite from './widgets/scroll-to-top.probe.spec.js'
import tileWordsProbeSuite from './widgets/tile-words.probe.spec.js'
import pieceMarkingProbeSuite from './widgets/tiles/piece-marking.probe.spec.js'
import welcomeViewProbeSuite from './widgets/welcome-view.probe.spec.js'
import largeGameProbeSuite from './widgets/large-game.probe.spec.js'
import largeTextInGermanSuite from './widgets/large-text-de.probe.spec.js'
import largeTextInEnglishSuite from './widgets/large-text-en.probe.spec.js'
import onItsSideInGermanSuite from './widgets/phone-on-its-side-de.probe.spec.js'
import onItsSideInEnglishSuite from './widgets/phone-on-its-side-en.probe.spec.js'
import goToProbeSuite from './widgets/go-to.probe.spec.js'
import mapKeepsItsPlaceProbeSuite from './widgets/map-keeps-its-place.probe.spec.js'
import buildAloneProbeSuite from './widgets/build-alone.probe.spec.js'
import pagesOverTheMapProbeSuite from './widgets/pages-over-the-map.probe.spec.js'
import orderOfARunProbeSuite from './widgets/order-of-a-run.probe.spec.js'
import stopKeepsThePlaceProbeSuite from './widgets/stop-keeps-the-place.probe.spec.js'
import zoomIntoTheMapProbeSuite from './widgets/zoom-into-the-map.probe.spec.js'
import namesProbeSuite from './widgets/names.probe.spec.js'
import earlierDaysProbeSuite from './widgets/earlier-days.probe.spec.js'
import carriedThingsProbeSuite from './widgets/carried-things.probe.spec.js'
import deletedPartsProbeSuite from './widgets/deleted-parts.probe.spec.js'
import drawFigureProbeSuite from './widgets/draw-figure.probe.spec.js'
import drawNewFigureProbeSuite from './widgets/draw-new-figure.probe.spec.js'
import drawNewThingProbeSuite from './widgets/draw-new-thing.probe.spec.js'
import friendsAtPictureProbeSuite from './widgets/friends-at-picture.probe.spec.js'
import earlierPicturesProbeSuite from './widgets/earlier-pictures.probe.spec.js'
import proposalProbeSuite from './widgets/proposal.probe.spec.js'
import newFigureDialogProbeSuite from './widgets/cast/new-figure-dialog.probe.spec.js'
import newThingPlaceProbeSuite from './widgets/new-thing-place.probe.spec.js'
import keyboardPlaceProbeSuite from './widgets/keyboard-place.probe.spec.js'
import twoPanesProbeSuite from './widgets/two-panes.probe.spec.js'
import windowShortcutsProbeSuite from './widgets/window-shortcuts.probe.spec.js'
import libraryPagesProbeSuite from './widgets/library-pages.probe.spec.js'
import listHeadProbeSuite from './widgets/list-head.probe.spec.js'
import chooseSeveralProbeSuite from './widgets/choose-several.probe.spec.js'
import drawPictureProbeSuite from './widgets/draw-picture.probe.spec.js'
import newMapProbeSuite from './widgets/world/new-map.probe.spec.js'
import mapSidebarProbeSuite from './widgets/world/map-sidebar.probe.spec.js'

// Each part is a process of its own on a screen of its own
// (`scripts/run-display-tests.mjs`): all of them in one take
// minutes on a busy machine. No suite may count on what another one left behind.
// Move suites when one part gets much slower; the slowest is first, or it runs alone at the end.
const PARTS = {
  // Each in a language of its own, so in a process of its own.
  largeTextInGerman: { largeTextInGermanSuite },
  largeTextInEnglish: { largeTextInEnglishSuite },
  onItsSideInGerman: { onItsSideInGermanSuite },
  onItsSideInEnglish: { onItsSideInEnglishSuite },
  // What the assistant does to a game, tool by tool.
  assistantBuilds: { wholeMapsSuite, newMapToldSuite, buildThingsSuite, carryingSuite, buildMapsSuite, doorLocksSuite },
  assistantPaints: {
    paintSuite,
    pictureMovesSuite,
    paintHousesSuite,
    groundsSuite,
    buildSuite,
    buildMapAirSuite,
    fightingSuite,
    roundsSuite,
    playSuite,
    seenInWordsSuite,
    lookAtPlaceSuite,
  },
  names: { namesProbeSuite, deletedPartsProbeSuite, earlierDaysProbeSuite },
  drawing: {
    drawPictureProbeSuite,
    drawFigureProbeSuite,
    drawNewFigureProbeSuite,
    drawNewThingProbeSuite,
    newFigureDialogProbeSuite,
    earlierPicturesProbeSuite,
    friendsAtPictureProbeSuite,
    proposalProbeSuite,
  },
  newParts: { goToProbeSuite, newThingPlaceProbeSuite, carriedThingsProbeSuite },
  window: { applicationSuite, applicationWindowProbeSuite },
  // Not behind the suites of `window`: after them a whole game took five times as long to open.
  wholeGame: {
    libraryPagesProbeSuite,
    largeGameProbeSuite,
    listHeadProbeSuite,
    chooseSeveralProbeSuite,
    findDialogProbeSuite,
    scrollToTopProbeSuite,
    windowShortcutsProbeSuite,
    keyboardPlaceProbeSuite,
    typingPlaceProbeSuite,
    twoPanesProbeSuite,
  },
  atRandom: { twoAtRandomSuite },
  together: {
    joinControllerSuite,
    collabPresenceSuite,
    collabIdentitySuite,
    sessionCoordinatorSuite,
    sessionSentencesSuite,
    friendsMapsSuite,
    mapListsSuite,
    mapBehindSuite,
    mapSettingsSuite,
    mapVerbsSuite,
    doorVerbsSuite,
    friendsInRunSuite,
    ownRunSuite,
    mapThingsSuite,
    doorsOfGameSuite,
    placesOfPeopleSuite,
    handOnMapSuite,
    waysSuite,
    newThingsSuite,
    plainReportsSuite,
    thingReportsSuite,
    storeNoticesSuite,
    togetherDialogProbeSuite,
    typingTogetherProbeSuite,
  },
  game: {
    coverKeySuite,
    checkupWordsSuite,
    gameForSeveralProbeSuite,
    gameControllerSuite,
    gameViewProbeSuite,
    castDetailSuite,
    longNameProbeSuite,
    rosterTapProbeSuite,
    handAndHeadProbeSuite,
    largePictureProbeSuite,
    heartsEmptyRowProbeSuite,
    playersRowProbeSuite,
    moreHeroesRowsProbeSuite,
    keptRowsProbeSuite,
    lookScreenProbeSuite,
    lookSectionProbeSuite,
    playerOptionsRowProbeSuite,
    itemDialogProbeSuite,
    routineDialogProbeSuite,
    ruleUsageSuite,
    tasksPageProbeSuite,
    ownSoundsProbeSuite,
    textsPageProbeSuite,
  },
  editor: {
    pictureUseWordsSuite,
    newMapPaintingSuite,
    oldFirstHeroSuite,
    oldGamesSuite,
    actionAskerSuite,
    animationChangesSuite,
    drawingsCrossSuite,
    checkSuite,
    drawingToolsSuite,
    keepInsteadSuite,
    keepGrowingSuite,
    proposeSuite,
    proposalLineSuite,
    morePicturesSuite,
    gameOnDiskSuite,
    gameHoldsSuite,
    borrowedPicturesSuite,
    pictureEditsSuite,
    movesInGameSuite,
    housesStaySuite,
    buildingsOfSheetsSuite,
    beginningSuite,
    whoPlaysSuite,
    lookAtGameSuite,
    arrivalFlowSuite,
    partRemovalSuite,
    manyAtOnceSuite,
    choicesFollowSuite,
    allGamesSuite,
    gameShelfSuite,
    mapMessagesProbeSuite,
    toastFocusSuite,
    mapPlacesSuite,
    nameAskerSuite,
    runNamesSuite,
    playOnQuestionSuite,
    runGuestSentencesSuite,
    guestViewSuite,
    newThingPicturesSuite,
    starterNamesSuite,
    ownCopySuite,
    pieceWordsSuite,
    buildingInRunSuite,
    leftOverFilesSuite,
    deletedPartsDiskSuite,
    earlierDaysSuite,
    earlierPicturesSuite,
    keptGamesSuite,
    unfinishedDrawingSuite,
    projectLifecycleSuite,
    mapSizeDialogSuite,
    addGraphicsDialogProbeSuite,
    newThingDialogProbeSuite,
    firstStepsHelpSuite,
    mapTipsSuite,
    brushHandSuite,
    memoryWriterSuite,
    windowToastsSuite,
    liveRefreshSuite,
    rowContextMenuProbeSuite,
    tileWordsProbeSuite,
    pieceMarkingProbeSuite,
    welcomeViewProbeSuite,
    mapSidebarProbeSuite,
    newMapProbeSuite,
    objectDescriptorsSuite,
    recentProjectRowSuite,
    preferencesDialogProbeSuite,
    sceneEditorTierProbeSuite,
    zonesPageProbeSuite,
  },
  // A game that is really played: a screen with GL (`scripts/with-display.sh`).
  gl: {
    buildAloneProbeSuite,
    mapKeepsItsPlaceProbeSuite,
    orderOfARunProbeSuite,
    pagesOverTheMapProbeSuite,
    stopKeepsThePlaceProbeSuite,
    zoomIntoTheMapProbeSuite,
  },
}

// Unset, every part runs in this one process.
const part = GLib.getenv('PIXELRPG_TEST_PART')
if (part && !Object.hasOwn(PARTS, part)) throw new Error(`no test part "${part}"`)
run(part ? PARTS[part as keyof typeof PARTS] : Object.assign({}, ...Object.values(PARTS)))
