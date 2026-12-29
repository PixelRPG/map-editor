import type { SignallingPeer } from './types.ts'

/** One end of a line that writes down what it hears. */
export class FakePeer implements SignallingPeer {
  readonly received: unknown[] = []
  readonly closedWith: Array<number | undefined> = []

  send(frame: string): void {
    this.received.push(JSON.parse(frame))
  }

  close(code?: number): void {
    this.closedWith.push(code)
  }
}
