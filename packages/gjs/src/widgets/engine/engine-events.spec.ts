import { EngineEvent, type EngineEventMap, EngineStatus } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'
import { EventEmitter } from 'excalibur'
import { type EngineEventSink, forwardEngineEvents } from './engine-events.ts'

type Said = { emit(type: string, event: unknown): void; on(type: string, heard: (event: unknown) => void): void }

function relayed() {
  const events = new EventEmitter<EngineEventMap>()
  const signals: unknown[][] = []
  const sink: EngineEventSink = {
    events: new EventEmitter<EngineEventMap>(),
    emit: (...signal) => void signals.push(signal),
    status: EngineStatus.INITIALIZING,
  }
  const subscriptions = forwardEngineEvents({ events } as unknown as Parameters<typeof forwardEngineEvents>[0], sink)
  return { engine: events as unknown as Said, host: sink.events as unknown as Said, signals, sink, subscriptions }
}

export default async () => {
  await describe('forwardEngineEvents', async () => {
    await it('passes on every event there is, once and as it was said', async () => {
      const { engine, host } = relayed()
      const heard: unknown[][] = []
      const all = Object.values(EngineEvent)
      for (const event of all) host.on(event, (said) => heard.push([event, said]))
      const words = all.map((event) => [event, { event }])
      for (const [event, said] of words) engine.emit(event as string, said)
      expect(heard.length).toBe(all.length)
      expect(heard.every(([event, said], at) => event === words[at][0] && said === words[at][1])).toBe(true)
    })

    await it('says four of them as a signal, and knows the status before anybody hears of it', async () => {
      const { engine, host, signals, sink } = relayed()
      const known: EngineStatus[] = []
      host.on(EngineEvent.STATUS_CHANGED, () => known.push(sink.status))
      engine.emit(EngineEvent.STATUS_CHANGED, { status: EngineStatus.READY })
      engine.emit(EngineEvent.PROJECT_LOADED, { projectPath: 'game-project.json' })
      engine.emit(EngineEvent.MAP_LOADED, { mapId: 'village' })
      engine.emit(EngineEvent.ERROR, { message: 'no' })
      engine.emit(EngineEvent.QUIT_REQUESTED, {})
      expect(known).toStrictEqual([EngineStatus.READY])
      expect(signals).toStrictEqual([
        [EngineEvent.STATUS_CHANGED, EngineStatus.READY],
        [EngineEvent.PROJECT_LOADED, 'game-project.json'],
        [EngineEvent.MAP_LOADED, 'village'],
        [EngineEvent.ERROR, 'no'],
      ])
    })

    await it('is silent once it was let go', async () => {
      const { engine, host, subscriptions } = relayed()
      let heard = 0
      host.on(EngineEvent.PROJECT_LOADED, () => void heard++)
      for (const subscription of subscriptions) subscription.close()
      engine.emit(EngineEvent.PROJECT_LOADED, 'game-project.json')
      expect(heard).toBe(0)
    })
  })
}
