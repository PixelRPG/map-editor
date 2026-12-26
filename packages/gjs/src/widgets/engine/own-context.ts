type Call = (...args: unknown[]) => unknown

/** The graphics context a canvas draws in. */
export interface OwnContext {
  makeCurrent(): void
  isCurrent(): boolean
}

/** So often a call is made anew before it is taken as it is: a canvas without a context never gets one. */
const TRIES = 5

/**
 * Run `build` so that each call of `gl` reaches the context of its own canvas.
 *
 * GTK has one context of its own and one per canvas, and `gl` calls whichever
 * is current. That can change in the middle of our code: when the garbage
 * collector takes a texture of an editor that was closed, GTK makes another
 * context current to free it, and nothing switches back. Vertex arrays,
 * framebuffers and settings such as blending belong to ONE context, so an engine
 * that was being built then drew no map for as long as it lived.
 *
 * A context that is current after a call was so during it, since only we switch
 * back; else the call is made again. Too slow for every frame, where a call that
 * goes astray is made good by the next frame.
 */
export function inOwnContext<T>(gl: object, own: OwnContext, build: () => T): T {
  const calls = gl as Record<string, unknown>
  const guarded = methodsOf(gl)
  for (const name of guarded) {
    const call = calls[name] as Call
    calls[name] = (...args: unknown[]) => {
      let answer: unknown
      for (let tries = 0; tries < TRIES; tries++) {
        own.makeCurrent()
        answer = call.apply(gl, args)
        if (own.isCurrent()) break
      }
      return answer
    }
  }
  try {
    return build()
  } finally {
    for (const name of guarded) delete calls[name]
    own.makeCurrent()
  }
}

/** The calls of the class; one that somebody put on `gl` itself stays as it is. */
function methodsOf(gl: object): string[] {
  const names = new Set<string>()
  for (let at = Object.getPrototypeOf(gl); at && at !== Object.prototype; at = Object.getPrototypeOf(at)) {
    for (const [name, { value }] of Object.entries(Object.getOwnPropertyDescriptors(at))) {
      const isOurs = typeof value === 'function' && name !== 'constructor' && !name.startsWith('_')
      if (isOurs && !Object.hasOwn(gl, name)) names.add(name)
    }
  }
  return [...names]
}
