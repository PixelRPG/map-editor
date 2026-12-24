import { Component } from 'excalibur'
import type { TalkPlace } from '../services/dialogue-layout.ts'

/**
 * Where the text box and its answers are on this screen: data on the session
 * singleton, written only by `DialogueSystem` when a box opens. It outlives
 * the box, so the Skip control stays put between two of them. Runtime and
 * local, like {@link DialogueStateComponent}.
 */
export class TalkPlaceComponent extends Component {
  constructor(public place: TalkPlace) {
    super()
  }
}
