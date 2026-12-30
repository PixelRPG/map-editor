/** What a mood looks like on the 2D canvas of a browser without WebGL: real pixels. */
import { describe, expect, it } from '@gjsify/unit'
import { Color, type ExcaliburGraphicsContext, ExcaliburGraphicsContext2DCanvas } from 'excalibur'
import { DOM_AVAILABLE } from '../engine/played-project.ts'
import { context2d } from './canvas-2d.ts'
import { MoodGraphic } from './mood-graphic.ts'
import { MOOD_COLOURS } from './mood-plan.ts'

const GROUND = { r: 86, g: 150, b: 80 }

function ground() {
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = 8
  canvas.height = 8
  const context = context2d(canvas)
  if (!context) throw new Error('no 2D context')
  const ctx = new ExcaliburGraphicsContext2DCanvas({ canvasElement: canvas, context, antialiasing: false } as never)
  return {
    /** The middle of the ground, seen through a mood. */
    through(graphic: MoodGraphic): number[] {
      context.globalAlpha = 1
      context.fillStyle = `rgb(${GROUND.r}, ${GROUND.g}, ${GROUND.b})`
      context.fillRect(0, 0, 8, 8)
      graphic.draw(ctx, 0, 0)
      return [...context.getImageData(4, 4, 1, 1).data].slice(0, 3)
    },
  }
}

function mood({ r, g, b, a }: { r: number; g: number; b: number; a: number }): MoodGraphic {
  const graphic = new MoodGraphic({ width: 8, height: 8 })
  graphic.tint = new Color(r, g, b)
  graphic.opacity = a
  return graphic
}

const mixed = ({ r, g, b, a }: { r: number; g: number; b: number; a: number }): number[] => [
  GROUND.r * (1 - a) + r * a,
  GROUND.g * (1 - a) + g * a,
  GROUND.b * (1 - a) + b * a,
]

const near = (seen: number[], wanted: number[]) => seen.every((value, i) => Math.abs(value - wanted[i]) <= 3)

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a mood without WebGL', async () => {
    await it('has its colour, each one after the other', async () => {
      const { through } = ground()
      for (const colour of Object.values(MOOD_COLOURS)) {
        expect([colour, near(through(mood(colour)), mixed(colour))]).toStrictEqual([colour, true])
      }
    })

    await it('goes along with a colour on its way to another', async () => {
      const { through } = ground()
      const graphic = mood(MOOD_COLOURS.evening)
      through(graphic)
      const { r, g, b, a } = MOOD_COLOURS.night
      graphic.tint = new Color(r, g, b)
      graphic.opacity = a
      expect(near(through(graphic), mixed(MOOD_COLOURS.night))).toBe(true)
    })
  })

  await describe('a mood with WebGL', async () => {
    await it('is one white picture for every colour, so a change uploads nothing', async () => {
      const pictures = new Set<unknown>()
      const ctx = {
        save() {},
        restore() {},
        translate() {},
        multiply() {},
        opacity: 1,
        drawImage: (image: unknown) => void pictures.add(image),
      }
      for (const colour of Object.values(MOOD_COLOURS)) {
        mood(colour).draw(ctx as unknown as ExcaliburGraphicsContext, 0, 0)
      }
      expect(pictures.size).toBe(1)
    })
  })
}
