import type { Operation } from '@pixelrpg/engine'

/**
 * The guest's edits the host has not confirmed yet. When both edit the same
 * place in the same moment, each sees the other's edit last, and the two maps
 * would differ from then on. The host's order counts: the guest puts its own
 * unconfirmed edits on top again, which is what the host is about to do.
 */
export class UnconfirmedOps {
  private ops: Operation[] = []

  sent(op: Operation): void {
    this.ops.push(op)
  }

  /** The host has applied all our ops below `nextSeq`. */
  confirm(nextSeq: number | undefined): void {
    if (nextSeq !== undefined) this.ops = this.ops.filter(({ seq }) => seq >= nextSeq)
  }

  get any(): boolean {
    return this.ops.length > 0
  }

  /** Ours on the same map that the host had not seen when it sent `op`, oldest first. */
  crossedBy(op: Operation): readonly Operation[] {
    if (op.seen === undefined) return []
    this.confirm(op.seen)
    return this.ops.filter(({ mapId }) => mapId === op.mapId)
  }
}
