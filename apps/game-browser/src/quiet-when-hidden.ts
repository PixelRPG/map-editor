/** The part of the page's sound that is needed here. */
export type HeldSound = Pick<AudioContext, 'state' | 'suspend' | 'resume'>

/**
 * No sound comes out of a page nobody sees. The pause holds the music, but a
 * noise that has begun rings out, and an author's own may be long: it goes on
 * where it stood when the page is seen again.
 *
 * `sound` is asked each time: the engine may have made a new context.
 */
export function quietWhenHidden(page: Pick<Document, 'hidden' | 'addEventListener'>, sound: () => HeldSound): void {
  let held: HeldSound | null = null
  page.addEventListener('visibilitychange', () => {
    if (page.hidden) {
      const context = sound()
      // One that still waits for the player's first touch is not this one's to wake.
      if (context.state !== 'running') return
      held = context
      context.suspend().catch(() => {})
    } else {
      held?.resume().catch(() => {})
      held = null
    }
  })
}
