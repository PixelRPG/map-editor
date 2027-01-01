// MUST stay the first import — read the module's comment.
import '@pixelrpg/engine/node-test-globals'
import '@pixelrpg/engine/needs-test-home'
import { run } from '@gjsify/unit'
// NOTE: this entry is HAND-MAINTAINED — only the suites imported here AND
// listed in `PARTS` run (`check:specs` holds that).
//
// The parts run as separate processes side by side
// (`scripts/run-test-parts.mjs`): the whole suite in one
// takes minutes under GJS on a busy machine. They take about the same time
// each; move suites when one gets much slower than the others.
import mapAskSuite from './widgets/scene-editor/map-ask.model.spec.js'
import panelMemorySuite from './widgets/scene-editor/panel-memory.spec.js'
import appFilesSuite from './app-files.spec.js'
import conditionWordsSuite from './assistant/condition-words.spec.js'
import callsFileSuite from './assistant/calls-file.spec.js'
import startOptionsSuite from './assistant/start-options.spec.js'
import notThereAtFirstSuite from './assistant/building/not-there-at-first.spec.js'
import readyToPlaySuite from './assistant/building/ready-to-play.spec.js'
import takenBackSuite from './assistant/building/taken-back.spec.js'
import systemsTakenBackSuite from './assistant/building/systems-taken-back.spec.js'
import talkRowsSuite from './assistant/building/talk-rows.spec.js'
import writtenMapSuite from './assistant/building/written-map.spec.js'
import sharedTilesSuite from './assistant/shared-tiles.spec.js'
import buildingColoursSuite from './assistant/building/building-colours.spec.js'
import growsLooksSuite from './assistant/grows-looks.spec.js'
import growsSuite from './assistant/grows.spec.js'
import accelsSuite from './actions/accels.spec.js'
import actionRegistrySuite from './actions/action-registry.spec.js'
import playtestActionsSuite from './actions/playtest-actions.gjs.spec.js'
import peopleAskedForSuite from './services/people-asked-for.spec.js'
import answersAskedForSuite from './services/answers-asked-for.spec.js'
import thingsStepsNeedSuite from './services/things-steps-need.spec.js'
import findInGameSuite from './services/find-in-game.model.spec.js'
import tellApartSuite from './services/tell-apart.spec.js'
import findReturnSuite from './services/find-return.spec.js'
import playFromStartSuite from './services/play-from-start.spec.js'
import zoomActionsSuite from './actions/zoom-actions.gjs.spec.js'
import windowActionsSuite from './actions/window-actions.gjs.spec.js'
import instanceIdSuite from './instance-id.spec.js'
import assistantPausePolicySuite from './services/assistant-pause-policy.spec.js'
import atlasCameraStoreSuite from './services/atlas-camera-store.spec.js'
import recentBrushesStoreSuite from './services/recent-brushes-store.spec.js'
import firstStepsSuite from './services/first-steps.spec.js'
import newDoorQuestionSuite from './services/new-door-question.spec.js'
import newThingInHandSuite from './services/new-thing-in-hand.spec.js'
import deletedPartsSuite from './services/deleted-parts.spec.js'
import newFigureSuite from './services/new-figure.spec.js'
import gameNameQuestionSuite from './services/game-name-question.spec.js'
import groundOnWaterSuite from './services/ground-on-water.spec.js'
import oldNameInWordsSuite from './services/old-name-in-words.spec.js'
import waterHintSuite from './services/water-hint.spec.js'
import placeOnMapSuite from './services/place-on-map.spec.js'
import mapPlacesStoreSuite from './services/map-places-store.spec.js'
import assistantStateServiceSuite from './services/assistant-state.service.spec.js'
import liveStateServiceSuite from './services/live-state.service.spec.js'
import backOrderSuite from './services/back-order.spec.js'
import brushKeysSuite from './services/brush-keys.spec.js'
import playerOptionsServiceSuite from './services/player-options.service.spec.js'
import coachMarksServiceSuite from './services/coach-marks.service.spec.js'
import controlDoorSuite from './services/control-door.spec.js'
import collabIdentitySuite from './services/collab-identity.spec.js'
import collabLogSuite from './services/collab-log.spec.js'
import collabSessionSuite from './services/collab-session.spec.js'
import collabSessionE2eSuite from './services/collab-session-e2e.spec.js'
import engineControllerSuite from './services/engine-controller.spec.js'
import mapPassageSuite from './services/map-passage.gjs.spec.js'
import engineEventBridgeSuite from './services/engine-event-bridge.spec.js'
import runEndingSuite from './services/run-ending.spec.js'
import runToastQueueSuite from './services/run-toast-queue.spec.js'
import testRunSuite from './services/test-run.spec.js'
import fileSaveStoreSuite from './services/file-save-store.gjs.spec.js'
import keptPlaceSuite from './services/kept-place.gjs.spec.js'
import runKeeperSuite from './services/run-keeper.spec.js'
import runFilesSuite from './services/run-files.gjs.spec.js'
import playOnSuite from './services/play-on.spec.js'
import serialQueueSuite from './services/serial-queue.spec.js'
import castMembershipSuite from './services/cast-membership.spec.js'
import sceneNavigatorSuite from './services/scene-navigator.spec.js'
import engineStateSyncSuite from './services/engine-state-sync.spec.js'
import missingPicturesSuite from './services/missing-pictures.spec.js'
import germanWordingSuite from './services/german-wording.spec.js'
import gameCheckupModelSuite from './services/game-checkup.model.spec.js'
import checkupOrderSuite from './services/checkup/order.spec.js'
import harvestSuite from './services/harvest.spec.js'
import solvedRowsSuite from './services/solved-rows.spec.js'
import lookPageModelSuite from './services/look-page.model.spec.js'
import lookScreenSuite from './services/look-screen.spec.js'
import skinCheckSuite from './services/skin-check.spec.js'
import titleEditSuite from './services/title-edit.spec.js'
import titlePictureSuite from './services/title-picture.gjs.spec.js'
import skinImportSuite from './services/skin-import.spec.js'
import gameFlagsModelSuite from './services/game-flags.model.spec.js'
import gameRulesModelSuite from './services/game-rules-model.spec.js'
import gvariantSuite from './services/gvariant.spec.js'
import lanDiscoverySuite from './services/lan-discovery.spec.js'
import lanDiscoveryIntegrationSuite from './services/lan-discovery-integration.gjs.spec.js'
import lanDiscoveryParseSuite from './services/lan-discovery-parse.spec.js'
import lanSignallingSuite from './services/lan-signalling.spec.js'
import lanSignallingIntegrationSuite from './services/lan-signalling-integration.spec.js'
import lanSignallingTimeoutSuite from './services/lan-signalling-timeout.spec.js'
import mapEditorDataSuite from './services/map-editor-data.spec.js'
import mapPersistenceControllerSuite from './services/map-persistence-controller.spec.js'
import participantRosterSuite from './services/participant-roster.spec.js'
import peerPlacesSuite from './services/peer-places.spec.js'
import pixelrpgUrlSuite from './services/pixelrpg-url.spec.js'
import togetherModelSuite from './services/together-model.spec.js'
import playerOptionsSummarySuite from './services/player-options-summary.model.spec.js'
import projectCrossingSuite from './services/project-crossing.spec.js'
import projectLoaderSuite from './services/project-loader.spec.js'
import folderDigestSuite from './services/folder-digest.gjs.spec.js'
import runGuestSuite from './services/run-guest.spec.js'
import playingAlongSuite from './services/playing-along.gjs.spec.js'
import playedGamesSuite from './services/played-games.gjs.spec.js'
import homeDoorSuite from './services/home-door.spec.js'
import sharedCopiesSuite from './services/shared-copies.gjs.spec.js'
import whoChangedSuite from './services/who-changed.spec.js'
import wayBackControllerSuite from './services/way-back-controller.spec.js'
import thingsCalledSuite from './services/things-called.spec.js'
import sharingCodesSuite from './services/sharing-codes.gjs.spec.js'
import recentProjectsSuite from './services/recent-projects.spec.js'
import recentTimeSuite from './services/recent-time.spec.js'
import fileExchangeSuite from './services/file-exchange.spec.js'
import fileFormSuite from './services/file-form.spec.js'
import fileIoSuite from './services/file-io.gjs.spec.js'
import crossedSheetsSuite from './services/crossed-sheets.spec.js'
import aSheetThatComesBackSuite from './services/a-sheet-that-comes-back.gjs.spec.js'
import deletedSheetsSuite from './services/deleted-sheets.gjs.spec.js'
import comingSheetsSuite from './services/coming-sheets.gjs.spec.js'
import sheetComesBackSuite from './services/sheet-comes-back.gjs.spec.js'
import staysInTheFolderSuite from './services/stays-in-the-folder.gjs.spec.js'
import nothingBehindALinkGoesOutSuite from './services/nothing-behind-a-link-goes-out.gjs.spec.js'
import sameNameSuite from './services/same-name.spec.js'
import linkRowSuite from './services/link-row.spec.js'
import projectStoreSuite from './services/project-store.spec.js'
import gameSoundsModelSuite from './services/game-sounds.model.spec.js'
import recordingSuite from './services/recording.spec.js'
import soundBankEditSuite from './services/sound-bank-edit.spec.js'
import soundFileCheckSuite from './services/sound-file-check.spec.js'
import soundMakerSuite from './services/sound-maker.spec.js'
import soundRecorderSuite from './services/sound-recorder.spec.js'
import relaySignallingSuite from './services/relay-signalling.spec.js'
import sandboxPathSuite from './services/sandbox-path.spec.js'
import aMapMendsSuite from './services/a-map-mends.spec.js'
import sessionEndingSuite from './services/session-ending.spec.js'
import sessionProjectCheckSuite from './services/session-project-check.spec.js'
import sessionMapsSuite from './services/session-maps.spec.js'
import twoGamesSuite from './services/two-games.spec.js'
import pieceTogetherSuite from './services/piece-together.spec.js'
import sessionSizeSuite from './services/session-size.spec.js'
import sessionOfManySuite from './services/session-of-many.spec.js'
import sessionUndoSuite from './services/session-undo.spec.js'
import strokeFramesSuite from './services/stroke-frames.spec.js'
import friendsAtPictureSuite from './services/friends-at-picture.spec.js'
import friendsWorkSuite from './services/friends-work.spec.js'
import sessionTextsSuite from './services/session-texts.spec.js'
import sessionServiceSuite from './services/session-service.spec.js'
import sessionSnapshotSuite from './services/session-snapshot.spec.js'
import sessionServiceE2eSuite from './services/session-service-e2e.spec.js'
import themePreferenceSuite from './services/theme-preference.spec.js'
import uiTierSuite from './services/ui-tier.spec.js'
import textPlacesSuite from './services/text-places.spec.js'
import starterWordsSuite from './services/starter-words.spec.js'
import textsPageModelSuite from './services/texts-page.model.spec.js'
import thingCategoriesSuite from './services/thing-categories.spec.js'
import newGameFolderSuite from './services/new-game-folder.spec.js'
import zoomMathSuite from './services/zoom-math.spec.js'

