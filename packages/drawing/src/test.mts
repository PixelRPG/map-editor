import '@pixelrpg/engine/needs-test-home'
import { run } from '@gjsify/unit'

// HAND-MAINTAINED: `gjsify test` runs only what is imported and passed to `run()` (`check:specs` guards it).
import colourSuite from './colour.spec.js'
import drawingSuite from './drawing.spec.js'
import editsSuite from './edits.spec.js'
import enlargedSuite from './enlarged.spec.js'
import lettersSuite from './letters.spec.js'
import pictureSuite from './picture.spec.js'
import rulersSuite from './rulers.spec.js'
import turnsSuite from './turns.spec.js'

run({
  colourSuite,
  drawingSuite,
  editsSuite,
  enlargedSuite,
  lettersSuite,
  pictureSuite,
  rulersSuite,
  turnsSuite,
})
