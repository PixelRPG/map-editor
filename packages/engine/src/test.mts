// MUST stay the first import — read the module's comment. The shim that used to
// live here as inline statements could never fire: ESM runs every imported
// module's body first, so it landed after excalibur's, which is the body that
// needs `window`.
import '@pixelrpg/engine/node-test-globals'
import '@pixelrpg/engine/needs-test-home'
import { run } from '@gjsify/unit'

// NOTE: this entry is HAND-MAINTAINED — only the suites imported here AND
// listed in `PARTS` run, NOT every `*.spec.ts` on disk (`check:specs` holds
// that). A new spec goes into any one part.
//
// The parts run as separate processes side by side
// (`scripts/run-test-parts.mjs`): the whole suite in one takes
// minutes under GJS. Move suites between parts when one gets much slower than
// the others, or the runner warns that it comes near its time limit. Most of the
// long ones skip on Node: each part needs suites that run there too, a part
// without a passed test is red.
import buildingAloneInARunSuite from './engine/building-alone-in-a-run.spec.js'
import stageSuite from './stage/stage.spec.js'
import stageHandsSuite from './stage/stage-hands.spec.js'
import stageWordsSuite from './stage/stage-words.spec.js'
import editHistoriesSuite from './utils/edit-histories.spec.js'
import stepsOfAMapSuite from './engine/steps-of-a-map.spec.js'
import sceneToItsEndInARunSuite from './engine/scene-to-its-end-in-a-run.spec.js'
import thingsInARunSuite from './engine/things-in-a-run.spec.js'
import carryInARunSuite from './engine/carry-in-a-run.spec.js'
import readAndLiftSuite from './engine/read-and-lift.spec.js'
import leftBehindInARunSuite from './engine/left-behind-in-a-run.spec.js'
import throwAtAnEnemySuite from './engine/throw-at-an-enemy.spec.js'
import carryAtRandomSuite from './engine/carry-at-random.spec.js'
import carryOverALineSuite from './engine/carry-over-a-line.spec.js'
import ownLoadSuite from './engine/own-load.spec.js'
import seenStarsSuite from './systems/seen-stars.system.spec.js'
import carriedLookSuite from './systems/carried-look.system.spec.js'
import brokenLookSuite from './systems/broken-look.system.spec.js'
import droppedLookSuite from './systems/dropped-look.system.spec.js'
import raisedHandsSuite from './services/raised-hands.spec.js'
import viewModeControllerSuite from './engine/view-mode.controller.spec.js'
import commandHistorySuite from './engine/command-history.spec.js'
import objectPreviewSuite from './services/object-preview.spec.js'
import startFlagSuite from './services/start-flag.spec.js'
import editOperationsSuite from './engine/edit-operations.spec.js'
import editorCameraSuite from './engine/editor-camera.spec.js'
import editorSessionSuite from './engine/editor-session.spec.js'
import pointerSynthesisSuite from './engine/pointer-synthesis.spec.js'
import screenCoordinatesSuite from './engine/screen-coordinates.spec.js'
import sceneSwapSuite from './engine/scene-swap.spec.js'
import projectScreenLoaderSuite from './engine/project-screen-loader.spec.js'
import loadSpriteSetsSuite from './resource/load-sprite-sets.spec.js'
import openWithMissingFilesSuite from './resource/open-with-missing-files.spec.js'
import mapEntriesSuite from './format/map-entries.spec.js'
import unreadEntriesSuite from './format/unread-entries.spec.js'
import unreadPiecesSuite from './format/unread-pieces.spec.js'
import stopInARunSuite from './engine/stop-in-a-run.spec.js'
import stopKeepsThePlaceSuite from './engine/stop-keeps-the-place.spec.js'
import layerContentCommandSuite from './commands/layer-content.command.spec.js'
import layerFlagCommandSuite from './commands/layer-flag.command.spec.js'
import layerLifecycleCommandSuite from './commands/layer-lifecycle.command.spec.js'
import layerOrderCommandSuite from './commands/layer-order.command.spec.js'
import objectPlacementCommandSuite from './commands/object-placement.command.spec.js'
import buildingPullSuite from './systems/building-pull.spec.js'
import pieceGesturesSuite from './systems/piece-gestures.spec.js'
import gestureCutShortSuite from './systems/gesture-cut-short.spec.js'
import mapPieceSuite from './services/map-piece.spec.js'
import tallPieceSuite from './services/tall-piece.spec.js'
import sheetPieceSuite from './resource/sheet-piece.spec.js'
import paintTileCommandSuite from './commands/paint-tile.command.spec.js'
import mapBoundsSuite from './services/map-bounds.spec.js'
import mapContinueSuite from './services/map-continue.spec.js'
import resizeMapCommandSuite from './commands/resize-map.command.spec.js'
import mapFloorCommandSuite from './commands/map-floor.command.spec.js'
import zoneCommandSuite from './commands/zone.command.spec.js'
import footprintSuite from './commands/footprint.spec.js'
import registrySuite from './commands/registry.spec.js'
import tilemapPlaneSuite from './components/tilemap-plane.spec.js'
import gameSaveStateSuite from './components/game-save-state.component.spec.js'
import actionsSpecSuite from './entity/specs/actions.spec.js'
import conditionSuite from './types/data/condition.spec.js'
import entityConvertSuite from './entity/convert.spec.js'
import entityDataAccessSuite from './entity/data-access.spec.js'
import entityDisclosureSuite from './entity/disclosure.spec.js'
import entityPlacementGraphicSuite from './entity/placement-graphic.spec.js'
import entityPlacementOverridesSuite from './entity/placement-overrides.spec.js'
import entityRegistrySuite from './entity/registry.spec.js'
import entityRoundSuite from './entity/round.spec.js'
import entitySpawnPlacementSuite from './entity/spawn-placement.spec.js'
import stateOverlaySuite from './entity/state-overlay.spec.js'
import entityValidateSuite from './entity/validate.spec.js'
import characterAnimationsSuite from './format/character-animations.spec.js'
import creditsValidationSuite from './format/credits-validation.spec.js'
import flagUsagesSuite from './format/flag-usages.spec.js'
import arrivalsSuite from './format/arrivals.spec.js'
import routineUsagesSuite from './format/routine-usages.spec.js'
import migrateAnimationsSuite from './format/migrate-animations.spec.js'
import migrateDefinitionsSuite from './format/migrate-definitions.spec.js'
import migrateFlagsSuite from './format/migrate-flags.spec.js'
import flagOperationsSuite from './sync/flag-operations.spec.js'
import itemUsagesSuite from './format/item-usages.spec.js'
import soundUsagesSuite from './format/sound-usages.spec.js'
import migrateItemsSuite from './format/migrate-items.spec.js'
import oldGamesSuite from './old-games.spec.js'
import migrateLayersSuite from './format/migrate-layers.spec.js'
import tileGraphicsSuite from './services/tile-graphics.manager.spec.js'
import planeTileMapSuite from './resource/plane-tile-map.spec.js'
import nextPictureSuite from './services/next-picture.spec.js'
import remoteSelectionSuite from './sync/remote-selection.spec.js'
import sendBacklogSuite from './sync/send-backlog.spec.js'
import projectRecordSuite from './sync/project-record.spec.js'
import itemOperationsSuite from './sync/item-operations.spec.js'
import itemsSuite from './types/data/items.spec.js'
import actionEndsSuite from './types/data/action-ends.spec.js'
import nameTextSuite from './types/data/name-text.spec.js'
import routinesSuite from './types/data/routines.spec.js'
import routineOperationsSuite from './sync/routine-operations.spec.js'
import playerNewsSystemSuite from './systems/player-news.system.spec.js'
import taskSystemSuite from './systems/task.system.spec.js'
import flagSystemSuite from './systems/flag.system.spec.js'
import friendsOfTwoSuite from './engine/friends-of-two-in-a-run.spec.js'
import leftThingsSuite from './services/left-things.spec.js'
import leftThingsInARunSuite from './engine/left-things-in-a-run.spec.js'
import taskListSuite from './services/task-list.spec.js'
import tasksValidationSuite from './format/tasks-validation.spec.js'
import taskOperationsSuite from './sync/task-operations.spec.js'
import tasksInARunSuite from './engine/tasks-in-a-run.spec.js'
import gainsInARunSuite from './engine/gains-in-a-run.spec.js'
import saveNewsInARunSuite from './engine/save-news-in-a-run.spec.js'
import objectSystemValidationSuite from './format/object-system-validation.spec.js'
import mapMusicValidationSuite from './format/map-music-validation.spec.js'
import mapMoodValidationSuite from './format/map-mood-validation.spec.js'
import mapZonesValidationSuite from './format/map-zones-validation.spec.js'
import gameSystemsCatalogueSuite from './game-systems/catalogue.spec.js'
import firstStepsMarkSuite from './format/first-steps-mark.spec.js'
import sampleLayersSuite from './format/sample-layers.spec.js'
import gameSystemsRegistrySuite from './game-systems/registry.spec.js'
import gameSystemUsesSuite from './game-systems/uses.spec.js'
import boundsDerivationSuite from './resource/bounds-derivation.spec.js'
import mapEditsSuite from './resource/map-edits.spec.js'
import mapResourceSuite from './resource/map-resource.spec.js'
import projectFileSuite from './resource/project-file.spec.js'
import shadowFoldSuite from './resource/shadow-fold.spec.js'
import spriteSetPictureSuite from './resource/sprite-set-picture.spec.js'
import spriteSoliditySuite from './resource/sprite-solidity.spec.js'
import terrainSuite from './resource/terrain.spec.js'
import terrainDetectSuite from './resource/terrain-detect.spec.js'
import terrainPresetsSuite from './resource/terrain-presets.spec.js'
import terrainSampleSuite from './resource/terrain-sample.spec.js'
import bridgeSuite from './resource/bridge.spec.js'
import tileCollisionSuite from './resource/tile-collision.spec.js'
import tileShapeDraftSuite from './resource/tile-shape-draft.spec.js'
import buildingSuite from './resource/building.spec.js'
import sheetBuildingSuite from './resource/sheet-building.spec.js'
import paintedThingsSuite from './stage/painted-things.spec.js'
import tileStampSuite from './resource/tile-stamp.spec.js'
import freeCornersSuite from './runtime/free-corners.spec.js'
import playCameraStrategySuite from './runtime/play-camera.strategy.spec.js'
import agentMapDataSuite from './services/agent-map-data.spec.js'
import assistantPresenceSuite from './services/assistant-presence.spec.js'
import collisionModeSuite from './services/collision-mode.spec.js'
import runtimeModeSuite from './services/runtime-mode.spec.js'
import collisionRegionsSuite from './services/collision-regions.spec.js'
import dragRouterSuite from './services/drag-router.spec.js'
import editFlashSuite from './services/edit-flash.spec.js'
import foundMarkSuite from './services/found-mark.spec.js'
import editorViewFlagsSuite from './services/editor-view-flags.spec.js'
import floodFillSuite from './services/flood-fill.spec.js'
import layerFlagEventSuite from './services/layer-flag-event.spec.js'
import layerOrderSuite from './services/layer-order.spec.js'
import tileHistorySuite from './services/tile-history.spec.js'
import tileHistoryCopySuite from './services/tile-history-copy.spec.js'
import tileChunksSuite from './services/tile-chunks.spec.js'
import pictureStepsSuite from './services/picture-steps.spec.js'
import movingSpriteSuite from './services/moving-sprite.spec.js'
import readyStepsSuite from './services/ready-steps.spec.js'
import sharedCanvasSuite from './services/shared-canvas.spec.js'
import layerVisibilitySuite from './services/layer-visibility.spec.js'
import historyRevealSuite from './services/history-reveal.spec.js'
import peerEditFlashSuite from './services/peer-edit-flash.spec.js'
import placementGeometrySuite from './services/placement-geometry.spec.js'
import placementPickingSuite from './services/placement-picking.spec.js'
import placementIdSuite from './services/placement-id.spec.js'
import mirroredSideSuite from './utils/mirrored-side.spec.js'
import playerCharacterSuite from './services/player-character.spec.js'
import regionGeometrySuite from './services/region-geometry.spec.js'
import regionGraphicSuite from './services/region-graphic.spec.js'
import savingARunSuite from './engine/saving-a-run.spec.js'
import listNobodySetOffSuite from './engine/list-nobody-set-off.spec.js'
import loadingARunSuite from './engine/loading-a-run.spec.js'
import restartInARunSuite from './engine/restart-in-a-run.spec.js'
import saveFileSuite from './format/save-file.spec.js'
import indexedDbSaveStoreSuite from './services/indexed-db-save-store.spec.js'
import saveRefusalSuite from './services/save-refusal.spec.js'
import sceneUnderWaySuite from './services/scene-under-way.spec.js'
import memorySaveStoreSuite from './services/memory-save-store.spec.js'
import partingSaveStoreSuite from './services/parting-save-store.spec.js'
import saveStoreSuite from './services/save-store.spec.js'
import saveSnapshotSuite from './services/save-snapshot.spec.js'
import audioServiceSuite from './services/audio-service.spec.js'
import endStreamSuite from './services/end-stream.spec.js'
import audioMixSuite from './services/audio-mix.spec.js'
import playerOptionsSuite from './services/player-options.spec.js'
import soundCueSuite from './services/sound-cue.spec.js'
import footstepSoundSuite from './services/footstep-sound.spec.js'
import moodGraphicSuite from './services/mood-graphic.spec.js'
import moodPlanSuite from './services/mood-plan.spec.js'
import musicPlanSuite from './services/music-plan.spec.js'
import nameTagSuite from './services/name-tag.spec.js'
import builtinSoundsSuite from './services/builtin-sounds.spec.js'
import skipPolicySuite from './services/skip-policy.spec.js'
import skipOfferSuite from './services/skip-offer.spec.js'
import skipLayoutSuite from './services/skip-layout.spec.js'
import touchLayoutSuite from './services/touch-layout.spec.js'
import newsClockSuite from './services/news-clock.spec.js'
import playAlongMenuSuite from './services/play-along-menu.spec.js'
import otherDevicesMenuSuite from './services/other-devices-menu.spec.js'
import menuBuildSuite from './services/menu-build.spec.js'
import optionsMenuSuite from './services/options-menu.spec.js'
import playedOptionsSuite from './engine/options-in-a-run.spec.js'
import playedMoodSuite from './engine/mood-in-a-run.spec.js'
import playedMusicSuite from './engine/music-in-a-run.spec.js'
import menuLayoutSuite from './services/menu-layout.spec.js'
import menuSquareSuite from './services/menu-square.spec.js'
import saveMenuSuite from './services/save-menu.spec.js'
import grownSheetSuite from './services/grown-sheet.spec.js'
import titleConfigSuite from './services/title-config.spec.js'
import titleMenuSuite from './services/title-menu.spec.js'
import pausedRunSuite from './scenes/paused-run.spec.js'
import virtualStickSuite from './services/virtual-stick.spec.js'
import soundBankSuite from './services/sound-bank.spec.js'
import soundRolesSuite from './services/sound-roles.spec.js'
import spriteValidatorSuite from './services/sprite.validator.spec.js'
import spriteInfoResolverSuite from './services/sprite-info.resolver.spec.js'
import strokeSamplesSuite from './services/stroke-samples.spec.js'
import strokeSessionSuite from './services/stroke-session.spec.js'
import terrainPaintServiceSuite from './services/terrain-paint.service.spec.js'
import tileEditTargetSuite from './services/tile-edit-target.spec.js'
import tileFillServiceSuite from './services/tile-fill.service.spec.js'
import tileGeometrySuite from './services/tile-geometry.spec.js'
import startTileSuite from './services/start-tile.spec.js'
import blockedTilesSuite from './services/blocked-tiles.spec.js'
import pieceFrameSuite from './services/piece-frame.spec.js'
import freeArrivalSuite from './services/free-arrival.spec.js'
import tileHolesSuite from './services/tile-holes.spec.js'
import hiddenOnSuite from './services/hidden-on.spec.js'
import tileSurfaceSuite from './services/tile-surface.spec.js'
import viewportInsetSuite from './services/viewport-inset.spec.js'
import wallHatchSuite from './services/wall-hatch.spec.js'
import rimmedRectangleSuite from './services/rimmed-rectangle.spec.js'
import wallHatchGraphicSuite from './services/wall-hatch-graphic.spec.js'
import wallOverlaySuite from './services/wall-overlay.spec.js'
import awarenessSuite from './sync/awareness.spec.js'
import sessionColoursSuite from './sync/session-colours.spec.js'
import chunkingSuite from './sync/chunking.spec.js'
import collabIntegrationSuite from './sync/collab-integration.spec.js'
import cursorThrottleSuite from './sync/cursor-throttle.spec.js'
import deviceGroupSuite from './sync/device-group.spec.js'
import deviceLineSuite from './sync/device-line.spec.js'
import somebodyAtTheDoorSuite from './sync/somebody-at-the-door.spec.js'
import plainNameSuite from './utils/plain-name.spec.js'
import guestSeatsSuite from './sync/guest-seats.spec.js'
import relayProtocolSuite from './sync/relay-protocol.spec.js'
import inboundLimitSuite from './sync/inbound-limit.spec.js'
import peerConnectSuite from './sync/peer-connect.spec.js'
import roomCodeSuite from './sync/room-code.spec.js'
import disconnectGraceSuite from './sync/disconnect-grace.spec.js'
import inMemoryTransportSuite from './sync/in-memory-transport.spec.js'
import opCategorySuite from './sync/op-category.spec.js'
import peerPulseSuite from './sync/peer-pulse.spec.js'
import peerSessionSuite from './sync/peer-session.spec.js'
import doorsSuite from './sync/doors.spec.js'
import gameAddressSuite from './sync/game-address.spec.js'
import socketSessionSuite from './sync/socket-session.spec.js'
import reachSuite from './sync/reach.spec.js'
import wayBackSuite from './sync/way-back.spec.js'
import wireDoorSuite from './sync/wire-door.spec.js'
import pendingIceBufferSuite from './sync/pending-ice-buffer.spec.js'
import opWatermarkSuite from './sync/op-watermark.spec.js'
import applyOperationSuite from './sync/apply-operation.spec.js'
import mapCopySuite from './sync/map-copy.spec.js'
import mapDigestSuite from './sync/map-digest.spec.js'
import engineSettledSuite from './engine/engine-settled.spec.js'
import projectOperationsSuite from './sync/project-operations.spec.js'
import receivedTakenSuite from './sync/received-taken.spec.js'
import projectSnapshotSuite from './sync/project-snapshot.spec.js'
import sessionControllerSuite from './sync/session-controller.spec.js'
import sessionProtocolSuite from './sync/session-protocol.spec.js'
import snapshotExchangeSuite from './sync/snapshot-exchange.spec.js'
import wireWordsSuite from './sync/wire-words.spec.js'
import projectPathsSuite from './sync/project-paths.spec.js'
import snapshotPathsSuite from './sync/snapshot-paths.spec.js'
import combatActionSuite from './systems/combat-action.spec.js'
import walkersSuite from './systems/walkers.spec.js'
import enemiesInARunSuite from './engine/enemies-in-a-run.spec.js'
import touchedInARunSuite from './engine/touched-in-a-run.spec.js'
import cornersInARunSuite from './engine/corners-in-a-run.spec.js'
import gamepadInARunSuite from './engine/gamepad-in-a-run.spec.js'
import seatsInARunSuite from './engine/seats-in-a-run.spec.js'
import heroesInOnePictureSuite from './engine/heroes-in-one-picture.spec.js'
import harvestAtRandomSuite from './engine/harvest-at-random.spec.js'
import harvestChildSuite from './engine/harvest-child.spec.js'
import harvestOverALineSuite from './engine/harvest-over-a-line.spec.js'
import pageTimeSuite from './engine/page-time.spec.js'
import bodyKeysSuite from './play-line/body-keys.spec.js'
import madeUpLineSuite from './play-line/made-up-line.spec.js'
import harvestForTwoSuite from './engine/harvest-for-two-in-a-run.spec.js'
import ledPastOthersInARunSuite from './engine/led-past-others-in-a-run.spec.js'
import beginningTogetherInARunSuite from './engine/beginning-together-in-a-run.spec.js'
import playAlongInARunSuite from './engine/play-along-in-a-run.spec.js'
import overACounterInARunSuite from './engine/over-a-counter-in-a-run.spec.js'
import counterSuite from './services/counter.spec.js'
import otherDevicesInARunSuite from './engine/other-devices-in-a-run.spec.js'
import heartsOfEachSuite from './engine/hearts-of-each-in-a-run.spec.js'
import hintsInARunSuite from './engine/hints-in-a-run.spec.js'
import sittingOutSuite from './engine/sitting-out-in-a-run.spec.js'
import whoseTurnInARunSuite from './engine/whose-turn-in-a-run.spec.js'
import howManyPlayInARunSuite from './engine/how-many-play-in-a-run.spec.js'
import whomItMeansInARunSuite from './engine/whom-it-means-in-a-run.spec.js'
import handOverSuite from './services/hand-over.spec.js'
import comingAndGoingSuite from './engine/coming-and-going.spec.js'
import severalHeroesInARunSuite from './engine/several-heroes-in-a-run.spec.js'
import unseenPlaceSuite from './services/unseen-place.spec.js'
import pointedInARunSuite from './engine/pointed-in-a-run.spec.js'
import slowFramesInARunSuite from './engine/slow-frames-in-a-run.spec.js'
import outOfSightInARunSuite from './engine/out-of-sight-in-a-run.spec.js'
import livingMapsInARunSuite from './engine/living-maps-in-a-run.spec.js'
import twoMapsInARunSuite from './engine/two-maps-in-a-run.spec.js'
import comesIntoSightSuite from './engine/comes-into-sight.spec.js'
import ontoAPlayedMapSuite from './engine/onto-a-played-map.spec.js'
import doorThatFailsSuite from './engine/door-that-fails.spec.js'
import heartsAcrossMapsSuite from './engine/hearts-across-maps.spec.js'
import doorsBesideTheScreenSuite from './engine/doors-beside-the-screen.spec.js'
import whereTheOthersAreSuite from './engine/where-the-others-are.spec.js'
import visitOfEachMapSuite from './engine/visit-of-each-map.spec.js'
import whoGoesThroughADoorSuite from './engine/who-goes-through-a-door.spec.js'
import builtBesideInARunSuite from './engine/built-beside-in-a-run.spec.js'
import toldByMapInARunSuite from './engine/told-by-map-in-a-run.spec.js'
import inSlicesSuite from './utils/in-slices.spec.js'
import mapHeldInARunSuite from './engine/map-held-in-a-run.spec.js'
import saveWithASceneElsewhereSuite from './engine/save-with-a-scene-elsewhere.spec.js'
import frameStepsSuite from './services/frame-steps.spec.js'
import edgeInARunSuite from './engine/edge-in-a-run.spec.js'
import twoHeroesInARunSuite from './engine/two-heroes-in-a-run.spec.js'
import bodyNameSuite from './services/body-name.spec.js'
import heroesSuite from './services/heroes.spec.js'
import fightInARunSuite from './engine/fight-in-a-run.spec.js'
import heldInARunSuite from './engine/held-in-a-run.spec.js'
import manyMapsInARunSuite from './engine/many-maps-in-a-run.spec.js'
import defeatedInARunSuite from './engine/defeated-in-a-run.spec.js'
import goneInARunSuite from './engine/gone-in-a-run.spec.js'
import givenOnceInARunSuite from './engine/given-once-in-a-run.spec.js'
import friendInARunSuite from './engine/friend-in-a-run.spec.js'
import friendFightInARunSuite from './engine/friend-fight-in-a-run.spec.js'
import enemyHeartsSystemSuite from './systems/enemy-hearts.system.spec.js'
import enemyHeartsSuite from './services/enemy-hearts.spec.js'
import clearWaySuite from './services/clear-way.spec.js'
import walkWaySuite from './services/walk-way.spec.js'
import roundCornerSuite from './services/round-corner.spec.js'
import againInARunSuite from './engine/again-in-a-run.spec.js'
import friendsInARunSuite from './engine/friends-in-a-run.spec.js'
import speakerInFrontSuite from './services/speaker-in-front.spec.js'
import talkingInARunSuite from './engine/talking-in-a-run.spec.js'
import askedInAnAnswerSuite from './engine/question-in-an-answer.spec.js'
import answersInARunSuite from './engine/answers-in-a-run.spec.js'
import questionsSuite from './format/questions.spec.js'
import abilitiesSuite from './entity/abilities.spec.js'
import enemyLevelSuite from './entity/enemy-level.spec.js'
import canTalkSuite from './entity/can-talk.spec.js'
import needsWordsSuite from './entity/needs-words.spec.js'
import personUsagesSuite from './format/person-usages.spec.js'
import hitEffectSuite from './systems/hit-effect.system.spec.js'
import hitStepSuite from './services/hit-step.spec.js'
import lungeSuite from './systems/lunge.system.spec.js'
import figureLayersSuite from './systems/figure-layers.system.spec.js'
import figurePointsSuite from './services/figure-points.spec.js'
import setPointsSuite from './services/set-points.spec.js'
import gearPictureSuite from './game-systems/gear-picture.spec.js'
import heldPictureSuite from './services/held-picture.spec.js'
import gearLookSuite from './systems/gear-look.system.spec.js'
import dressedPeopleSuite from './systems/dressed-people.spec.js'
import hatPictureSuite from './services/hat-picture.spec.js'
import wornPictureSuite from './services/worn-picture.spec.js'
import heroPictureSuite from './services/hero-picture.spec.js'
import speakingFiguresSuite from './services/speaking-figures.spec.js'
import talkPlaceSuite from './services/talk-place.spec.js'
import askStateSuite from './services/ask-state.spec.js'
import dialogueStateSuite from './services/dialogue-state.spec.js'
import uiAnchorSuite from './services/ui-anchor.spec.js'
import uiInsetSuite from './services/ui-inset.spec.js'
import flagWriteSuite from './services/flag-write.spec.js'
import inventoryWriteSuite from './services/inventory-write.spec.js'
import talkFrontSystemSuite from './systems/talk-front.system.spec.js'
import spokenNamesSuite from './systems/spoken-names.spec.js'
import dialogueSpeakSuite from './systems/dialogue-speak.spec.js'
import eventActionSystemSuite from './systems/event-action.system.spec.js'
import actionBlocksSuite from './systems/action-blocks.spec.js'
import callRoutineSuite from './systems/call-routine.spec.js'
import cameraControlSuite from './systems/camera-control.system.spec.js'
import cameraLookAtSuite from './systems/camera-look-at.spec.js'
import moveRouteActionSuite from './systems/move-route-action.spec.js'
import moveRoutePathSuite from './services/move-route-path.spec.js'
import runConditionStateSuite from './services/run-condition-state.spec.js'
import equipmentSystemSuite from './systems/equipment.system.spec.js'
import inventorySystemSuite from './systems/inventory.system.spec.js'
import bagMenuSuite from './services/bag-menu.spec.js'
import itemUseSuite from './systems/item-use.spec.js'
import shippedScenesSuite from './systems/shipped-scenes.spec.js'
import harvestSuite from './systems/harvest.spec.js'
import harvestFeastSuite from './systems/harvest-feast.spec.js'
import harvestForSeveralSuite from './systems/harvest-for-several.spec.js'
import harvestForestSuite from './systems/harvest-forest.spec.js'
import harvestGlasshouseSuite from './systems/harvest-glasshouse.spec.js'
import harvestRoomsSuite from './systems/harvest-rooms.spec.js'
import harvestPeopleSuite from './systems/harvest-people.spec.js'
import harvestSmallAnswersSuite from './systems/harvest-small-answers.spec.js'
import harvestToLiftSuite from './systems/harvest-to-lift.spec.js'
import harvestShowsSuite from './systems/harvest-shows.spec.js'
import looksOnSuite from './systems/looks-on.spec.js'
import outOfSightSuite from './systems/out-of-sight.spec.js'
import pointerGestureSuite from './systems/pointer-gesture.system.spec.js'
import skipSceneSuite from './systems/skip-scene.spec.js'
import whatCrossesSuite from './play-line/what-crosses.spec.js'
import playingAlongInARunSuite from './engine/playing-along-in-a-run.spec.js'
import guestBagInARunSuite from './engine/guest-bag-in-a-run.spec.js'
import guestSkipInARunSuite from './engine/guest-skip-in-a-run.spec.js'
import guestMenuInARunSuite from './engine/guest-menu-in-a-run.spec.js'
import seatWaitsInARunSuite from './engine/seat-waits-in-a-run.spec.js'
import backOnTheirOwnMapSuite from './engine/back-on-their-own-map.spec.js'
import twoHereAfterACrashSuite from './engine/two-here-after-a-crash.spec.js'
import runGoesOnSuite from './engine/run-goes-on.spec.js'
import waitingForTheNextRunSuite from './engine/waiting-for-the-next-run.spec.js'
import buildingInARunSuite from './engine/building-in-a-run.spec.js'
import keptByAnEditSuite from './engine/kept-by-an-edit-in-a-run.spec.js'
import builtElsewhereInARunSuite from './engine/built-elsewhere-in-a-run.spec.js'
import chooseInARunSuite from './engine/choose-in-a-run.spec.js'
import handsOnTheMapSuite from './engine/hands-on-the-map.spec.js'
import talkingAlongInARunSuite from './engine/talking-along-in-a-run.spec.js'
import lookedOnInARunSuite from './engine/looked-on-in-a-run.spec.js'
import whoseEyesSuite from './services/whose-eyes.spec.js'
import engineBusSuite from './utils/engine-bus.spec.js'
import eventReachSuite from './utils/event-reach.spec.js'
import twoMapsAliveSuite from './play-line/two-maps-alive.spec.js'
import aLedPictureSuite from './play-line/a-led-picture.spec.js'
import glideSuite from './play-line/glide.spec.js'
import goneAgainSuite from './play-line/gone-again.spec.js'
import editsInOrderSuite from './play-line/edits-in-order.spec.js'
import ledEditSuite from './play-line/led-edit.spec.js'
import handsSuite from './play-line/hands.spec.js'
import handsOverALineSuite from './play-line/hands-over-a-line.spec.js'
import joiningInATalkSuite from './play-line/joining-in-a-talk.spec.js'
import longMessagesSuite from './play-line/long-messages.spec.js'
import lookingOnSuite from './play-line/looking-on.spec.js'
import marksSuite from './play-line/marks.spec.js'
import messagesSuite from './play-line/messages.spec.js'
import openMomentsSuite from './play-line/open-moments.spec.js'
import playClockSuite from './play-line/play-clock.spec.js'
import sceneWatchSuite from './play-line/scene-watch.spec.js'
import wordsInEveryLanguageSuite from './systems/words-in-every-language.spec.js'
import skinnedTextSuite from './systems/skinned-text.spec.js'
import hudSuite from './systems/hud.system.spec.js'
import hudChoicesSuite from './services/hud-choices.spec.js'
import hudLayoutSuite from './services/hud-layout.spec.js'
import actionWordSuite from './services/action-word.spec.js'
import actionPromptSuite from './systems/action-prompt.system.spec.js'
import attackHintSuite from './systems/attack-hint.system.spec.js'
import walkHintSuite from './systems/walk-hint.system.spec.js'
import syncSpriteSetsSuite from './resource/sync-sprite-sets.spec.js'
import skipControlSuite from './systems/skip-control.system.spec.js'
import touchControlSuite from './systems/touch-control.system.spec.js'
import menuSystemSuite from './systems/menu.system.spec.js'
import saveMenuSystemSuite from './systems/save-menu.system.spec.js'
import titleSystemSuite from './systems/title.system.spec.js'
import endingSystemSuite from './systems/ending.system.spec.js'
import creditsPagesSuite from './services/credits-pages.spec.js'
import shownCreditsSuite from './services/shown-credits.spec.js'
import gameOverSuite from './systems/game-over.system.spec.js'
import questionInAnAnswerSuite from './systems/question-in-an-answer.spec.js'
import runEndSuite from './systems/run-end.spec.js'
import triggerSystemSuite from './systems/trigger.system.spec.js'
import economySuite from './systems/economy.spec.js'
import itemPickupSystemSuite from './systems/item-pickup.system.spec.js'
import hoverOverlaysSuite from './systems/hover-overlays.spec.js'
import mapEdgeSuite from './systems/map-edge.system.spec.js'
import hoverOverlaysMapSuite from './systems/hover-overlays.map.spec.js'
import hoverInRunSuite from './systems/hover-in-run.spec.js'
import inputSystemSuite from './systems/input.system.spec.js'
import actorTileSuite from './services/actor-tile.spec.js'
import playerSystemSuite from './systems/player.system.spec.js'
import beginningInARunSuite from './engine/beginning-in-a-run.spec.js'
import lockWordsSuite from './services/lock-words.spec.js'
import gatePictureSuite from './services/gate-picture.spec.js'
import solidThingSystemSuite from './systems/solid-thing.system.spec.js'
import npcMovementSystemSuite from './systems/npc-movement.system.spec.js'
import moveRouteSuite from './types/data/move-route.spec.js'
import moveRouteSystemSuite from './systems/move-route.system.spec.js'
import routeOverlaySystemSuite from './systems/route-overlay.system.spec.js'
import selectionHighlightSystemSuite from './systems/selection-highlight.system.spec.js'
import stateSystemSuite from './systems/state.system.spec.js'
import audioSystemSuite from './systems/audio.system.spec.js'
import statsSystemSuite from './systems/stats.system.spec.js'
import systemLifetimeSuite from './systems/system-lifetime.spec.js'
import tileEditorSystemSuite from './systems/tile-editor.system.spec.js'
import walkOnTileSuite from './systems/walk-on-tile.system.spec.js'
import swimSuite from './systems/swim.system.spec.js'
import sunkAnimationSuite from './services/sunk-animation.spec.js'
import engineDisposeSuite from './engine-dispose.spec.js'
import graphicsRecoverySuite from './engine/graphics-recovery.plugin.spec.js'
import spriteEdgeSuite from './engine/sprite-edge.plugin.spec.js'
import standingInARunSuite from './engine/standing-in-a-run.spec.js'
import savedInWaterInARunSuite from './engine/saved-in-water-in-a-run.spec.js'
import savedOnAHomeInARunSuite from './engine/saved-on-a-home-in-a-run.spec.js'
import swimmingInARunSuite from './engine/swimming-in-a-run.spec.js'
import drawingARoundSuite from './engine/drawing-a-round.spec.js'
import drawingAWaySuite from './engine/drawing-a-way.spec.js'
import figuresInARunSuite from './engine/figures-in-a-run.spec.js'
import comingNearInARunSuite from './engine/coming-near-in-a-run.spec.js'
import lookUpInARunSuite from './engine/look-up-in-a-run.spec.js'
import headSignInARunSuite from './engine/head-sign-in-a-run.spec.js'
import gaitSuite from './utils/gait.spec.js'
import gateInARunSuite from './engine/gate-in-a-run.spec.js'
import tracesSuite from './services/traces.spec.js'
import traceInARunSuite from './engine/trace-in-a-run.spec.js'
import runRecordSuite from './utils/run-record.spec.js'
import actorDepthSuite from './services/actor-depth.spec.js'
import depthSortSuite from './services/depth-sort.spec.js'
import depthSortSystemSuite from './systems/depth-sort.system.spec.js'
import objectSpawnSystemSuite from './systems/object-spawn.system.spec.js'
import textLayoutSuite from './services/text-layout.spec.js'
import fontMetricsSuite from './services/font-metrics.spec.js'
import pixelFontSuite from './services/pixel-font.spec.js'
import pixelTextSuite from './services/pixel-text.spec.js'
import clearColourSuite from './services/clear-colour.spec.js'
import localizedTextSuite from './types/data/localized-text.spec.js'
import objectSystemSuite from './types/data/object-system.spec.js'
import languagesValidationSuite from './format/languages-validation.spec.js'
import skinSheetSuite from './services/skin-sheet.spec.js'
import skinFileSuite from './services/skin-file.spec.js'
import receivedFileSuite from './services/received-file.spec.js'
import skinPictureSuite from './services/skin-picture.spec.js'
import windowRasterSuite from './services/window-raster.spec.js'
import zoneCellsSuite from './services/zone-cells.spec.js'
import rectangleUploadSuite from './engine/rectangle-upload.plugin.spec.js'
import zoneEditingSuite from './systems/zone-editing.spec.js'
import zoneOperationsSuite from './engine/zone-operations.spec.js'
import sceneSkinSuite from './services/scene-skin.spec.js'
import hudRasterSuite from './services/hud-raster.spec.js'
import uiSkinSuite from './services/ui-skin.spec.js'
import uiScreenSuite from './services/ui-screen.spec.js'
import widestPictureSuite from './services/widest-picture.spec.js'
import pictureLayoutSuite from './services/picture-layout.spec.js'
import fixedPictureSuite from './systems/fixed-picture.spec.js'
import strokeInProgressSuite from './systems/stroke-in-progress.spec.js'
import projectRunSuite from './engine/project-run.spec.js'
import skinChangeSuite from './engine/skin-change.spec.js'
import projectTextsSuite from './format/project-texts.spec.js'
import renameThingSuite from './format/rename-thing.spec.js'
import writeTextSuite from './format/write-text.spec.js'
import pixelScaleSuite from './utils/pixel-scale.spec.js'
import jsonEditSuite from './utils/json-edit.spec.js'
import groupCameraSuite from './utils/group-camera.spec.js'
import playCameraSuite from './utils/play-camera.spec.js'
import gamepadSuite from './utils/gamepad.spec.js'
import comingInSuite from './utils/coming-in.spec.js'
import knownPadsSuite from './utils/known-pads.spec.js'
import seatNewsSuite from './utils/seat-news.spec.js'
import seatsSuite from './utils/seats.spec.js'
import playersSuite from './utils/players.spec.js'
import heroMarkSystemSuite from './systems/hero-mark.system.spec.js'
import heroMarkPlacesSuite from './services/hero-mark-places.spec.js'
import playerColoursSuite from './services/player-colours.spec.js'
import pieceRowSuite from './services/piece-row.spec.js'
import pictureAxisSuite from './services/picture-axis.spec.js'
import pictureInkSuite from './services/picture-ink.spec.js'
import mapInReachSuite from './services/map-in-reach.spec.js'
import playerInputSuite from './utils/player-input.spec.js'
import spriteSetUtilsSuite from './utils/sprite-set.utils.spec.js'
import subscriptionRegistrySuite from './utils/subscription-registry.spec.js'
import zoomSuite from './utils/zoom.spec.js'
import zoomBorderSuite from './utils/zoom-border.spec.js'

