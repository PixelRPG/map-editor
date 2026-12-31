import '@pixelrpg/engine/needs-test-home'
import { run } from '@gjsify/unit'

// HAND-MAINTAINED: `gjsify test` runs only what is imported and passed to `run()` (`check:specs` guards it).
import changeSuite from './change.spec.js'
import colourSuite from './colour.spec.js'
import colourRampsSuite from './colour-ramps.spec.js'
import contactSheetSuite from './contact-sheet.spec.js'
import drawingSuite from './drawing.spec.js'
import drawingToolSuite from './drawing-tool.spec.js'
import editsSuite from './edits.spec.js'
import enlargedSuite from './enlarged.spec.js'
import lettersSuite from './letters.spec.js'
import pictureSuite from './picture.spec.js'
import placesSuite from './places.spec.js'
import rulersSuite from './rulers.spec.js'
import strokesSuite from './strokes.spec.js'
import turnsSuite from './turns.spec.js'

run({
  changeSuite,
  colourSuite,
  colourRampsSuite,
  contactSheetSuite,
  drawingSuite,
  drawingToolSuite,
  editsSuite,
  enlargedSuite,
  lettersSuite,
  pictureSuite,
  placesSuite,
  rulersSuite,
  strokesSuite,
  turnsSuite,
})
