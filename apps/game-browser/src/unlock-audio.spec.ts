import { describe, expect, it } from '@gjsify/unit'
import { unlockAudioOnGesture } from './unlock-audio.ts'

function page() {
  const events = new EventTarget()
  const context = {
    state: 'suspended' as AudioContextState,
    resumed: 0,
    async resume() {
      this.resumed++
      this.state = 'running'
    },
  }
  unlockAudioOnGesture(events, () => context)
  return { events, context }
}

export default async () => {
  await describe('the audio of the page', async () => {
    for (const gesture of ['keydown', 'pointerup', 'touchend']) {
      await it(`wakes on the first ${gesture}`, async () => {
        const { events, context } = page()
        events.dispatchEvent(new Event(gesture))
        expect(context.state).toBe('running')
      })
    }

    await it('is left alone while it runs', async () => {
      const { events, context } = page()
      events.dispatchEvent(new Event('keydown'))
      events.dispatchEvent(new Event('keydown'))
      expect(context.resumed).toBe(1)
    })
  })
}
