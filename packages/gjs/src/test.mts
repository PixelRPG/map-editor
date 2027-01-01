// NOTE: HAND-MAINTAINED — `gjsify test` runs only the suites imported +
// passed to `run()` here, not every `*.spec.ts` on disk (enforced by the
// root `check:specs` guard). Only GTK-free modules can be tested HERE:
// the widget classes subclass `Gtk.Widget`, so a spec that imports one
// would pull `gi://Gtk` into the node test bundle and fail to load — and
// a lazily imported one still hoists its `gettext` / `gi://` externals
// to the top of the single-file node bundle. Colocate pure logic in a
// GTK-free module (e.g. `map-preview.geometry.ts`) and test it here; a
// suite that needs a real widget goes in `test.display.mts`, which only
// the GJS runtime runs.
// MUST stay the first import — read the module's comment.
import '@pixelrpg/engine/node-test-globals'
import '@pixelrpg/engine/needs-test-home'
import { run } from '@gjsify/unit'

import findWordsSuite from './utils/find-words.spec.js'
import hasDisplaySuite from './utils/has-display.gjs.spec.js'
import placeholdersSuite from './utils/placeholders.spec.js'
import uiLocaleSuite from './utils/ui-locale.spec.js'
import addAnimationDialogModelSuite from './widgets/cast/add-animation-dialog.model.spec.js'
import animationCellModelSuite from './widgets/cast/animation-cell.model.spec.js'
import animationDraftSuite from './widgets/cast/animation-draft.spec.js'
import animationSequenceSuite from './widgets/cast/animation-sequence.spec.js'
import characterAnimationSuite from './widgets/cast/character-animation.spec.js'
import paperSuite from './widgets/cast/paper.model.spec.js'
import drawnFigureSuite from './widgets/cast/drawn-figure.model.spec.js'
import drawingSuite from './widgets/cast/drawing.model.spec.js'
import figurePointsSuite from './widgets/cast/figure-points.model.spec.js'
import figureGuessSuite from './widgets/cast/figure-guess.spec.js'
import naturalSizeSuite from './sprite/objects/natural-size.spec.js'
import sheetGuessSuite from './widgets/cast/sheet-guess.spec.js'
import spriteSetImportModelSuite from './widgets/cast/sprite-set-import.model.spec.js'
import atlasCameraSuite from './widgets/editor/atlas-camera.spec.js'
import atlasCanvasGeometrySuite from './widgets/editor/atlas-canvas.geometry.spec.js'
import atlasLayoutSuite from './widgets/editor/atlas-layout.spec.js'
import atlasOverviewGeometrySuite from './widgets/editor/atlas-overview.geometry.spec.js'
import bakeCacheSuite from './widgets/editor/bake-cache.spec.js'
import bakeQueueSuite from './widgets/editor/bake-queue.spec.js'
import bespokeEditorsModelSuite from './widgets/editor/bespoke-editors.model.spec.js'
import brushBadgeGeometrySuite from './widgets/editor/brush-badge.geometry.spec.js'
import chromeStagesSuite from './widgets/editor/chrome-stages.spec.js'
import componentInspectorModelSuite from './widgets/editor/component-inspector.model.spec.js'
import textLanguageModelSuite from './widgets/editor/text-language.model.spec.js'
import undoWordsSuite from './widgets/editor/undo-words.spec.js'
import textListModelSuite from './widgets/editor/text-list.model.spec.js'
import depthGlyphGeometrySuite from './widgets/editor/depth-glyph.geometry.spec.js'
import whatAnEditKeepsSuite from './widgets/editor/what-an-edit-keeps.spec.js'
import doorTargetModelSuite from './widgets/editor/door-target.model.spec.js'
import entityComponentsEditorModelSuite from './widgets/editor/entity-components-editor.model.spec.js'
import conditionModelSuite from './widgets/editor/condition-model.spec.js'
import whomItMeansSuite from './widgets/editor/whom-it-means.model.spec.js'
import handOverModelSuite from './widgets/editor/hand-over.model.spec.js'
import eventActionModelSuite from './widgets/editor/event-action-model.spec.js'
import actionCrumbsModelSuite from './widgets/editor/action-crumbs.model.spec.js'
import actionListPathModelSuite from './widgets/editor/action-list-path.model.spec.js'
import flagPickerModelSuite from './widgets/editor/flag-picker.model.spec.js'
import itemPickerModelSuite from './widgets/editor/item-picker.model.spec.js'
import routinePickerModelSuite from './widgets/editor/routine-picker.model.spec.js'
import cameraLookModelSuite from './widgets/editor/camera-look.model.spec.js'
import thingPickerModelSuite from './widgets/editor/thing-picker.model.spec.js'
import personPickerModelSuite from './widgets/editor/person-picker.model.spec.js'
import questionPickerModelSuite from './widgets/editor/question-picker.model.spec.js'
import pictureForNameModelSuite from './widgets/editor/picture-for-name.model.spec.js'
import gateLockModelSuite from './widgets/editor/gate-lock.model.spec.js'
import doorLockModelSuite from './widgets/editor/door-lock.model.spec.js'
import lootModelSuite from './widgets/editor/loot.model.spec.js'
import branchMovesModelSuite from './widgets/editor/branch-moves.model.spec.js'
import questionOutlineModelSuite from './widgets/editor/question-outline.model.spec.js'
import otherWordsModelSuite from './widgets/editor/other-words.model.spec.js'
import talkBackModelSuite from './widgets/editor/talk-back.model.spec.js'
import rosterChipGeometrySuite from './widgets/editor/roster-chip.geometry.spec.js'
import talkModelSuite from './widgets/editor/talk.model.spec.js'
import goAwayModelSuite from './widgets/editor/go-away.model.spec.js'
import showSignModelSuite from './widgets/editor/show-sign.model.spec.js'
import friendModelSuite from './widgets/editor/friend.model.spec.js'
import moveRouteModelSuite from './widgets/editor/move-route.model.spec.js'
import walkPreviewModelSuite from './widgets/editor/walk-preview.model.spec.js'
import musicAndMoodModelSuite from './widgets/editor/music-and-mood.model.spec.js'
import moodPickerModelSuite from './widgets/editor/mood-picker.model.spec.js'
import soundPickerModelSuite from './widgets/editor/sound-picker.model.spec.js'
import stateLookModelSuite from './widgets/editor/state-look.model.spec.js'
import shopStockModelSuite from './widgets/editor/shop-stock.model.spec.js'
import gameMemoryModelSuite from './widgets/editor/game-memory.model.spec.js'
import layerSectionsSuite from './widgets/editor/layer-sections.spec.js'
import mapConnectionsModelSuite from './widgets/editor/map-connections.model.spec.js'
import mapPiecesSuite from './widgets/editor/map-pieces.spec.js'
import mapPreviewGeometrySuite from './widgets/editor/map-preview.geometry.spec.js'
import mapPreviewOpsSuite from './widgets/editor/map-preview.ops.spec.js'
import mapPreviewPictureSuite from './widgets/editor/map-preview.picture.spec.js'
import pieceStoreSuite from './widgets/editor/piece-store.spec.js'
import picturePickerModelSuite from './widgets/editor/picture-picker.model.spec.js'
import pictureSearchModelSuite from './widgets/editor/picture-search.model.spec.js'
import mapSummaryModelSuite from './widgets/editor/map-summary.model.spec.js'
import recentTilesGeometrySuite from './widgets/editor/recent-tiles.geometry.spec.js'
import sceneCardDragSuite from './widgets/editor/scene-card.drag.spec.js'
import sheetDetentsSuite from './widgets/editor/sheet-detents.spec.js'
import sheetSlicersSuite from './widgets/editor/sheet-slicers.spec.js'
import teleportOverlayGeometrySuite from './widgets/editor/teleport-overlay.geometry.spec.js'
import terrainThumbnailGeometrySuite from './widgets/editor/terrain-thumbnail.geometry.spec.js'
import tilePaletteGeometrySuite from './widgets/editor/tile-palette.geometry.spec.js'
import terrainDefineDialogModelSuite from './widgets/tiles/terrain-define-dialog.model.spec.js'
import animationPickerModelSuite from './widgets/editor/animation-picker.model.spec.js'
import sheetZoomGeometrySuite from './widgets/editor/sheet-zoom.geometry.spec.js'
import tileSheetGeometrySuite from './widgets/editor/tile-sheet.geometry.spec.js'
import tileStrokeSuite from './widgets/editor/tile-stroke.spec.js'
import pieceCanvasGeometrySuite from './widgets/tiles/piece-canvas.geometry.spec.js'
import sheetThumbnailGeometrySuite from './widgets/tiles/sheet-thumbnail.geometry.spec.js'
import eventTimesSuite from './widgets/engine/event-times.spec.js'
import touchGestureSuite from './widgets/engine/touch-gesture.spec.js'
import engineEventsSuite from './widgets/engine/engine-events.spec.js'
import frameRestSuite from './widgets/engine/frame-rest.spec.js'
import stillPictureSuite from './widgets/engine/still-picture.spec.js'
import zoneListModelSuite from './widgets/editor/zone-list.model.spec.js'
import groundPiecesSuite from './widgets/picture/ground-pieces.spec.js'
import besideFrameSuite from './widgets/picture/beside-frame.spec.js'
import pictureMovesSuite from './widgets/picture/picture-moves.spec.js'
import pixelCanvasGeometrySuite from './widgets/picture/pixel-canvas.geometry.spec.js'

