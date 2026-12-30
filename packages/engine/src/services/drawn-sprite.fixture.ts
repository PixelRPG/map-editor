import { ImageSource, Sprite } from 'excalibur'

/** A sprite of a loaded `picture`. */
export function spriteOf(picture: HTMLCanvasElement, width: number, height: number): Sprite {
  const image = new ImageSource('drawn.png')
  Object.defineProperties(image, { isLoaded: { value: true }, image: { value: picture } })
  return new Sprite({ image, sourceView: { x: 0, y: 0, width, height } })
}

/** A sprite with ink where `rows` have a `#`. It needs a canvas, so a spec that runs in Node skips it. */
export function drawnSprite(rows: string[]): Sprite {
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = rows[0].length
  canvas.height = rows.length
  const pen = canvas.getContext('2d') as CanvasRenderingContext2D
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === '#') pen.fillRect(x, y, 1, 1)
  })
  return spriteOf(canvas, canvas.width, canvas.height)
}
