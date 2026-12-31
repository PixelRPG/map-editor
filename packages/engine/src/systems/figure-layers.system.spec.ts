/** What is fixed to a figure: in which order it is drawn, how it moves, and how high it reaches. */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, type ExcaliburGraphicsContext, Graphic, Scene } from 'excalibur'
import { type FigureLayer, FigureLayersComponent, type StepPicture } from '../components/figure-layers.component.ts'
import { moveFigure, setFigureLayer, topOf } from '../services/figure-layers.ts'
import { FigureLayersSystem } from './figure-layers.system.ts'

type Call = readonly [what: string, ...values: number[]]

/** Says when it is drawn. */
class Thing extends Graphic {
  constructor(
    private readonly label: string,
    private readonly calls: Call[],
  ) {
    super({ width: 16, height: 16 })
  }
  public draw(): void {
    this.calls.push([this.label])
  }
  protected _drawImage(): void {}
  clone(): Thing {
    return this
  }
}

function rig() {
  const scene = new Scene()
  const calls: Call[] = []
  const figure = new Actor({ x: 40, y: 40, width: 16, height: 16 })
  figure.graphics.use(new Thing('figure', calls))
  scene.add(figure)
  const system = new FigureLayersSystem()
  const ctx = {
    save: () => {},
    restore: () => {},
    translate: (x: number, y: number) => calls.push(['move', x + 0, y + 0]),
    rotate: (turn: number) => calls.push(['turn', turn]),
    scale: (x: number, y: number) => calls.push(['scale', x, y]),
  } as unknown as ExcaliburGraphicsContext
  const layer = (label: string, more: Partial<FigureLayer> = {}): FigureLayer => ({
    picture: new Thing(label, calls),
    at: 'middle',
    x: 0,
    y: 0,
    ...more,
  })
  return {
    scene,
    figure,
    system,
    layer,
    start: () => system.onInitialize(scene.world, scene),
    /** As Excalibur draws a figure. */
    draw: () => {
      calls.length = 0
      figure.graphics.onPreDraw?.(ctx, 16)
      figure.graphics.current?.draw(ctx, 0, 0)
      figure.graphics.onPostDraw?.(ctx, 16)
      return [...calls]
    },
  }
}

const labels = (calls: readonly Call[]) => calls.map(([what]) => what).filter((what) => what !== 'move')

