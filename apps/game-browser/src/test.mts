// MUST stay the first import: it defines `window` before excalibur's module body runs.
import '@pixelrpg/engine/node-test-globals'
import '@pixelrpg/engine/needs-test-home'
import { run } from '@gjsify/unit'

// HAND-MAINTAINED: `gjsify test` runs only what is imported and passed to `run()` (`check:specs` guards it).
// `page-assets` reads `dist/`, so build first.
import fontCreditSuite from './font-credit.spec.js'
import fullScreenSuite from './full-screen.spec.js'
import fullScreenAskSuite from './full-screen-ask.spec.js'
import guestCodeSuite from './guest-code.spec.js'
import guestOptionsSuite from './guest-options.spec.js'
import guestVisitSuite from './guest-visit.spec.js'
import guestWordsSuite from './guest-words.spec.js'
import lostGraphicsSuite from './lost-graphics.spec.js'
import namePageSuite from './name-page.spec.js'
import otherMapsSuite from './other-maps.spec.js'
import pageAssetsSuite from './page-assets.spec.js'
import pauseWhenLeftSuite from './pause-when-left.spec.js'
import quietWhenHiddenSuite from './quiet-when-hidden.spec.js'
import somebodyThereSuite from './somebody-there.spec.js'
import tabPictureSuite from './tab-picture.spec.js'
import touchscreenSuite from './touchscreen.spec.js'
import unlockAudioSuite from './unlock-audio.spec.js'

run({
  fontCreditSuite,
  fullScreenSuite,
  fullScreenAskSuite,
  guestCodeSuite,
  guestOptionsSuite,
  guestVisitSuite,
  guestWordsSuite,
  lostGraphicsSuite,
  namePageSuite,
  otherMapsSuite,
  pageAssetsSuite,
  pauseWhenLeftSuite,
  quietWhenHiddenSuite,
  somebodyThereSuite,
  tabPictureSuite,
  touchscreenSuite,
  unlockAudioSuite,
})
