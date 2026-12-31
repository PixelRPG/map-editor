// MUST stay the first import: it defines `window` before excalibur's module body runs.
import '@pixelrpg/engine/node-test-globals'
import '@pixelrpg/engine/needs-test-home'
import { run } from '@gjsify/unit'

// HAND-MAINTAINED: `gjsify test` runs only what is imported and passed to `run()` (`check:specs` guards it).
import browserDoorSuite from './browser-door.spec.js'
import cameraSquareSuite from './camera-square.spec.js'
import gameFilesSuite from './game-files.spec.js'
import gameOverLineSuite from './game-over-line.spec.js'
import homeAddressSuite from './home-address.spec.js'
import homeServerSuite from './home-server.spec.js'
import laidOutGameSuite from './laid-out-game.spec.js'
import perDeviceSuite from './per-device.spec.js'
import runDoorSuite from './run-door.spec.js'
import servedFileSuite from './served-file.spec.js'

run({
  browserDoorSuite,
  cameraSquareSuite,
  gameFilesSuite,
  gameOverLineSuite,
  homeAddressSuite,
  homeServerSuite,
  laidOutGameSuite,
  perDeviceSuite,
  runDoorSuite,
  servedFileSuite,
})
