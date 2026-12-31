import { Component } from 'excalibur'

/** What a thrown thing does to an enemy it meets: takes a heart, makes them see stars, or neither. A heart brings the stars along. */
export const THROW_HITS = ['heart', 'stars', 'nothing'] as const
export type ThrowHit = (typeof THROW_HITS)[number]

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
    public readonly hit: ThrowHit = 'heart',
  ) {
    super()
  }
}
