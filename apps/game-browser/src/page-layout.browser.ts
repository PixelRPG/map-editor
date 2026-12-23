import { describe, expect, it } from '@gjsify/unit'
import page from '../public/index.html'

/** The page as served, without the game: in a frame of its own, which can be turned. */
async function frameOfPage(width: number, height: number): Promise<HTMLIFrameElement> {
  const frame = document.createElement('iframe')
  frame.style.cssText = `width: ${width}px; height: ${height}px; border: 0`
  const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }))
  frame.srcdoc = page.replace(/<script[^>]*><\/script>/, '')
  document.body.append(frame)
  await loaded
  return frame
}

/** What Excalibur's `FillContainer` leaves on the canvas at this size. */
function filled(canvas: HTMLCanvasElement, width: number, height: number): void {
  canvas.width = width
  canvas.height = height
  canvas.style.width = '100%'
  canvas.style.height = '100%'
}

export default async () => {
  await describe('the canvas of the page', async () => {
    for (const [from, to] of [
      [
        [360, 640],
        [640, 360],
      ],
      [
        [640, 360],
        [360, 640],
      ],
      [
        [360, 640],
        [1280, 720],
      ],
    ]) {
      await it(`has the shape of the window after ${from.join('x')} turns into ${to.join('x')}`, async () => {
        const frame = await frameOfPage(from[0], from[1])
        const canvas = frame.contentDocument?.getElementById('game') as HTMLCanvasElement
        filled(canvas, from[0], from[1])
        frame.style.width = `${to[0]}px`
        frame.style.height = `${to[1]}px`
        const shape = [canvas.clientWidth, canvas.clientHeight]
        frame.remove()
        expect(shape).toStrictEqual(to)
      })
    }
  })
}
