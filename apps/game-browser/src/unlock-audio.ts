/** What a browser counts as the player acting on a page. */
const GESTURES = ['keydown', 'pointerup', 'touchend'] as const

/**
 * A browser holds a page's audio back until the player acts on it, and nothing
 * else here wakes it: Excalibur does so from its loader's button, and this page
 * has no loader. Every gesture asks while the context is not running, so audio
 * the system took away comes back too.
 *
 * `audio` is asked each time: the engine may have made a new context.
 */
export function unlockAudioOnGesture(page: EventTarget, audio: () => Pick<AudioContext, 'state' | 'resume'>): void {
  const wake = (): void => {
    const context = audio()
    // A gesture the browser does not count (Escape) leaves it as it was.
    if (context.state !== 'running') context.resume().catch(() => {})
  }
  for (const gesture of GESTURES) page.addEventListener(gesture, wake, { capture: true })
}
