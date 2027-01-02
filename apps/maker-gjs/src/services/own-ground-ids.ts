/** What the id of a sheet with grounds begins with that somebody made in the app. */
export const OWN_GROUNDS = 'own-grounds'

/** Whether a sheet is one of those, whoever of a game with friends it belongs to. */
export const isOwnGrounds = (spriteSetId: string): boolean => spriteSetId.startsWith(OWN_GROUNDS)
