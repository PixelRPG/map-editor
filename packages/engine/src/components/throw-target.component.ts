import { Component } from 'excalibur'

/**
 * On whoever a thrown thing can hit: an enemy (`entity/specs/hostile.ts`). `CarrySystem` says that it was
 * hit (`THING_HIT`) and knows nothing of a fight; what comes of it is for `ThrownHitSystem`.
 */
export class ThrowTargetComponent extends Component {}
