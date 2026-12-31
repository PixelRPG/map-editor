import { Component } from 'excalibur'
import type { PlaysElsewhere } from '../types/plays-elsewhere.ts'

/**
 * Who plays on another map than this one; absent = nobody does. On the session
 * singleton. Where the run is led `WhoIsElsewhereSystem` writes it, and it crosses with who
 * is there, so every device says the same about the others. Runtime only and never saved.
 */
export class PlaysElsewhereComponent extends Component {
  constructor(public readonly all: readonly PlaysElsewhere[]) {
    super()
  }
}
