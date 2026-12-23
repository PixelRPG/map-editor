// Specs that need a real browser's layout: `gjsify run test:browser`, in a headless Chrome.
import { run } from '@gjsify/unit'
import pageLayoutSuite from './page-layout.browser.js'

run({ pageLayoutSuite })
