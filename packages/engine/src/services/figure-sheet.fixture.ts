import { type Actor, Animation, type Graphic, Sprite } from 'excalibur'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import type { CharacterAnimation } from '../types/data/index.ts'
import { spriteOf } from './drawn-sprite.fixture.ts'

/** `3m` is picture 3 in a mirror. */
export const roleOf = (id: string, ...cells: (number | string)[]): CharacterAnimation => ({
  id,
  frames: cells.map((cell) => ({
    spriteId: Number.parseInt(String(cell), 10),
    duration: 100,
    ...(String(cell).endsWith('m') ? { mirrored: true } : {}),
  })),
})

const names = new WeakMap<object, number>()

/**
 * A sheet with real pictures of 16x16 px. Cell `i` is somebody whose head begins in row `tops[i]`. It
 * needs a canvas, so a spec that runs in Node skips it.
 */
export function figureSheet(tops: readonly number[], ...characterAnimations: CharacterAnimation[]): SpriteSetResource {
  const sprites = Object.fromEntries(
    tops.map((top, id) => {
      const sprite = spriteOf(somebody(top), 16, 16)
      names.set(sprite.image.image, id)
      return [id, sprite]
    }),
  )
  const data = { id: 'figure', spriteWidth: 16, spriteHeight: 16, characterAnimations }
  return { data, sprites, animations: {} } as unknown as SpriteSetResource
}

/** Skin from row `top` down, and two eyes: by them one can tell the colour of the hands. */
function somebody(top: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = canvas.height = 16
  const pen = canvas.getContext('2d') as CanvasRenderingContext2D
  pen.fillStyle = '#e0b090'
  pen.fillRect(3, top, 9, 16 - top)
  pen.fillStyle = '#301810'
  for (const x of [5, 9]) pen.fillRect(x, top + 3, 1, 2)
  return canvas
}

/** Which cell of a {@link figureSheet} somebody shows now, as in {@link roleOf}. */
export function cellOf({ graphics: { current } }: Pick<Actor, 'graphics'>): string | null {
  const shown: Graphic | null | undefined = current instanceof Animation ? current.currentFrame?.graphic : current
  if (!(shown instanceof Sprite)) return null
  const id = names.get(shown.image.image)
  return id === undefined ? null : `${id}${shown.flipHorizontal ? 'm' : ''}`
}
