import { type Command, decodeOperation, liftOf, markOwn, type Operation, type OwnEdit } from '@pixelrpg/engine'

/** An own edit, and what names it on the wire. */
type SentEdit = OwnEdit & Pick<Operation, 'seq' | 'mapId'>

/**
 * The guest's edits the host has not confirmed yet. When both edit the same
 * place in the same moment, each sees the other's edit last, and the two maps
 * would differ from then on. The host's order counts: the guest puts its own
 * unconfirmed edits on top again, which is what the host is about to do.
 */
export class UnconfirmedOps {
  private edits: SentEdit[] = []

  /** `lift` as in `EngineEvent.COMMAND_EXECUTED`; an edit that is made for the first time says itself what it covered. */
  sent(op: Operation, lift?: Command): void {
    const edit = decodeOperation(op)
    if (!edit) return
    markOwn(edit.command)
    this.edits.push({ ...edit, seq: op.seq, mapId: op.mapId, lift: lift ?? liftOf(edit.command) })
  }

  /** The host has applied all our ops below `nextSeq`. */
  confirm(nextSeq: number | undefined): void {
    if (nextSeq !== undefined) this.edits = this.edits.filter(({ seq }) => seq >= nextSeq)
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
