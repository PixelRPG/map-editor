import '@pixelrpg/drawing/needs-test-home'
import { run } from '@gjsify/unit'

// HAND-MAINTAINED: `gjsify test` runs only what is imported and passed to `run()` (`check:specs` guards it).
import changeSuite from './change.spec.js'
import checksSuite from './checks.spec.js'
import colourSuite from './colour.spec.js'
import colourRampsSuite from './colour-ramps.spec.js'
import contactSheetSuite from './contact-sheet.spec.js'
import drawnFigureSuite from './drawn-figure.spec.js'
import drawingSuite from './drawing.spec.js'
import drawingToolSuite from './drawing-tool.spec.js'
import editsSuite from './edits.spec.js'
import enlargedSuite from './enlarged.spec.js'
import goesAlongSuite from './goes-along.spec.js'
import groundSuite from './ground.spec.js'
import lettersSuite from './letters.spec.js'
import materialSuite from './material.spec.js'
import montageSuite from './montage.spec.js'
import movedBySuite from './moved-by.spec.js'
import ownStepsSuite from './own-steps.spec.js'
import packedChangeSuite from './packed-change.spec.js'
import partInHandSuite from './part-in-hand.spec.js'
import pictureSuite from './picture.spec.js'
import pixelHistorySuite from './pixel-history.spec.js'
import placesSuite from './places.spec.js'
import proposalSuite from './proposal.spec.js'
import raisedArmsSuite from './raised-arms.spec.js'
import rulersSuite from './rulers.spec.js'
import shapeWordsSuite from './shape-words.spec.js'
import shapesSuite from './shapes.spec.js'
import strokesInGameSuite from './strokes-in-game.spec.js'
import strokesSuite from './strokes.spec.js'
import tiledPictureSuite from './tiled-picture.spec.js'
import turnsSuite from './turns.spec.js'
import walkSuite from './walk.spec.js'

run({
  changeSuite,
  checksSuite,
  colourSuite,
  colourRampsSuite,
  contactSheetSuite,
  drawingSuite,
  drawingToolSuite,
  drawnFigureSuite,
  editsSuite,
  enlargedSuite,
  goesAlongSuite,
  groundSuite,
  lettersSuite,
  materialSuite,
  montageSuite,
  movedBySuite,
  ownStepsSuite,
  packedChangeSuite,
  partInHandSuite,
  pictureSuite,
  pixelHistorySuite,
  placesSuite,
  proposalSuite,
  raisedArmsSuite,
  rulersSuite,
  shapeWordsSuite,
  shapesSuite,
  strokesInGameSuite,
  strokesSuite,
  tiledPictureSuite,
  turnsSuite,
  walkSuite,
})
