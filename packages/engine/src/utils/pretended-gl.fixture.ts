/** Just enough WebGL to compile and link: every object exists, every step succeeds, nothing is counted. */
function pretendedGl(canvas: unknown): WebGL2RenderingContext {
  const answers: Record<string, unknown> = {
    canvas,
    getParameter: () => 8,
    getShaderParameter: () => true,
    getProgramParameter: (_: unknown, what: unknown) => (what === 'LINK_STATUS' ? true : 0),
    checkFramebufferStatus: () => 'FRAMEBUFFER_COMPLETE',
    getUniformLocation: () => ({}),
    getExtension: () => null,
  }
  return new Proxy(answers, {
    get: (known, name) =>
      typeof name !== 'string' || name in known ? known[name as string] : /^[A-Z0-9_]+$/.test(name) ? name : () => ({}),
  }) as unknown as WebGL2RenderingContext
}

/** A canvas an `Engine` can be built on without a display. Needs `document`. */
export function pretendedCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  const gl = pretendedGl(canvas)
  canvas.getContext = (() => gl) as unknown as typeof canvas.getContext
  // Excalibur's `Screen` watches the pixel ratio; the test window has no media queries.
  window.matchMedia ??= (() => new EventTarget()) as unknown as typeof window.matchMedia
  return canvas
}
