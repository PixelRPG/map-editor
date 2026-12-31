import { Component } from 'excalibur'

/**
 * A thing a hero can lift, carry over the head, throw and put down (`CarrySystem`). Where it was
 * left is in the save record, see `services/moved-things.ts`.
 */
export class CarriableComponent extends Component {
  constructor(
    /** It goes to pieces where it lands after a throw (`services/breaking.ts`). */
    public readonly breaks: boolean = false,
    /** What lies there then: an item, or something of the library called the same. */
    public readonly dropItemId: string | null = null,
  ) {
    super()
  }
}