export default async () => {
  await describe('what is fixed to a figure', async () => {
    await it('is drawn from the body to what is held, whatever came first', async () => {
      const { figure, layer, start, draw } = rig()
      start()
      for (const key of ['held', 'head', 'charm', 'body'] as const) setFigureLayer(figure, key, layer(key))
      expect(labels(draw())).toStrictEqual(['figure', 'body', 'charm', 'head', 'held'])
      setFigureLayer(figure, 'held', layer('held', { isBehind: true }))
      expect(labels(draw())).toStrictEqual(['held', 'figure', 'body', 'charm', 'head'])
    })

    await it('leaves out what is held while something is carried, before the figure and behind it', async () => {
      const { figure, layer, start, draw } = rig()
      start()
      setFigureLayer(figure, 'carried', layer('carried'))
      for (const isBehind of [false, true]) {
        setFigureLayer(figure, 'held', layer('held', { isBehind }))
        expect(labels(draw())).toStrictEqual(['figure', 'carried'])
      }
      setFigureLayer(figure, 'carried', null)
      expect(labels(draw())).toStrictEqual(['held', 'figure'])
    })

    await it('moves and turns with the figure, in whole px', async () => {
      const { figure, layer, start, draw } = rig()
      start()
      moveFigure(figure, { x: 1.4, y: -2.6, turn: 1 })
      setFigureLayer(figure, 'held', layer('held', { x: 3.3, y: 0.6, turn: 2, isMirrored: true }))
      expect(draw()).toStrictEqual([
        ['move', 1, -3],
        ['turn', 1],
        ['figure'],
        ['move', 3, 1],
        ['turn', 2],
        ['scale', -1, 1],
        ['held'],
      ])
    })

    await it('is as faint as the figure, also behind it, where Excalibur has not made it so yet', async () => {
      const { figure, layer, start } = rig()
      start()
      const seen: number[] = []
      const kept: number[] = []
      const ctx = {
        opacity: 1,
        save: () => void kept.push(ctx.opacity),
        restore: () => {
          ctx.opacity = kept.pop() ?? 1
        },
        translate: () => {},
      }
      const picture = Object.assign(new Thing('thing', []), { draw: () => void seen.push(ctx.opacity) })
      setFigureLayer(figure, 'held', layer('held', { picture, isBehind: true }))
      setFigureLayer(figure, 'head', layer('head', { picture }))
      figure.graphics.opacity = 0.5
      figure.graphics.onPreDraw?.(ctx as unknown as ExcaliburGraphicsContext, 16)
      // The figure itself is drawn from what the hook has left.
      seen.push(ctx.opacity)
      ctx.opacity *= figure.graphics.opacity
      figure.graphics.onPostDraw?.(ctx as unknown as ExcaliburGraphicsContext, 16)
      expect(seen).toStrictEqual([0.5, 1, 0.5])
    })

    await it('is asked for the picture of this very step while it is drawn, and may have none', async () => {
      const { figure, layer, start, draw } = rig()
      start()
      const step = layer('step').picture
      let shown: StepPicture | null = { picture: step, y: -1 }
      setFigureLayer(figure, 'body', layer('stands', { ofStep: (of) => (of === figure ? shown : null) }))
      expect(draw()).toStrictEqual([['figure'], ['move', 0, -1], ['step']])
      shown = null
      expect(draw()).toStrictEqual([['figure']])
    })

    await it('is on whole px, also a picture with an odd edge', async () => {
      const { figure, layer, start, draw } = rig()
      start()
      const odd = layer('odd')
      Object.assign(odd.picture, { width: 13, height: 11 })
      setFigureLayer(figure, 'body', { ...odd, x: 2, y: -2.5 })
      const [, [, x, y]] = draw() as [Call, [string, number, number]]
      expect([x - 13 / 2, y - 11 / 2].map(Number.isInteger)).toStrictEqual([true, true])
    })

    await it('is drawn on a figure that had it before the system was there', async () => {
      const { figure, layer, start, draw } = rig()
      setFigureLayer(figure, 'head', layer('head'))
      start()
      expect(labels(draw())).toStrictEqual(['figure', 'head'])
    })

    await it('leaves nothing behind once the last of it is gone, nor when the system goes', async () => {
      const { figure, layer, start, draw, system } = rig()
      start()
      const hooks = () => [figure.graphics.onPreDraw ?? null, figure.graphics.onPostDraw ?? null]
      setFigureLayer(figure, 'head', layer('head'))
      moveFigure(figure, { x: 1, y: 0 })
      moveFigure(figure, null)
      expect(labels(draw())).toStrictEqual(['figure', 'head'])
      setFigureLayer(figure, 'head', null)
      expect([figure.has(FigureLayersComponent), ...hooks()]).toStrictEqual([false, null, null])
      setFigureLayer(figure, 'head', layer('head'))
      system.dispose()
      expect(hooks()).toStrictEqual([null, null])
    })
  })

  await describe('the top of a figure', async () => {
    await it('is its picture, and higher with a hat or something carried; not with what is held or a step', async () => {
      const { figure, layer } = rig()
      expect(topOf(figure)).toBe(32)
      setFigureLayer(figure, 'held', layer('held', { y: -30 }))
      moveFigure(figure, { x: 0, y: -5 })
      expect(topOf(figure)).toBe(32)
      setFigureLayer(figure, 'head', layer('head', { at: 'head', y: 4 }))
      expect(topOf(figure)).toBe(28)
      setFigureLayer(figure, 'carried', layer('carried', { at: 'head', y: -7 }))
      expect(topOf(figure)).toBe(17)
    })

    await it('stays the hair under a thing that is lower', async () => {
      const { figure, layer } = rig()
      setFigureLayer(figure, 'carried', layer('carried', { at: 'head', x: 16, y: 9 }))
      expect(topOf(figure)).toBe(32)
    })
  })
}
