import { run } from '@gjsify/unit'

import addressLimitsSuite from './address-limits.spec.js'
import eventLogSuite from './event-log.spec.js'
import requestRoutingSuite from './request-routing.spec.js'
import roomManagerSuite from './room-manager.spec.js'
import roomSuite from './room.spec.js'
import serverE2eSuite from './server.e2e.spec.js'

run({ addressLimitsSuite, eventLogSuite, roomManagerSuite, roomSuite, requestRoutingSuite, serverE2eSuite })
