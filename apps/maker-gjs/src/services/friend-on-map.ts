import type { FollowedHero } from '@pixelrpg/engine'
import type { FollowedAway } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { WindowToasts } from '../widgets/window-toasts.ts'
import type { CollabPresenceController } from './collab-presence-controller.ts'
import { Matter } from './matters.ts'

export interface FriendOnMapHost {
  readonly toasts: Pick<WindowToasts, 'about' | 'answer'>
  /** Those who build along can be followed as well. */
  readonly presence: Pick<CollabPresenceController, 'followParticipant'> & { readonly followedPeerId: string | null }
  engine(): { readonly excalibur: { followHero(playerId: string | null): void } | null } | null
  mapView(): { setFollowing(name: string | null, away?: FollowedAway | null): void }
}

/**
 * A tap on the hero of a friend says who it is, and the camera can go along with them while somebody builds.
 * There is one camera with one banner, for those who build along as well, so both are told here.
 */
export class FriendOnMap {
  private _hero: FollowedHero | null = null
  private _peer: readonly [name: string | null, away: FollowedAway | null] = [null, null]

  constructor(private readonly _host: FriendOnMapHost) {}

  /** Whether the camera is somebody else's now. */
  get isFollowing(): boolean {
    return this._hero !== null || this._host.presence.followedPeerId !== null
  }

  tapped({ playerId, name }: { readonly playerId: string; readonly name?: string }): void {
    const { toasts } = this._host
    // Translators: %s is the name of a friend who plays along from another device.
    const words = name ? _('That is %s.').replace('%s', () => name) : _('Somebody plays with you here.')
    toasts.about(Matter.FriendOnMap, () => toasts.answer(words, _('Follow'), () => this._follow(playerId)))
  }

  /** The engine has their hero in view, has lost them through a door, or has done with it. */
  heroFollowed(now: FollowedHero | null): void {
    this._hero = now
    this._show()
  }

  /** Somebody who builds along is followed, or nobody is. */
  peerFollowed(name: string | null, away: FollowedAway | null): void {
    this._peer = [name, away]
    if (name !== null) this._engine?.followHero(null)
    this._show()
  }

  /** The camera is the person's own again. */
  stop(): void {
    if (this._hero) this._engine?.followHero(null)
    if (this._host.presence.followedPeerId !== null) this._host.presence.followParticipant(null)
  }

  /** The run is over. Its engine may be gone with it, so nobody waits for its answer. */
  runEnded(): void {
    if (!this._hero) return
    this._engine?.followHero(null)
    this.heroFollowed(null)
  }

  private get _engine() {
    return this._host.engine()?.excalibur ?? null
  }

  private _follow(playerId: string): void {
    this.stop()
    this._engine?.followHero(playerId)
  }

  private _show(): void {
    const hero = this._hero
    if (hero) this._host.mapView().setFollowing(hero.name ?? _('Somebody'), hero.isHere ? null : 'elsewhere')
    else this._host.mapView().setFollowing(...this._peer)
  }
}
