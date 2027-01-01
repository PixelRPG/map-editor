// The suites that need a real browser; `npm run test:browser` runs them in a
// headless Chrome. Each runs with the other specs too, where it covers the other hosts.
import '@pixelrpg/engine/node-test-globals'
import { run } from '@gjsify/unit'
import indexedDbSaveStoreSuite from './services/indexed-db-save-store.spec.js'

run({ indexedDbSaveStoreSuite })
