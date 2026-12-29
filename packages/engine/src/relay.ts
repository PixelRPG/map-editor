// What the relay (`apps/signalling-server`) has to agree on with those who use
// it, and nothing else of the engine: it is a small program of its own.
export { InboundLimit, type InboundLimits } from './sync/inbound-limit.ts'
export { LINE_BUSY_CODE, NO_ROOM_CODE, OTHER_LEFT_CODE, TOO_MANY_TRIES_CODE } from './sync/close-codes.ts'
export { type HostWord, readHostWord, RELAY_SEATS, type RelayWord } from './sync/relay-protocol.ts'
