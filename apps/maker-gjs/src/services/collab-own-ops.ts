import { type Command, decodeOperation, liftOf, markOwn, type Operation, type OwnEdit } from '@pixelrpg/engine'

/** An own edit, and what names it on the wire. */
type SentEdit = OwnEdit & Pick<Operation, 'seq' | 'mapId' | 'edit'>

/**
 * The guest's edits the host has not confirmed yet. When both edit the same
 * place in the same moment, each sees the other's edit last, and the two maps
 * would differ from then on. The host's order counts: the guest puts its own
 * unconfirmed edits on top again, which is what the host is about to do.
 */
export class UnconfirmedOps {
  private edits: SentEdit[] = []

  /** `awaiting` hears which edits of a map wait, whenever that changes. */
  constructor(private readonly awaiting: (mapId: string, edits: ReadonlySet<string>) => void = () => {}) {}

  /** `lift` as in `EngineEvent.COMMAND_EXECUTED`; an edit that is made for the first time says itself what it covered. */
  sent(op: Operation, lift?: Command): void {
    const edit = decodeOperation(op)
    if (!edit) return
    markOwn(edit.command)
    this.edits.push({ ...edit, seq: op.seq, mapId: op.mapId, edit: op.edit, lift: lift ?? liftOf(edit.command) })
    this.tell([op.mapId])
  }

  /** The host has applied all our ops below `nextSeq`. */
  confirm(nextSeq: number | undefined): void {
    if (nextSeq === undefined) return
    const done = this.edits.filter(({ seq }) => seq < nextSeq)
    this.edits = this.edits.filter(({ seq }) => seq >= nextSeq)
    this.tell(done.map(({ mapId }) => mapId))
  }

  private tell(maps: readonly (string | undefined)[]): void {
    for (const id of new Set(maps)) {
      const names = this.edits.flatMap(({ mapId, edit }) => (mapId === id && edit ? [edit] : []))
      if (id !== undefined) this.awaiting(id, new Set(names))
    }
  }

  get any(): boolean {
    return this.edits.length > 0
  }

  /** Ours on the same map that the host had not seen when it sent `op`, oldest first. */
  crossedBy(op: Operation): readonly OwnEdit[] {
    if (op.seen === undefined) return []
    this.confirm(op.seen)
    return this.edits.filter(({ mapId }) => mapId === op.mapId)
  }
}
