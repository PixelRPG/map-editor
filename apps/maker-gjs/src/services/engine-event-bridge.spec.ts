import { describe, expect, it } from '@gjsify/unit'
import type { EngineController } from './engine-controller.ts'
import { wireEngineEvents } from './engine-event-bridge.ts'

type Handler = (payload: unknown) => void

function wire() {
  const handlers = new Map<string, Handler>()
  const engine = { on: (event: string, h: Handler) => handlers.set(event, h) } as unknown as EngineController
  const toasts: string[] = []
  let flagSets = 0
  const noop = () => {}
  wireEngineEvents(engine, {
    showToast: noop,
    setZoom: noop,
    setCursorTile: noop,
    setHistoryEnabled: noop,
    adoptPickedTile: noop,
    selectPlacement: noop,
    requestPlacementContext: noop,
    placementMoved: noop,
    arrivalPicked: noop,
    setLayerFlag: noop,
    refreshLayers: noop,
    mapLoaded: noop,
    pointerInput: noop,
    dialogueClosed: () => toasts.push('closed'),
    itemPickedUp: (id, qty) => toasts.push(`${id}×${qty}`),
    soundRequested: (sound) => toasts.push(sound),
    flagSet: () => flagSets++,
  })
  return { fire: (e: string, p: unknown) => handlers.get(e)?.(p), toasts, flagSets: () => flagSets }
}

export default () => {
  describe('engine event bridge', () => {
    it('refreshes live state on a flag change without a toast', () => {
      const b = wire()
      b.fire('flag-set', { flag: 'coins', value: 3 })
      expect(b.flagSets()).toBe(1)
      expect(b.toasts.length).toBe(0)
    })
    it('tells the window when the text box closes', () => {
      const b = wire()
      b.fire('dialogue-closed', undefined)
      expect(b.toasts[0]).toBe('closed')
    })
    it('hands an item pick-up and a sound request to the window', () => {
      const b = wire()
      b.fire('item-picked-up', { itemId: 'gem', qty: 3 })
      b.fire('play-sfx', { sound: 'ding' })
      expect(b.toasts[0]).toBe('gem×3')
      expect(b.toasts[1]).toBe('ding')
    })
  })
}
