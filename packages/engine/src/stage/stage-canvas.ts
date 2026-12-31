import { StageError } from './stage.error.ts'

export interface PictureSize {
  readonly width: number
  readonly height: number
}

/** A picture, row by row from the top, four bytes for each pixel: red, green, blue, and how solid it is. */
export interface StagePicture extends PictureSize {
  readonly pixels: Uint8Array
}

/**
 * The canvas of an engine nobody looks at. It says it has no WebGL, so
 * Excalibur draws with its 2D context, which needs neither a window nor a
 * graphics card. No page lays it out either, so it says itself how large it is.
 */
export class StageCanvas {
  readonly element: HTMLCanvasElement

  constructor(private size: PictureSize) {
    if (typeof document === 'undefined') throw new StageError('A stage draws on a canvas, and there is none here')
    // Excalibur watches how many pixels a screen has to an inch, and not every place without a window can say so.
    window.matchMedia ??= (() => new EventTarget()) as unknown as typeof window.matchMedia
    this.element = document.createElement('canvas')
    this.element.width = size.width
    this.element.height = size.height
    const page = document.createElement('div')
    for (const element of [this.element, page]) this.measure(element)
    page.appendChild(this.element)
    const contextOf = this.element.getContext.bind(this.element) as (...args: unknown[]) => unknown
    this.element.getContext = ((kind: string, options?: unknown) =>
      kind === '2d' ? contextOf(kind, options) : null) as HTMLCanvasElement['getContext']
  }

  /** What is on it now. */
  read(): StagePicture {
    const { width, height } = this.element
    const drawn = this.element.getContext('2d')?.getImageData(0, 0, width, height).data
    if (!drawn) throw new StageError('The canvas of the stage cannot be read')
    return { width, height, pixels: new Uint8Array(drawn) }
  }

  private measure(element: HTMLElement): void {
    const sides = {
      clientWidth: 'width',
      clientHeight: 'height',
      offsetWidth: 'width',
      offsetHeight: 'height',
    } as const
    for (const [name, side] of Object.entries(sides)) {
      Object.defineProperty(element, name, { get: () => this.size[side], configurable: true })
    }
  }
}
