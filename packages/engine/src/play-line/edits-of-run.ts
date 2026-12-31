import type { Command, CommandDirection } from '../commands/types.ts'
import type { MapCopy } from '../sync/map-copy.ts'
import { heardEdit } from '../sync/session-controller.ts'
import { EngineEvent } from '../types/index.ts'
import type { EngineBus } from '../utils/engine-bus.ts'
import { mayChangeInRun } from './edit-in-run.ts'
import { type EditWord, WHOLE_MAP } from './messages.ts'

export interface EditsOfRunHost {
  /** Whether a run is on here. Between two runs the game is built, and the next run brings all of it. */
  isRunOn(): boolean
  /** The map on the screen, which an edit means that names none. */
  shownMapId(): string | undefined
  /** One of the maps as it is now; `null` = it is not at hand. */
  mapNow(mapId: string): MapCopy | null
  /** An edit was done: for everybody who plays along now. */
  tell(word: EditWord): void
}

/**
 * Hears what whoever leads a run changes of a map while it goes on, by their own hand
 * or a friend's who builds along, and puts it into the words of the line. It is there
 * for the whole run, with or without a guest: the game somebody is given may be older
 * than an edit nobody was there for.
 */
export class EditsOfRun {
  /** The maps that were changed in the run. One of a run before is some KB too many that change nothing. */
  private readonly changed = new Set<string>()
  private readonly stops: readonly { close(): void }[]

  constructor(
    events: EngineBus,
    private readonly host: EditsOfRunHost,
  ) {
    this.stops = [
      events.on(EngineEvent.COMMAND_EXECUTED, ({ command, redo, mapId }) =>
        this.hear(command, redo ? 'redo' : 'apply', mapId),
      ),
      events.on(EngineEvent.COMMAND_REVERTED, ({ command, mapId }) => this.hear(command, 'revert', mapId)),
      events.on(EngineEvent.REMOTE_COMMAND_APPLIED, ({ command, direction }) => this.hear(command, direction)),
    ]
  }

  /** Every changed map as it is now, for somebody who heard of no edit so far, before they look at a map. */
  get wholeMaps(): readonly EditWord[] {
    return [...this.changed].flatMap((mapId): EditWord[] => {
      const payload = this.host.mapNow(mapId)
      return payload ? [{ mapId, kind: WHOLE_MAP, payload, direction: 'apply' }] : []
    })
  }

  stop(): void {
    for (const stop of this.stops) stop.close()
  }

  private hear(command: Command, direction: CommandDirection, mapId = this.host.shownMapId()): void {
    if (!this.host.isRunOn()) this.changed.clear()
    else if (mapId !== undefined && mayChangeInRun(command)) {
      this.changed.add(mapId)
      this.host.tell({ mapId, ...heardEdit(command, direction), direction })
    }
  }
}
