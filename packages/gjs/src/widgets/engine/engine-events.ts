import { EngineEvent, type EngineEventMap, type EngineStatus, type Engine as ExcaliburEngine } from '@pixelrpg/engine'
import type { EventEmitter, Subscription } from 'excalibur'

/** The widget-side sink an engine's events are relayed onto. */
export interface EngineEventSink {
  /** Typed relay for engine-aware consumers. */
  events: EventEmitter<EngineEventMap>
  /** GObject signal emit — a single extracted field per event, for Blueprint binds. */
  emit(signal: string, ...args: unknown[]): void
  /** Mirror of `EngineEvent.STATUS_CHANGED`, exposed as a plain widget field. */
  status: EngineStatus
}

/** The events that are a GObject signal as well, and the one field it carries. */
const SIGNALS: { readonly [E in EngineEvent]?: (said: EngineEventMap[E]) => string } = {
  [EngineEvent.STATUS_CHANGED]: ({ status }) => status,
  [EngineEvent.PROJECT_LOADED]: ({ projectPath }) => projectPath,
  [EngineEvent.MAP_LOADED]: ({ mapId }) => mapId,
  [EngineEvent.ERROR]: ({ message }) => message,
}

/**
 * Relay every engine event onto `sink`: to its own `EventEmitter`, and the few
 * in {@link SIGNALS} out as a GObject signal too.
 *
 * Every one there is, not a list of those a host needs: one that is missing
 * there is silence, and nothing says so. It costs next to nothing: two who play
 * make an event in every seventh frame, a finger that drags one for each move,
 * and one that nobody hears takes less than a tenth of a microsecond.
 *
 * Returns the subscriptions so the caller can release them on teardown.
 */
export function forwardEngineEvents(engine: ExcaliburEngine, sink: EngineEventSink): Subscription[] {
  const relay = <E extends EngineEvent>(event: E) =>
    engine.events.on(event, (said) => {
      sink.events.emit(event, said)
      const field = SIGNALS[event]
      if (field) sink.emit(event, field(said))
    })

  return [
    // Before anybody hears of it.
    engine.events.on(EngineEvent.STATUS_CHANGED, ({ status }) => {
      sink.status = status
    }),
    ...Object.values(EngineEvent).map((event) => relay(event)),
  ]
}