import castControllerAnimationsSuite from './services/cast-controller-animations.spec.js'
import castControllerPreviewCacheSuite from './services/cast-controller-preview-cache.spec.js'
import castControllerViewModelSuite from './services/cast-controller-view-model.spec.js'
import castViewModelSuite from './services/cast-view-model.spec.js'
import connectionIndicatorSuite from './services/connection-indicator.spec.js'
import collabInboundRouteSuite from './services/collab-inbound-route.spec.js'
import collabMapCheckSuite from './services/collab-map-check.spec.js'
import collabOpStamperSuite from './services/collab-op-stamper.spec.js'
import collabPeerColourSuite from './services/collab-peer-colour.spec.js'
import collabSinkBufferSuite from './services/collab-sink-buffer.spec.js'
import whatAnEditKeepsSuite from './services/what-an-edit-keeps.spec.js'
import creditsEditSuite from './services/credits-edit.spec.js'
import flagsEditSuite from './services/flags-edit.spec.js'
import itemPictureSuite from './services/item-picture.spec.js'
import itemWordsSuite from './services/item-words.spec.js'
import itemsEditSuite from './services/items-edit.spec.js'
import clothesSuite from './services/clothes.spec.js'
import clothesDrawingSuite from './services/clothes-drawing.spec.js'
import figureWaysSuite from './services/figure-ways.spec.js'
import routinesEditSuite from './services/routines-edit.spec.js'
import gameItemsModelSuite from './services/game-items.model.spec.js'
import gameRoutinesModelSuite from './services/game-routines.model.spec.js'
import languagesEditSuite from './services/languages-edit.spec.js'
import entityCopySuite from './services/entity-copy.spec.js'
import entityDeletionSuite from './services/entity-deletion.spec.js'
import chosenSuite from './services/chosen.spec.js'
import figureDraftSuite from './services/figure-draft.spec.js'
import ownFigureSuite from './services/own-figure.spec.js'
import figureSheetSuite from './services/figure-sheet.spec.js'
import figuresSuite from './services/figures.spec.js'
import entityTemplatesSuite from './services/entity-templates.spec.js'
import behaviourChoiceSuite from './services/behaviour-choice.spec.js'
import entityVisualsSuite from './services/entity-visuals.spec.js'
import gameSectionSuite from './services/game-section.spec.js'
import mapSidebarModelSuite from './widgets/world/map-sidebar.model.spec.js'
import layerDescriptorsSuite from './services/layer-descriptors.spec.js'
import layerDraftSuite from './services/layer-draft.spec.js'
import libraryChipSuite from './services/library-chip.spec.js'
import leftToDoSuite from './services/left-to-do.spec.js'
import shopsInGameSuite from './services/shops-in-game.spec.js'
import listOrderSuite from './services/list-order.spec.js'
import listOrderStoreSuite from './services/list-order-store.spec.js'
import libraryPageStoreSuite from './services/library-page-store.spec.js'
import firstEnemySuite from './services/first-enemy-in-a-run.spec.js'
import partComesBackSuite from './services/part-comes-back.spec.js'
import placedThingsSuite from './services/placed-things.spec.js'
import groundCellSuite from './services/ground-cell.spec.js'
import pictureNameSuite from './services/picture-name.spec.js'
import sheetUsersSuite from './services/sheet-users.spec.js'
import thingPicturesSuite from './services/thing-pictures.spec.js'
import unfinishedThingsSuite from './services/unfinished-things.spec.js'
import goldInVainSuite from './services/gold-in-vain.spec.js'
import endSignalsSuite from './services/end-signals.spec.js'
import seenAtTheStartSuite from './services/seen-at-the-start.spec.js'
import halfEnemiesSuite from './services/half-enemies.spec.js'
import unreadOnMapsSuite from './services/unread-on-maps.spec.js'
import silentThingsSuite from './services/silent-things.spec.js'
import neverLiftedSuite from './services/never-lifted.spec.js'
import withoutWordsSuite from './services/without-words.spec.js'
import oldBridgesSuite from './services/old-bridges.spec.js'
import bridgeNoticeSuite from './services/bridge-notice.spec.js'
import heroKitSuite from './services/hero-kit.spec.js'
import newThingDraftSuite from './services/new-thing-draft.spec.js'
import newThingItemSuite from './services/new-thing-item.spec.js'
import newThingSuite from './services/new-thing.spec.js'
import readyMadeSuite from './services/ready-made.spec.js'
import starterBuildingsSuite from './services/starter-buildings.spec.js'
import roomBehindSuite from './services/room-behind.spec.js'
import carriedThingsSuite from './services/carried-things.spec.js'
import paintedToThingSuite from './services/painted-to-thing.spec.js'
import roomMadeSuite from './services/room-made.spec.js'
import projectStoreBroadcastSuite from './services/project-store-broadcast.spec.js'
import projectStoreEntitiesSuite from './services/project-store-entities.spec.js'
import newMapHandSuite from './services/new-map-hand.spec.js'
import mapSizeSuite from './services/map-size.spec.js'
import projectStoreMapsSuite from './services/project-store-maps.spec.js'
import projectStorePersistenceSuite from './services/project-store-persistence.spec.js'
import projectStoreSpriteSetsSuite from './services/project-store-sprite-sets.spec.js'
import sharedFilesSuite from './services/shared-files.spec.js'
import lostWordsSuite from './services/lost-words.spec.js'
import sessionLinesSuite from './services/session-lines.spec.js'
import sheetEditsSuite from './services/sheet-edits.spec.js'
import sessionAdvertisementSuite from './services/session-advertisement.spec.js'
import sessionDiscoveryIndexSuite from './services/session-discovery-index.spec.js'
import sessionOpenFlowSuite from './services/session-open-flow.spec.js'
import sessionStateSuite from './services/session-state.spec.js'
import walkSuite from './widgets/walk.spec.js'
import starterNamesSuite from './services/starter-names.model.spec.js'
import starterPacksSuite from './services/starter-packs.spec.js'
import mapSheetsSuite from './services/map-sheets.spec.js'
import sheetsOnMapsSuite from './services/sheets-on-maps.spec.js'
import tilesControllerSuite from './services/tiles-controller.spec.js'
import tilesViewModelSuite from './services/tiles-view-model.spec.js'
import roundDrawingSuite from './services/round-drawing.spec.js'
import conditionFollowsSuite from './services/condition-follows.spec.js'
import neverHappensSuite from './services/never-happens.spec.js'
import ownOnMapsSuite from './services/own-on-maps.spec.js'
import systemsOffButUsedSuite from './services/systems-off-but-used.spec.js'
import tasksEditSuite from './services/tasks-edit.spec.js'
import mapsApartSuite from './services/maps-apart.spec.js'
import itemsNobodyGivesSuite from './services/items-nobody-gives.spec.js'
import talksInTalksSuite from './services/talks-in-talks.spec.js'
import tooFewKeysSuite from './services/too-few-keys.spec.js'
import tasksNeverDoneSuite from './services/tasks-never-done.spec.js'
import walkPlacesSuite from './services/walk-places.spec.js'
import startsTooManySuite from './services/starts-too-many.spec.js'
import walkersWithoutStopsSuite from './services/walkers-without-stops.spec.js'
import selfTeleportsSuite from './services/self-teleports.spec.js'
import doorSidesSuite from './services/door-sides.spec.js'
import arrivalsInWallsSuite from './services/arrivals-in-walls.spec.js'
import leadsBeyondSuite from './services/leads-beyond.spec.js'
import beyondTheEdgeSuite from './services/beyond-the-edge.spec.js'
import thingsGoneSuite from './services/things-gone.spec.js'
import takeGoneOffSuite from './services/take-gone-off.spec.js'
import picturesGoneSuite from './services/pictures-gone.spec.js'
import flagsNeverSetSuite from './services/flags-never-set.spec.js'
import walledInSuite from './services/walled-in.spec.js'
import canBeFinishedSuite from './services/reach/can-be-finished.spec.js'
import lockedDoorsSuite from './services/reach/locked-doors.spec.js'
import endFindingSuite from './services/reach/end-finding.spec.js'
import goneTooEarlySuite from './services/reach/gone-too-early.spec.js'
import outOfReachSuite from './services/reach/out-of-reach.spec.js'
import startShutInSuite from './services/reach/start-shut-in.spec.js'
import heldGatesSuite from './services/reach/held-gates.spec.js'
import forSeveralSuite from './services/reach/for-several.spec.js'
import shippedGamesSuite from './services/reach/shipped-games.spec.js'
import endWatchSuite from './services/reach/end-watch.gjs.spec.js'
import broughtSystemsSuite from './services/brought-systems.spec.js'
import gateKeyReminderSuite from './services/gate-key-reminder.spec.js'
import removedPartsSuite from './services/removed-parts.spec.js'
import undoToastsSuite from './services/undo-toasts.spec.js'
import whenCalmSuite from './services/when-calm.spec.js'
import mattersSuite from './services/matters.spec.js'
import viewModeMapSuite from './services/view-mode-map.spec.js'
import welcomeModelSuite from './services/welcome-model.spec.js'

