/**
 * The colours of the players, by their number. Far apart for everybody, also
 * for people who see no red, no green or no blue: `player-colours.spec.ts` measures it.
 */
export const PLAYER_COLOURS = ['#38b6ff', '#ff5a36', '#ffee58', '#7a2fd0'] as const

export const DARK_EDGE = '#1d1a33'

/** The line around each colour where it lies on the picture without a plate: one of the two is seen on any ground. */
export const PLAYER_EDGES = [DARK_EDGE, DARK_EDGE, DARK_EDGE, '#ffffff'] as const
