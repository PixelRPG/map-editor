import { describe, expect, it } from '@gjsify/unit'
import { EngineEvent } from '../types/index.ts'
import { EngineBus } from './engine-bus.ts'

export default async () => {
  await describe('the event bus of an engine', async () => {
    await it('tells whoever hears all what was said first, also when an answer says something itself', async () => {
      const bus = new EngineBus()
      // An empty text is closed while it is being opened.
      bus.on(EngineEvent.SHOW_TEXT_REQUESTED, () => bus.emit(EngineEvent.DIALOGUE_CLOSED, {}))
      const later: string[] = []
      bus.on(EngineEvent.SHOW_TEXT_REQUESTED, () => void later.push('text'))
      bus.on(EngineEvent.DIALOGUE_CLOSED, () => void later.push('closed'))
      const all: string[] = []
      const stop = bus.hearAll((type) => void all.push(type))
      bus.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: '' })
      expect(all).toStrictEqual([EngineEvent.SHOW_TEXT_REQUESTED, EngineEvent.DIALOGUE_CLOSED])
      // What a plain listener gets, and why it is not enough.
      expect(later).toStrictEqual(['closed', 'text'])
      stop()
      bus.emit(EngineEvent.DIALOGUE_CLOSED, {})
      expect(all).toHaveLength(2)
    })
  })
}