const PARTS = {
  // Two people in one game, and what each of them sees and undoes.
  editingTogether: {
    peerPlacesSuite,
    sessionMapsSuite,
    aMapMendsSuite,
    pieceTogetherSuite,
    sessionOfManySuite,
    sessionUndoSuite,
    strokeFramesSuite,
    friendsAtPictureSuite,
    friendsWorkSuite,
    sessionTextsSuite,
  },
  // In every order that deeds and messages can have, which takes a while.
  crossedSheets: {
    aSheetThatComesBackSuite,
    crossedSheetsSuite,
    deletedSheetsSuite,
  },
  // How a shared session is found, started and ended.
  session: {
    connectionIndicatorSuite,
    collabIdentitySuite,
    controlDoorSuite,
    collabInboundRouteSuite,
    collabMapCheckSuite,
    collabLogSuite,
    collabOpStamperSuite,
    collabPeerColourSuite,
    collabSessionE2eSuite,
    collabSessionSuite,
    collabSinkBufferSuite,
    lanDiscoveryIntegrationSuite,
    lanDiscoveryParseSuite,
    lanDiscoverySuite,
    lanSignallingIntegrationSuite,
    lanSignallingSuite,
    lanSignallingTimeoutSuite,
    relaySignallingSuite,
    sessionAdvertisementSuite,
    sessionDiscoveryIndexSuite,
    sessionEndingSuite,
    wayBackControllerSuite,
    whoChangedSuite,
    sessionSizeSuite,
    sessionProjectCheckSuite,
    twoGamesSuite,
    sessionOpenFlowSuite,
    sessionServiceE2eSuite,
    sessionServiceSuite,
    sessionSnapshotSuite,
    sessionStateSuite,
  },
  // What is written to disk or sent as a file.
  files: {
    appFilesSuite,
    fileSaveStoreSuite,
    keptPlaceSuite,
    runKeeperSuite,
    runFilesSuite,
    playOnSuite,
    titlePictureSuite,
    mapPersistenceControllerSuite,
    projectCrossingSuite,
    projectLoaderSuite,
    projectStoreBroadcastSuite,
    projectStoreEntitiesSuite,
    projectStoreMapsSuite,
    projectStorePersistenceSuite,
    projectStoreSpriteSetsSuite,
    sharedFilesSuite,
    lostWordsSuite,
    sessionLinesSuite,
    sheetEditsSuite,
    fileExchangeSuite,
    fileFormSuite,
    fileIoSuite,
    comingSheetsSuite,
    sheetComesBackSuite,
    staysInTheFolderSuite,
    nothingBehindALinkGoesOutSuite,
    projectStoreSuite,
    sameNameSuite,
    linkRowSuite,
    recentProjectsSuite,
    sharedCopiesSuite,
    playedGamesSuite,
    runGuestSuite,
    playingAlongSuite,
    homeDoorSuite,
    folderDigestSuite,
    sharingCodesSuite,
    thingsCalledSuite,
    sandboxPathSuite,
  },
  // Everything one person does alone.
  editor: {
    conditionWordsSuite,
    callsFileSuite,
    startOptionsSuite,
    notThereAtFirstSuite,
    readyToPlaySuite,
    systemsTakenBackSuite,
    takenBackSuite,
    talkRowsSuite,
    writtenMapSuite,
    sharedTilesSuite,
    growsSuite,
    growsLooksSuite,
    buildingColoursSuite,
    accelsSuite,
    mapAskSuite,
    panelMemorySuite,
    actionRegistrySuite,
    assistantPausePolicySuite,
    assistantStateServiceSuite,
    liveStateServiceSuite,
    atlasCameraStoreSuite,
    recentBrushesStoreSuite,
    firstStepsSuite,
    newDoorQuestionSuite,
    newThingInHandSuite,
    deletedPartsSuite,
    newFigureSuite,
    gameNameQuestionSuite,
    groundOnWaterSuite,
    oldNameInWordsSuite,
    waterHintSuite,
    mapPlacesStoreSuite,
    placeOnMapSuite,
    backOrderSuite,
    brushKeysSuite,
    castControllerAnimationsSuite,
    castControllerPreviewCacheSuite,
    castControllerViewModelSuite,
    castViewModelSuite,
    playerOptionsServiceSuite,
    coachMarksServiceSuite,
    whatAnEditKeepsSuite,
    creditsEditSuite,
    gameSoundsModelSuite,
    recordingSuite,
    soundBankEditSuite,
    soundFileCheckSuite,
    soundMakerSuite,
    soundRecorderSuite,
    flagsEditSuite,
    itemPictureSuite,
    itemWordsSuite,
    itemsEditSuite,
    clothesSuite,
    clothesDrawingSuite,
    figureWaysSuite,
    routinesEditSuite,
    gameItemsModelSuite,
    gameRoutinesModelSuite,
    languagesEditSuite,
    engineControllerSuite,
    mapPassageSuite,
    engineEventBridgeSuite,
    runEndingSuite,
    runToastQueueSuite,
    serialQueueSuite,
    castMembershipSuite,
    sceneNavigatorSuite,
    engineStateSyncSuite,
    entityCopySuite,
    entityDeletionSuite,
    chosenSuite,
    figureDraftSuite,
    ownFigureSuite,
    figureSheetSuite,
    figuresSuite,
    entityTemplatesSuite,
    behaviourChoiceSuite,
    entityVisualsSuite,
    missingPicturesSuite,
    testRunSuite,
    germanWordingSuite,
    gameCheckupModelSuite,
    checkupOrderSuite,
    harvestSuite,
    solvedRowsSuite,
    lookPageModelSuite,
    lookScreenSuite,
    skinCheckSuite,
    skinImportSuite,
    titleEditSuite,
    gameFlagsModelSuite,
    gameRulesModelSuite,
    gvariantSuite,
    instanceIdSuite,
    layerDescriptorsSuite,
    layerDraftSuite,
    gameSectionSuite,
    mapSidebarModelSuite,
    libraryChipSuite,
    libraryPageStoreSuite,
    leftToDoSuite,
    shopsInGameSuite,
    listOrderSuite,
    listOrderStoreSuite,
    mapEditorDataSuite,
    firstEnemySuite,
    endSignalsSuite,
    halfEnemiesSuite,
    unreadOnMapsSuite,
    silentThingsSuite,
    neverLiftedSuite,
    withoutWordsSuite,
    oldBridgesSuite,
    bridgeNoticeSuite,
    goldInVainSuite,
    seenAtTheStartSuite,
    heroKitSuite,
    thingPicturesSuite,
    unfinishedThingsSuite,
    newThingDraftSuite,
    newThingItemSuite,
    newThingSuite,
    readyMadeSuite,
    starterBuildingsSuite,
    roomBehindSuite,
    roomMadeSuite,
    carriedThingsSuite,
    paintedToThingSuite,
    participantRosterSuite,
    pixelrpgUrlSuite,
    playerOptionsSummarySuite,
    mapSizeSuite,
    newMapHandSuite,
    partComesBackSuite,
    placedThingsSuite,
    groundCellSuite,
    pictureNameSuite,
    sheetUsersSuite,
    recentTimeSuite,
    starterNamesSuite,
    walkSuite,
    starterPacksSuite,
    themePreferenceSuite,
    textPlacesSuite,
    starterWordsSuite,
    textsPageModelSuite,
    thingCategoriesSuite,
    mapSheetsSuite,
    sheetsOnMapsSuite,
    tilesControllerSuite,
    tilesViewModelSuite,
    togetherModelSuite,
    uiTierSuite,
    viewModeMapSuite,
    welcomeModelSuite,
    playtestActionsSuite,
    peopleAskedForSuite,
    answersAskedForSuite,
    thingsStepsNeedSuite,
    playFromStartSuite,
    findInGameSuite,
    tellApartSuite,
    findReturnSuite,
    windowActionsSuite,
    zoomActionsSuite,
    newGameFolderSuite,
    zoomMathSuite,
    roundDrawingSuite,
    neverHappensSuite,
    conditionFollowsSuite,
    ownOnMapsSuite,
    systemsOffButUsedSuite,
    tasksEditSuite,
    itemsNobodyGivesSuite,
    mapsApartSuite,
    talksInTalksSuite,
    tooFewKeysSuite,
    tasksNeverDoneSuite,
    walkPlacesSuite,
    startsTooManySuite,
    walkersWithoutStopsSuite,
    selfTeleportsSuite,
    doorSidesSuite,
    arrivalsInWallsSuite,
    leadsBeyondSuite,
    beyondTheEdgeSuite,
    thingsGoneSuite,
    takeGoneOffSuite,
    picturesGoneSuite,
    flagsNeverSetSuite,
    walledInSuite,
    canBeFinishedSuite,
    lockedDoorsSuite,
    endFindingSuite,
    goneTooEarlySuite,
    outOfReachSuite,
    startShutInSuite,
    heldGatesSuite,
    forSeveralSuite,
    shippedGamesSuite,
    endWatchSuite,
    broughtSystemsSuite,
    removedPartsSuite,
    undoToastsSuite,
    whenCalmSuite,
    mattersSuite,
    gateKeyReminderSuite,
  },
}

declare const process: { env: Record<string, string | undefined> }

// Unset (a plain `gjsify test`) runs every part in this one process.
const part = process.env.PIXELRPG_TEST_PART
if (part && !Object.hasOwn(PARTS, part)) throw new Error(`no test part "${part}"`)
run(part ? PARTS[part as keyof typeof PARTS] : Object.assign({}, ...Object.values(PARTS)))