const PARTS = {
  first: {
    bodyNameSuite,
    heroesSuite,
    twoHeroesInARunSuite,
    sceneToItsEndInARunSuite,
    thingsInARunSuite,
    carryInARunSuite,
    readAndLiftSuite,
    leftBehindInARunSuite,
    throwAtAnEnemySuite,
    raisedHandsSuite,
    carriedLookSuite,
    seenStarsSuite,
    brokenLookSuite,
    droppedLookSuite,
    viewModeControllerSuite,
    editOperationsSuite,
    objectPreviewSuite,
    startFlagSuite,
    projectScreenLoaderSuite,
    loadSpriteSetsSuite,
    openWithMissingFilesSuite,
    mapEntriesSuite,
    unreadEntriesSuite,
    unreadPiecesSuite,
    buildingPullSuite,
    pieceGesturesSuite,
    gestureCutShortSuite,
    mapPieceSuite,
    tallPieceSuite,
    sheetPieceSuite,
    paintTileCommandSuite,
    resizeMapCommandSuite,
    objectPlacementCommandSuite,
    entityRegistrySuite,
    gameSystemUsesSuite,
    actionsSpecSuite,
    entityPlacementGraphicSuite,
    migrateAnimationsSuite,
    migrateDefinitionsSuite,
    migrateFlagsSuite,
    projectRecordSuite,
    sendBacklogSuite,
    remoteSelectionSuite,
    itemOperationsSuite,
    actionEndsSuite,
    routinesSuite,
    nameTextSuite,
    taskOperationsSuite,
    mapMusicValidationSuite,
    mapMoodValidationSuite,
    boundsDerivationSuite,
    mapBoundsSuite,
    mapContinueSuite,
    terrainSampleSuite,
    bridgeSuite,
    tileCollisionSuite,
    placementPickingSuite,
    spriteValidatorSuite,
    strokeSamplesSuite,
    terrainPaintServiceSuite,
    tileEditTargetSuite,
    wallHatchSuite,
    historyRevealSuite,
    savingARunSuite,
    listNobodySetOffSuite,
    loadingARunSuite,
    saveFileSuite,
    saveStoreSuite,
    saveSnapshotSuite,
    menuBuildSuite,
    newsClockSuite,
    playAlongMenuSuite,
    otherDevicesMenuSuite,
    optionsMenuSuite,
    layerOrderSuite,
    awarenessSuite,
    sessionColoursSuite,
    cursorThrottleSuite,
    peerPulseSuite,
    applyOperationSuite,
    mapCopySuite,
    mapDigestSuite,
    sessionProtocolSuite,
    snapshotExchangeSuite,
    wireWordsSuite,
    projectPathsSuite,
    inputSystemSuite,
    inventoryWriteSuite,
    cameraLookAtSuite,
    dialogueSpeakSuite,
    talkFrontSystemSuite,
    spokenNamesSuite,
    skipSceneSuite,
    hudSuite,
    hudLayoutSuite,
    menuSystemSuite,
    titleSystemSuite,
    gameOverSuite,
    audioSystemSuite,
    statsSystemSuite,
    systemLifetimeSuite,
    walkersSuite,
    walkOnTileSuite,
    sunkAnimationSuite,
    spriteEdgeSuite,
    pixelFontSuite,
    clearColourSuite,
    strokeInProgressSuite,
    rectangleUploadSuite,
    sceneSkinSuite,
    hudRasterSuite,
    jsonEditSuite,
    playCameraSuite,
    gamepadSuite,
    seatsSuite,
    seatNewsSuite,
    comingInSuite,
    knownPadsSuite,
    playersSuite,
    heroMarkPlacesSuite,
    playerColoursSuite,
    mapInReachSuite,
    editorCameraSuite,
    pictureAxisSuite,
    pictureInkSuite,
    pieceRowSuite,
    playerInputSuite,
    zoomSuite,
    zoomBorderSuite,
    routeOverlaySystemSuite,
  },
  second: {
    registrySuite,
    footprintSuite,
    collisionRegionsSuite,
    pointerSynthesisSuite,
    sceneSwapSuite,
    zoneCommandSuite,
    mapFloorCommandSuite,
    layerOrderCommandSuite,
    gameSystemsCatalogueSuite,
    conditionSuite,
    entityDataAccessSuite,
    entityDisclosureSuite,
    entityRoundSuite,
    entitySpawnPlacementSuite,
    creditsValidationSuite,
    flagUsagesSuite,
    migrateItemsSuite,
    migrateLayersSuite,
    oldGamesSuite,
    itemsSuite,
    playerNewsSystemSuite,
    taskSystemSuite,
    flagSystemSuite,
    tasksInARunSuite,
    gainsInARunSuite,
    saveNewsInARunSuite,
    firstStepsMarkSuite,
    sampleLayersSuite,
    shadowFoldSuite,
    spriteSoliditySuite,
    terrainSuite,
    terrainPresetsSuite,
    tileGeometrySuite,
    startTileSuite,
    blockedTilesSuite,
    freeArrivalSuite,
    pieceFrameSuite,
    tileHolesSuite,
    hiddenOnSuite,
    tileSurfaceSuite,
    rimmedRectangleSuite,
    wallHatchGraphicSuite,
    nextPictureSuite,
    planeTileMapSuite,
    tileGraphicsSuite,
    editFlashSuite,
    foundMarkSuite,
    assistantPresenceSuite,
    restartInARunSuite,
    indexedDbSaveStoreSuite,
    memorySaveStoreSuite,
    partingSaveStoreSuite,
    nameTagSuite,
    builtinSoundsSuite,
    skipOfferSuite,
    virtualStickSuite,
    floodFillSuite,
    collabIntegrationSuite,
    deviceGroupSuite,
    deviceLineSuite,
    somebodyAtTheDoorSuite,
    plainNameSuite,
    relayProtocolSuite,
    inboundLimitSuite,
    peerConnectSuite,
    roomCodeSuite,
    disconnectGraceSuite,
    pendingIceBufferSuite,
    snapshotPathsSuite,
    flagWriteSuite,
    moveRouteActionSuite,
    equipmentSystemSuite,
    inventorySystemSuite,
    bagMenuSuite,
    itemPickupSystemSuite,
    shippedScenesSuite,
    outOfSightSuite,
    wordsInEveryLanguageSuite,
    whatCrossesSuite,
    whoseEyesSuite,
    engineBusSuite,
    eventReachSuite,
    glideSuite,
    longMessagesSuite,
    marksSuite,
    messagesSuite,
    playClockSuite,
    sceneWatchSuite,
    bodyKeysSuite,
    hudChoicesSuite,
    attackHintSuite,
    walkHintSuite,
    questionInAnAnswerSuite,
    runEndSuite,
    triggerSystemSuite,
    hoverOverlaysSuite,
    mapEdgeSuite,
    moveRouteSuite,
    stateOverlaySuite,
    fightInARunSuite,
    heldInARunSuite,
    manyMapsInARunSuite,
    savedInWaterInARunSuite,
    savedOnAHomeInARunSuite,
    swimmingInARunSuite,
    figuresInARunSuite,
    comingNearInARunSuite,
    lookUpInARunSuite,
    headSignInARunSuite,
    tracesSuite,
    traceInARunSuite,
    depthSortSystemSuite,
    textLayoutSuite,
    pixelTextSuite,
    localizedTextSuite,
    zoneCellsSuite,
    stopInARunSuite,
    stopKeepsThePlaceSuite,
    zoneOperationsSuite,
    uiScreenSuite,
    widestPictureSuite,
    projectRunSuite,
    subscriptionRegistrySuite,
    builtBesideInARunSuite,
    toldByMapInARunSuite,
  },
  third: {
    commandHistorySuite,
    collisionModeSuite,
    runtimeModeSuite,
    editorSessionSuite,
    screenCoordinatesSuite,
    layerFlagCommandSuite,
    gameSaveStateSuite,
    gameSystemsRegistrySuite,
    entityValidateSuite,
    arrivalsSuite,
    routineUsagesSuite,
    routineOperationsSuite,
    taskListSuite,
    tasksValidationSuite,
    objectSystemValidationSuite,
    mapZonesValidationSuite,
    mapResourceSuite,
    projectFileSuite,
    spriteSetPictureSuite,
    tileShapeDraftSuite,
    buildingSuite,
    sheetBuildingSuite,
    paintedThingsSuite,
    tileStampSuite,
    placementGeometrySuite,
    mirroredSideSuite,
    playerCharacterSuite,
    regionGraphicSuite,
    spriteInfoResolverSuite,
    strokeSessionSuite,
    viewportInsetSuite,
    dragRouterSuite,
    agentMapDataSuite,
    soundCueSuite,
    footstepSoundSuite,
    musicPlanSuite,
    skipPolicySuite,
    saveMenuSuite,
    playedMoodSuite,
    playedMusicSuite,
    grownSheetSuite,
    titleConfigSuite,
    layerFlagEventSuite,
    chunkingSuite,
    peerSessionSuite,
    doorsSuite,
    gameAddressSuite,
    socketSessionSuite,
    reachSuite,
    wayBackSuite,
    wireDoorSuite,
    projectSnapshotSuite,
    receivedTakenSuite,
    sessionControllerSuite,
    askStateSuite,
    speakingFiguresSuite,
    talkPlaceSuite,
    uiInsetSuite,
    eventActionSystemSuite,
    actionBlocksSuite,
    callRoutineSuite,
    cameraControlSuite,
    itemUseSuite,
    economySuite,
    actionWordSuite,
    skipControlSuite,
    endingSystemSuite,
    actorTileSuite,
    playerSystemSuite,
    solidThingSystemSuite,
    lockWordsSuite,
    gatePictureSuite,
    beginningInARunSuite,
    moveRouteSystemSuite,
    combatActionSuite,
    cornersInARunSuite,
    gamepadInARunSuite,
    seatsInARunSuite,
    hintsInARunSuite,
    unseenPlaceSuite,
    pointedInARunSuite,
    slowFramesInARunSuite,
    inSlicesSuite,
    mapHeldInARunSuite,
    saveWithASceneElsewhereSuite,
    frameStepsSuite,
    edgeInARunSuite,
    defeatedInARunSuite,
    givenOnceInARunSuite,
    goneInARunSuite,
    swimSuite,
    engineDisposeSuite,
    graphicsRecoverySuite,
    languagesValidationSuite,
    skinFileSuite,
    receivedFileSuite,
    skinPictureSuite,
    uiSkinSuite,
    pictureLayoutSuite,
    skinChangeSuite,
    projectTextsSuite,
    renameThingSuite,
    writeTextSuite,
    spriteSetUtilsSuite,
    selectionHighlightSystemSuite,
  },
  fourth: {
    layerLifecycleCommandSuite,
    layerContentCommandSuite,
    tilemapPlaneSuite,
    entityConvertSuite,
    entityPlacementOverridesSuite,
    flagOperationsSuite,
    itemUsagesSuite,
    soundUsagesSuite,
    characterAnimationsSuite,
    mapEditsSuite,
    terrainDetectSuite,
    layerVisibilitySuite,
    placementIdSuite,
    regionGeometrySuite,
    tileFillServiceSuite,
    wallOverlaySuite,
    editorViewFlagsSuite,
    peerEditFlashSuite,
    saveRefusalSuite,
    sceneUnderWaySuite,
    audioServiceSuite,
    endStreamSuite,
    audioMixSuite,
    playerOptionsSuite,
    moodGraphicSuite,
    moodPlanSuite,
    skipLayoutSuite,
    touchLayoutSuite,
    menuLayoutSuite,
    menuSquareSuite,
    playedOptionsSuite,
    titleMenuSuite,
    pausedRunSuite,
    soundBankSuite,
    soundRolesSuite,
    tileHistorySuite,
    tileHistoryCopySuite,
    tileChunksSuite,
    pictureStepsSuite,
    movingSpriteSuite,
    readyStepsSuite,
    sharedCanvasSuite,
    inMemoryTransportSuite,
    opCategorySuite,
    opWatermarkSuite,
    engineSettledSuite,
    projectOperationsSuite,
    dialogueStateSuite,
    uiAnchorSuite,
    moveRoutePathSuite,
    runConditionStateSuite,
    pointerGestureSuite,
    skinnedTextSuite,
    actionPromptSuite,
    syncSpriteSetsSuite,
    touchControlSuite,
    saveMenuSystemSuite,
    creditsPagesSuite,
    shownCreditsSuite,
    hoverOverlaysMapSuite,
    hoverInRunSuite,
    npcMovementSystemSuite,
    stateSystemSuite,
    enemiesInARunSuite,
    touchedInARunSuite,
    friendInARunSuite,
    friendsInARunSuite,
    friendsOfTwoSuite,
    leftThingsSuite,
    leftThingsInARunSuite,
    againInARunSuite,
    clearWaySuite,
    walkWaySuite,
    counterSuite,
    roundCornerSuite,
    friendFightInARunSuite,
    personUsagesSuite,
    talkingInARunSuite,
    askedInAnAnswerSuite,
    answersInARunSuite,
    questionsSuite,
    speakerInFrontSuite,
    abilitiesSuite,
    enemyLevelSuite,
    canTalkSuite,
    needsWordsSuite,
    hitEffectSuite,
    lungeSuite,
    gearPictureSuite,
    heldPictureSuite,
    gearLookSuite,
    dressedPeopleSuite,
    hatPictureSuite,
    wornPictureSuite,
    heroPictureSuite,
    figureLayersSuite,
    figurePointsSuite,
    setPointsSuite,
    hitStepSuite,
    enemyHeartsSuite,
    enemyHeartsSystemSuite,
    tileEditorSystemSuite,
    standingInARunSuite,
    drawingARoundSuite,
    drawingAWaySuite,
    gaitSuite,
    gateInARunSuite,
    runRecordSuite,
    twoMapsAliveSuite,
    actorDepthSuite,
    depthSortSuite,
    objectSpawnSystemSuite,
    fontMetricsSuite,
    skinSheetSuite,
    windowRasterSuite,
    editHistoriesSuite,
    stepsOfAMapSuite,
    zoneEditingSuite,
    fixedPictureSuite,
    objectSystemSuite,
    freeCornersSuite,
    playCameraStrategySuite,
    pixelScaleSuite,
    groupCameraSuite,
    heroMarkSystemSuite,
  },
  // "Runaway Harvest", one scene after the other.
  harvest: {
    harvestSuite,
    harvestForestSuite,
    harvestGlasshouseSuite,
    harvestPeopleSuite,
    harvestSmallAnswersSuite,
  },
  // Its longest scene, and the stage that plays any of them.
  feast: {
    harvestFeastSuite,
    harvestRoomsSuite,
    harvestForSeveralSuite,
    stageSuite,
    stageHandsSuite,
    stageWordsSuite,
  },
  // Two devices and one run: who looks on, and who is away for a while.
  lookingOn: {
    lookingOnSuite,
    joiningInATalkSuite,
    aLedPictureSuite,
    lookedOnInARunSuite,
    runGoesOnSuite,
    backOnTheirOwnMapSuite,
    waitingForTheNextRunSuite,
    buildingAloneInARunSuite,
    buildingInARunSuite,
    keptByAnEditSuite,
    builtElsewhereInARunSuite,
    chooseInARunSuite,
    handsOnTheMapSuite,
    looksOnSuite,
    goneAgainSuite,
    editsInOrderSuite,
    ledEditSuite,
    openMomentsSuite,
  },
  // Two devices and one run: who plays along.
  playingAlong: {
    playingAlongInARunSuite,
    guestBagInARunSuite,
    guestMenuInARunSuite,
    guestSkipInARunSuite,
    seatWaitsInARunSuite,
    talkingAlongInARunSuite,
    handsSuite,
    handsOverALineSuite,
    guestSeatsSuite,
  },
  // Several at one device, on one map and on two.
  severalHeroes: {
    heroesInOnePictureSuite,
    severalHeroesInARunSuite,
    ledPastOthersInARunSuite,
    beginningTogetherInARunSuite,
    twoHereAfterACrashSuite,
    playAlongInARunSuite,
    otherDevicesInARunSuite,
    overACounterInARunSuite,
    heartsOfEachSuite,
    sittingOutSuite,
    whoseTurnInARunSuite,
    howManyPlayInARunSuite,
    whomItMeansInARunSuite,
    handOverSuite,
    comingAndGoingSuite,
    outOfSightInARunSuite,
    livingMapsInARunSuite,
    twoMapsInARunSuite,
    comesIntoSightSuite,
    ontoAPlayedMapSuite,
    doorThatFailsSuite,
    heartsAcrossMapsSuite,
    doorsBesideTheScreenSuite,
    visitOfEachMapSuite,
    whoGoesThroughADoorSuite,
    whereTheOthersAreSuite,
  },
  // Each plays a whole game, or much of it.
  forTwo: { harvestForTwoSuite, harvestShowsSuite, harvestToLiftSuite },
  atRandom: { harvestAtRandomSuite },
  carried: { carryAtRandomSuite, carryOverALineSuite, ownLoadSuite },
  overALine: { harvestChildSuite, harvestOverALineSuite, madeUpLineSuite, pageTimeSuite },
}

declare const process: { env: Record<string, string | undefined> }

// Unset (a plain `gjsify test`) runs every part in this one process.
const part = process.env.PIXELRPG_TEST_PART
if (part && !Object.hasOwn(PARTS, part)) throw new Error(`no test part "${part}"`)
run(part ? PARTS[part as keyof typeof PARTS] : Object.assign({}, ...Object.values(PARTS)))
