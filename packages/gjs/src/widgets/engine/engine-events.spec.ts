import { EngineEvent, type EngineEventMap } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'
import { EventEmitter } from 'excalibur'
import { forwardEngineEvents } from './engine-events.ts'

export default async () => {
  await describe('forwardEngineEvents', async () => {
    // A host hears only what is relayed: an event left out of the list is silent in the maker.
    await it('relays what happens to items in a run, and a door that leads nowhere', async () => {
      const events = new EventEmitter<EngineEventMap>()
      const sink = new EventEmitter<EngineEventMap>()
      forwardEngineEvents({ events } as unknown as Parameters<typeof forwardEngineEvents>[0], {
        events: sink,
        emit: () => {},
        status: undefined as never,
      })
      const heard: string[] = []
      sink.on(EngineEvent.ITEM_PICKED_UP, ({ itemId }) => heard.push(`picked:${itemId}`))
      sink.on(EngineEvent.ITEM_MISSING, ({ itemId }) => heard.push(`missing:${itemId}`))
      sink.on(EngineEvent.TARGET_MISSING, () => heard.push('nowhere'))
      sink.on(EngineEvent.WORDS_MISSING, () => heard.push('no words'))
      sink.on(EngineEvent.WAY_BLOCKED, ({ tiles }) => heard.push(`blocked:${tiles.length}`))
      events.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'key', qty: 1 })
      events.emit(EngineEvent.ITEM_MISSING, { itemId: '' })
      events.emit(EngineEvent.TARGET_MISSING, {})
      events.emit(EngineEvent.WORDS_MISSING, {})
      events.emit(EngineEvent.WAY_BLOCKED, { mapId: 'm', tiles: [{ tileX: 1, tileY: 2 }] })
      expect(heard).toStrictEqual(['picked:key', 'missing:', 'nowhere', 'no words', 'blocked:1'])
    })

    await it('relays the taps that move a thing, point a door and set a stop', async () => {
      const events = new EventEmitter<EngineEventMap>()
      const sink = new EventEmitter<EngineEventMap>()
      forwardEngineEvents({ events } as unknown as Parameters<typeof forwardEngineEvents>[0], {
        events: sink,
        emit: () => {},
        status: undefined as never,
      })
      const heard: string[] = []
      sink.on(EngineEvent.PLACEMENT_MOVE_REQUESTED, ({ placementId }) => heard.push(`move:${placementId}`))
      sink.on(EngineEvent.ARRIVAL_PICK_REQUESTED, ({ targetMapId }) => heard.push(`arrive:${targetMapId}`))
      sink.on(EngineEvent.ROUND_STOP_REQUESTED, ({ placementId }) => heard.push(`stop:${placementId}`))
      const coords = { x: 3, y: 4 }
      events.emit(EngineEvent.PLACEMENT_MOVE_REQUESTED, { placementId: 'sign', coords })
      events.emit(EngineEvent.ARRIVAL_PICK_REQUESTED, {
        askId: 'ask-1',
        targetMapId: 'house',
        coords,
      })
      events.emit(EngineEvent.ROUND_STOP_REQUESTED, { placementId: 'guard', coords })
      expect(heard).toStrictEqual(['move:sign', 'arrive:house', 'stop:guard'])
    })

    await it('relays that a thing went off and that its text box closed', async () => {
      const events = new EventEmitter<EngineEventMap>()
      const sink = new EventEmitter<EngineEventMap>()
      forwardEngineEvents({ events } as unknown as Parameters<typeof forwardEngineEvents>[0], {
        events: sink,
        emit: () => {},
        status: undefined as never,
      })
      const heard: string[] = []
      sink.on(EngineEvent.TRIGGER_FIRED, ({ entityId }) => heard.push(`fired:${entityId}`))
      sink.on(EngineEvent.DIALOGUE_CLOSED, () => heard.push('closed'))
      events.emit(EngineEvent.TRIGGER_FIRED, { entityId: 7, by: 'action-button' })
      events.emit(EngineEvent.DIALOGUE_CLOSED, {})
      expect(heard).toStrictEqual(['fired:7', 'closed'])
    })

    await it('relays that the story of a run is over', async () => {
      const events = new EventEmitter<EngineEventMap>()
      const sink = new EventEmitter<EngineEventMap>()
      forwardEngineEvents({ events } as unknown as Parameters<typeof forwardEngineEvents>[0], {
        events: sink,
        emit: () => {},
        status: undefined as never,
      })
      const heard: string[] = []
      sink.on(EngineEvent.ENDING_REACHED, ({ text }) => heard.push(String(text)))
      events.emit(EngineEvent.ENDING_REACHED, { text: 'The End' })
      expect(heard).toStrictEqual(['The End'])
    })
  })
}
