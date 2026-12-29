/**
 * A host's signalling line hangs up with this WebSocket code when nobody more
 * fits in. One of our own: of the registered 1013 for "try again later",
 * libsoup makes a protocol error, so a guest never heard why.
 */
export const LINE_BUSY_CODE = 4013

/** The relay hangs up on a guest with this code when nobody has a room under that code. */
export const NO_ROOM_CODE = 4004
/** The relay hangs up with this code on whoever is left when the other one of the room is gone. */
export const OTHER_LEFT_CODE = 4010
/** The relay hangs up with this code on an address that asked for too much, such as one wrong code after the other. */
export const TOO_MANY_TRIES_CODE = 4029
