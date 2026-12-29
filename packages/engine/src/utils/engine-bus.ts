import { EventEmitter } from 'excalibur'
import type { EngineEventMap } from '../types/engine-events.ts'

type Hears = (type: string, event: unknown) => void

/**
 * The event bus of an engine, with one thing more than Excalibur's:
 * {@link hearAll}. A listener put on with `on` hears what is said while an event
 * is being answered before the event itself, if it came later than whoever
 * answers. Whoever has to say it all again elsewhere needs the order it was said in.
 */
export class EngineBus extends EventEmitter<EngineEventMap> {
  private readonly ears = new Set<Hears>()

  /** `hears` gets every event before anybody answers it. Returns how to stop. */
  hearAll(hears: Hears): () => void {
    this.ears.add(hears)
    return () => void this.ears.delete(hears)
  }

  override emit<E extends string & keyof EngineEventMap>(type: E, event: EngineEventMap[E]): void
  override emit(type: string, event?: unknown): void
  override emit(type: string, event?: unknown): void {
    for (const hears of [...this.ears]) hears(type, event)
    super.emit(type, event)
  }
}
