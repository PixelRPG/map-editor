/** A list of seats that cannot be played: two on the same keys or gamepad, too many, or without the player of this device. */
export class SeatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SeatError'
  }
}
