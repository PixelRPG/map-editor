/** An engine that is done must leave nothing behind that holds it: each opened map builds a new one. */

import { describe, expect, it } from '@gjsify/unit'
import { Engine } from './engine.ts'
import { UndoStackComponent } from './components/undo-stack.component.ts'
import { SessionState } from './utils/session-state.ts'
import { pretendedCanvas } from './utils/pretended-gl.fixture.ts'

const DOM_AVAILABLE = typeof document !== 'undefined'

/** What `target` still listens to once `run` is over, by event name. */
function leftListening(target: EventTarget, run: () => void): string[] {
  const heard: { type: string; listener: unknown }[] = []
  const { addEventListener, removeEventListener } = target
  target.addEventListener = (type: string, listener: EventListener, options?: AddEventListenerOptions) => {
    heard.push({ type, listener })
    addEventListener.call(target, type, listener, options)
  }
  target.removeEventListener = (type: string, listener: EventListener, options?: EventListenerOptions) => {
    const at = heard.findIndex((each) => each.type === type && each.listener === listener)
    if (at >= 0) heard.splice(at, 1)
    removeEventListener.call(target, type, listener, options)
  }
  try {
    run()
  } finally {
    target.addEventListener = addEventListener
    target.removeEventListener = removeEventListener
  }
  return heard.map(({ type }) => type)
}

export default async () => {
  await describe('Engine.dispose', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document')
      return
    }

    await it('stops listening on the document', async () => {
      const left = leftListening(document, () => new Engine(pretendedCanvas()).dispose())
      expect(left).toStrictEqual([])
    })

    await it('lets go of who hears its keyboard, which stays on the window', async () => {
      const engine = new Engine(pretendedCanvas())
      const { keyboard } = engine.excalibur.input
      let heard = 0
      keyboard.on('press', () => heard++)
      engine.dispose()
      keyboard.events.emit('press', undefined as never)
      expect(heard).toBe(0)
    })

    await it('cannot be reached through the undo steps of its last map', async () => {
      const engine = new Engine(pretendedCanvas())
      const stack = new UndoStackComponent()
      SessionState.set(engine.excalibur.currentScene, stack)
      engine.dispose()
      expect(stack.owner?.scene ?? null).toBe(null)
    })
  })
}
