import {
  type GameProjectData,
  type ProjectOp,
  type ValueRef,
  isRecordOp,
  isValueOp,
  writtenOver,
  RecordOrder,
} from '@pixelrpg/engine'
import { RecentWords, textsOf } from './recent-words.ts'
import type { ProjectOpSender, ProjectSyncSession, SharedRecord } from './project-store-broadcast.ts'

/** What {@link SessionLines} needs of the open project. */
export interface SessionLinesHost {
  data(): GameProjectData | null
  /** Whether what is being stored now was typed over words of the friend. */
  isWritingOver(): boolean
  /** The edit with what is in the files it names. */
  marked(op: ProjectOp): ProjectOp
}

/** What {@link SessionLines.sharedRecord} cannot know by itself. */
export interface RecordSource {
  valueNow(ref: ValueRef): unknown
  /** A sheet or a map of the peer is being read, and edits of it wait for that. */
  isLoading(): boolean
  /** A file the friend on this line named is on its way. */
  isFetching(line?: string): boolean
  gone(line: string): void
}

/**
 * The lines to the friends in a session: one to the host for a guest, one to
 * each guest for a host.
 *
 * Every edit of the project goes out and is passed on past the
 * {@link RecordOrder} of its line, which counts it, so that both ends come to
 * the same project whichever edit arrived first. Nobody else has to know that
 * there are lines, or number an edit.
 */
export class SessionLines {
  private _session: ProjectSyncSession | null = null
  /** By line: a host counts with every guest on its own. */
  private readonly _orders = new Map<string, RecordOrder>()

  /** What was written here lately: only of these words it is news that they are gone. */
  private readonly _written = new RecentWords()

  constructor(private readonly host: SessionLinesHost) {}

  private get data(): GameProjectData | null {
    return this.host.data()
  }

  get session(): ProjectSyncSession | null {
    return this._session
  }

  /** Another session, or none: everybody counts from the start. */
  attach(session: ProjectSyncSession | null): void {
    this._session = session
    this._orders.clear()
    // Now: it keeps the game as the host has it, without what is done here from now on.
    if (session?.isGuest) this.order()
  }

  /** Another project is open. */
  open(): void {
    for (const order of this._orders.values()) order.open(this.data, this._session?.recordStart)
  }

  /** The order of the edits between us and the friend on this line. */
  order(from = ''): RecordOrder {
    const line = this._session?.isGuest ? '' : from
    const known = this._orders.get(line)
    if (known) return known
    const order = new RecordOrder(this._session?.isGuest ?? false)
    order.open(this.data, this._session?.recordStart)
    this._orders.set(line, order)
    return order
  }

  /** The way out for every `__project/*` edit: past {@link order}, which counts them. `null` without a session. */
  get out(): ProjectOpSender | null {
    const session = this._session
    if (!session) return null
    return {
      sendProjectOp: (build) =>
        session.sendProjectOp((stamp) => {
          const op = this.host.marked(this.order(stamp.to).sent(build(stamp)))
          if (isRecordOp(op) || isValueOp(op)) this._written.add(textsOf(writtenOver(op)?.changes, op.payload))
          return this.host.isWritingOver() ? { ...op, over: true } : op
        }),
    }
  }

  /** Host only: what came by the line `from` is in our game now, and the other guests get it in this place of the order. */
  passOn(op: ProjectOp, from: string | undefined): void {
    if (from === undefined) return
    this._session?.passOn?.(from, ({ peerId, seq, to = '', by }) => {
      const knew = this.order(from).firstUnseen(op, to)
      const { knew: _, ...edit } = op
      const passed = { ...edit, peerId, seq, by: by ?? op.peerId, ...(knew === undefined ? {} : { knew }) } as ProjectOp
      return this.order(to).sent(passed, { line: from, seq: op.seq })
    })
  }

  /** Whether these words were lately written here. */
  hasWritten(words: string): boolean {
    return this._written.has(words)
  }

  /** What the session compares with the other side; it can say that a guest is gone, too. */
  sharedRecord(data: GameProjectData, { valueNow, isLoading, isFetching, gone }: RecordSource): SharedRecord {
    return {
      digest: (line) => this.order(line).digest(data, valueNow),
      counts: (line) => this.order(line).counts,
      get isLoading() {
        return isLoading()
      },
      isFetching: (line) => isLoading() || isFetching(line),
      shared: (line) => this.order(line).shared(),
      confirm: (seen, line) => this.order(line).confirm(seen),
      gone: (line) => {
        this._orders.delete(line)
        gone(line)
      },
    }
  }
}
