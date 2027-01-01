import { type Drawing, type Picture, mirroredPicture, pictureOf, sizeOf, WAYS } from '@pixelrpg/drawing'
import type { AnimationFrame, SpriteSetData } from '@pixelrpg/engine'

import type { Paper } from './papers.ts'
import { SIDES, usualFrames, usualSteps } from './raised-arms.ts'
import { Refusal } from './tool.ts'

/** What each view of a whole figure is called, and which picture of the sheet shows it: "down", "down-1", "down-2". */
function framesByView(data: SpriteSetData): Map<string, AnimationFrame> {
  return new Map(
    WAYS.flatMap((way) => {
      const [standing] = usualFrames(data, way, false)
      if (!standing) return []
      return [standing, ...usualSteps(data, way)].map(
        (frame, step) => [step > 0 ? `${way}-${step}` : way, frame] as const,
      )
    }),
  )
}

/** The picture of this number in words, as a view of a paper: "down-1". */
export const viewOf = (data: SpriteSetData, spriteId: number): string | undefined =>
  [...framesByView(data)].find(([, frame]) => frame.spriteId === spriteId)?.[0]

/** "front" is "down", and "down-0", as make_set calls it, too. */
export function plainName(view: string): string {
  const [, side, step] = /^([a-z]+)(?:-(\d))?$/.exec(view) ?? []
  const way = WAYS.find((one) => (SIDES[one] as readonly string[]).includes(side))
  return way ? `${way}${step && step !== '0' ? `-${step}` : ''}` : view
}

/** One view of a paper, and the picture of the sheet it stands for, turned as it is there. */
export interface ViewOnSheet {
  readonly view: string
  readonly spriteId: number
  readonly isStep: boolean
  readonly picture: Picture
}

/** The views of `paper` as pictures of the figure `id`; says what there is when one is called otherwise. */
export function viewsOnSheet({ name, views }: Paper, id: string, data: SpriteSetData): ViewOnSheet[] {
  const frames = framesByView(data)
  return Object.entries(views).map(([view, drawing]) => {
    const plain = plainName(view)
    const frame = frames.get(plain)
    if (!frame) {
      throw new Refusal(
        `"${name}" has the view "${view}". For the figure ${id} each view says what it shows: ${[...frames.keys()].join(', ')}.`,
      )
    }
    checkSize(`${name}/${view}`, drawing, id, data)
    const picture = pictureOf(drawing)
    return {
      view,
      spriteId: frame.spriteId,
      isStep: plain.includes('-'),
      picture: frame.mirrored ? mirroredPicture(picture) : picture,
    }
  })
}

export function checkSize(
  called: string,
  drawing: Drawing,
  id: string,
  { spriteWidth, spriteHeight }: SpriteSetData,
): void {
  const { width, height } = sizeOf(drawing)
  if (width === spriteWidth && height === spriteHeight) return
  throw new Refusal(
    `The pictures of ${id} are ${spriteWidth}x${spriteHeight}, and "${called}" is ${width}x${height}. ` +
      `Begin with one of them: draw with "from": "${id}/down".`,
  )
}