run({
  picturePickerModelSuite,
  pictureSearchModelSuite,
  findWordsSuite,
  hasDisplaySuite,
  addAnimationDialogModelSuite,
  animationCellModelSuite,
  animationDraftSuite,
  animationSequenceSuite,
  atlasCameraSuite,
  atlasCanvasGeometrySuite,
  atlasLayoutSuite,
  atlasOverviewGeometrySuite,
  bakeCacheSuite,
  bakeQueueSuite,
  bespokeEditorsModelSuite,
  brushBadgeGeometrySuite,
  chromeStagesSuite,
  characterAnimationSuite,
  componentInspectorModelSuite,
  undoWordsSuite,
  textListModelSuite,
  textLanguageModelSuite,
  depthGlyphGeometrySuite,
  whatAnEditKeepsSuite,
  doorTargetModelSuite,
  entityComponentsEditorModelSuite,
  conditionModelSuite,
  whomItMeansSuite,
  handOverModelSuite,
  eventActionModelSuite,
  actionCrumbsModelSuite,
  actionListPathModelSuite,
  drawnFigureSuite,
  drawingSuite,
  figurePointsSuite,
  paperSuite,
  figureGuessSuite,
  flagPickerModelSuite,
  itemPickerModelSuite,
  moodPickerModelSuite,
  musicAndMoodModelSuite,
  soundPickerModelSuite,
  stateLookModelSuite,
  routinePickerModelSuite,
  cameraLookModelSuite,
  thingPickerModelSuite,
  personPickerModelSuite,
  questionPickerModelSuite,
  pictureForNameModelSuite,
  doorLockModelSuite,
  gateLockModelSuite,
  lootModelSuite,
  branchMovesModelSuite,
  questionOutlineModelSuite,
  otherWordsModelSuite,
  talkBackModelSuite,
  rosterChipGeometrySuite,
  talkModelSuite,
  goAwayModelSuite,
  showSignModelSuite,
  friendModelSuite,
  moveRouteModelSuite,
  walkPreviewModelSuite,
  shopStockModelSuite,
  gameMemoryModelSuite,
  layerSectionsSuite,
  mapConnectionsModelSuite,
  mapPiecesSuite,
  mapPreviewGeometrySuite,
  mapPreviewOpsSuite,
  mapPreviewPictureSuite,
  pieceStoreSuite,
  mapSummaryModelSuite,
  placeholdersSuite,
  uiLocaleSuite,
  recentTilesGeometrySuite,
  sceneCardDragSuite,
  sheetDetentsSuite,
  naturalSizeSuite,
  sheetGuessSuite,
  sheetSlicersSuite,
  sheetThumbnailGeometrySuite,
  spriteSetImportModelSuite,
  teleportOverlayGeometrySuite,
  terrainDefineDialogModelSuite,
  terrainThumbnailGeometrySuite,
  tilePaletteGeometrySuite,
  pieceCanvasGeometrySuite,
  animationPickerModelSuite,
  sheetZoomGeometrySuite,
  tileSheetGeometrySuite,
  tileStrokeSuite,
  eventTimesSuite,
  touchGestureSuite,
  frameRestSuite,
  stillPictureSuite,
  engineEventsSuite,
  zoneListModelSuite,
  groundPiecesSuite,
  besideFrameSuite,
  pictureMovesSuite,
  pixelCanvasGeometrySuite,
})
