import { describe, expect, it } from '@gjsify/unit'
import { drawing, mirrored, type Picture, pictureOf, walkingPictures, withChange } from '@pixelrpg/drawing'
import type { CharacterAnimation, SpriteSetData } from '@pixelrpg/engine'

import { canDrawFigure, type FigurePicture, FigureSide, figureWays } from './figure-ways.ts'

const COLOURS = { h: '#6b3f2a', s: '#d99a68', e: '#201020', b: '#3a6fb0', y: '#ffcc33' }
const HAIR = ['........', '..hhhh..', '.hhhhhh.']
const LEGS = ['..bbbb..', '..b..b..']
const FRONT = [...HAIR, '.hsssh..', '.hesehh.', '..yyyy..', '.syyyys.', ...LEGS]
const LEFT = [...HAIR, '.ssshhh.', '.esshhh.', '..yyyy..', '..yysy..', ...LEGS]
const BACK = [...HAIR, '.hhhhhh.', '.hhhhhh.', '..yyyy..', '.syyyys.', ...LEGS]

const [front, left, back] = [FRONT, LEFT, BACK].map((rows) => drawing(rows, COLOURS))
const steps = walkingPictures(left, 'left', 2)
/** As on the sheets of our games: up, down, left, right, each standing and with two steps. */
const PICTURES: readonly Picture[] = [
  ...walkingPictures(back, 'up', 2),
  ...walkingPictures(front, 'down', 2),
  ...steps,
  ...steps.map((step) => mirrored(step)),
].map(pictureOf)

const frames = (...ids: number[]) => ids.map((spriteId) => ({ spriteId, duration: 200 }))
const walk = (facing: string, first: number): CharacterAnimation[] => [
  { id: `idle-${facing}`, frames: frames(first) },
  { id: `walk-${facing}`, frames: frames(first + 1, first, first + 2, first) },
]
const ANIMATIONS = [...walk('up', 0), ...walk('down', 3), ...walk('left', 6), ...walk('right', 9)]

const waysOf = (animations: readonly CharacterAnimation[], pictures = PICTURES) =>
  figureWays(animations, (id) => pictures[id] ?? null)
/** Each picture as its number and those a stroke goes along into; `m`: in a mirror. */
const inWords = ({ spriteId, along }: FigurePicture) =>
  `${spriteId}: ${along.map((one) => `${one.spriteId}${one.how.isMirrored ? 'm' : ''}`).join(' ')}`.trim()
const words = (...given: Parameters<typeof waysOf>) =>
  waysOf(...given).map(({ side, pictures }) => [side, ...pictures.map(inWords)])

export default async () => {
  await describe('the pictures of a figure one draws on', async () => {
    await it('are three sides, each standing and in two steps, and the right side goes along', async () => {
      expect(words(ANIMATIONS)).toStrictEqual([
        [FigureSide.Front, '3: 4 5', '4:', '5:'],
        [FigureSide.Side, '6: 7 8 9m 10m 11m', '7: 10m', '8: 11m'],
        [FigureSide.Back, '0: 1 2', '1:', '2:'],
      ])
    })

    await it('have a right side of their own where it is no mirrored left', async () => {
      const pictures = PICTURES.map((one, id) => (id === 9 ? withChange(one, { cells: [[2, 2, '#ffffff']] }) : one))
      expect(words(ANIMATIONS, pictures).map(([side, stand]) => `${side} ${stand}`)).toStrictEqual([
        'front 3: 4 5',
        'left 6: 7 8 9m 10m 11m',
        'right 9: 10 11 6m 7m 8m',
        'back 0: 1 2',
      ])
    })

    await it('take in what the figure does with something in its hands', async () => {
      const carrying = [...ANIMATIONS, { id: 'carry-down', frames: frames(12) }]
      const [way] = words(carrying, [...PICTURES, PICTURES[3]])
      expect(way[1]).toBe('3: 4 5 12')
    })

    await it('are drawn once where the other side or the other foot is the same one turned round', async () => {
      const turned = [...walk('left', 6), ...walk('right', 6)].map((one) =>
        one.id.endsWith('left') ? one : { ...one, frames: one.frames.map((frame) => ({ ...frame, mirrored: true })) },
      )
      expect(words(turned)).toStrictEqual([[FigureSide.Side, '6: 7 8', '7:', '8:']])
      const feet = [...frames(4, 3), { ...frames(4)[0], mirrored: true }]
      const down = [walk('down', 3)[0], { id: 'walk-down', frames: feet }]
      expect(words(down)).toStrictEqual([[FigureSide.Front, '3: 4', '4:']])
    })

    await it('come with the walk as the game shows it, with further steps and the turned foot', async () => {
      const shown = (animations: readonly CharacterAnimation[]) =>
        waysOf(animations).map(({ walk }) => walk.map((one) => `${one.spriteId}${one.mirrored ? 'm' : ''}`).join(' '))
      expect(shown(ANIMATIONS)).toStrictEqual(['4 3 5 3', '7 6 8 6', '1 0 2 0'])
      const long = [...frames(4, 3, 5, 9), { ...frames(4)[0], mirrored: true }, ...frames(99)]
      expect(shown([walk('down', 3)[0], { id: 'walk-down', frames: long }])).toStrictEqual(['4 3 5 9 4m'])
      expect(shown([walk('down', 3)[0], { id: 'walk-down', frames: frames(3) }])).toStrictEqual([''])
    })

    await it('are one alone for a figure that looks the same from everywhere', async () => {
      const same = ['up', 'down', 'left', 'right'].map((way) => ({ id: `idle-${way}`, frames: frames(3) }))
      expect(words(same)).toStrictEqual([[FigureSide.Front, '3:']])
    })

    await it('are there for figures that are not too large, and for nothing else', async () => {
      const sheet = { kind: 'character', spriteWidth: 16, spriteHeight: 32, characterAnimations: ANIMATIONS }
      const can = (more: object) => canDrawFigure({ ...sheet, ...more } as unknown as SpriteSetData)
      const others = [{ kind: 'clothes' }, { spriteHeight: 96 }, { characterAnimations: [] }]
      expect([can({}), ...others.map(can), canDrawFigure(null)]).toStrictEqual([true, false, false, false, false])
    })
  })
}
