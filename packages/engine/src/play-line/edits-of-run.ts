import type { Command, CommandDirection } from '../commands/types.ts'
import { heardEdit } from '../sync/session-controller.ts'
import { EngineEvent } from '../types/index.ts'
import type { EngineBus } from '../utils/engine-bus.ts'
import { isLedKind } from './led-payload.ts'
import type { EditWord } from './messages.ts'

export interface EditsOfRunHost {
  /** The map on the screen, which an edit means that names none. */
  shownMapId(): string | undefined
  /** An edit was done: for everybody who plays along now. */
  tell(word: EditWord): void
}

/**
 * Hears what whoever leads a run changes of a map while it goes on, by their own hand
 * or a friend's who builds along, and puts it into the words of the line. Whoever was not there
 * to hear of one finds it by the marks of the next scene (`GameMarks`).
 */
export class EditsOfRun {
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

  stop(): void {
    for (const stop of this.stops) stop.close()
  }

  hear(command: Command, direction: CommandDirection, mapId = this.host.shownMapId()): void {
    // What is no step of anybody has no word on the line.
    if (mapId !== undefined && isLedKind(command.kind))
      this.host.tell({ mapId, ...heardEdit(command, direction), direction })
  }
}
