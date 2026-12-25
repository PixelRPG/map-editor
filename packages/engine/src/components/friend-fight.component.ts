import { Component } from 'excalibur'

/** A friend who has helped in a fight, for as long as they are on this map. */
export class FriendFightComponent extends Component {
  /** Combat clock before which they do not hit again. */
  public nextHitAtMs = 0
}
