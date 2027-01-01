import type { BuildingPlan } from './building.ts'

/**
 * A house of made-up tiles: ridge, roof, eave, wall and foot, ten numbers for
 * each row. The smallest has no roof between its ridge and its eave.
 */
export const HOUSE: BuildingPlan = {
  id: 'house',
  tiles: [
    [
      [10, 11, 12],
      [20, 21, 22],
      [30, 31, 32],
      [40, 41, 42],
      [50, 51, 52],
    ],
  ],
  above: 1,
  rows: [0, 2, 3, 4],
  wider: [1],
  taller: [3, 3, 1],
  door: { x: 1, y: 4 },
  windows: { tiles: [9], rows: [3] },
  colours: [
    {
      id: 'wall',
      tiles: [
        [40, 41, 42, 50, 51, 52],
        [60, 61, 62, 70, 71, 72],
      ],
    },
  ],
}
