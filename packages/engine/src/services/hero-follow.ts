import type { MapScene } from '../scenes/map.scene.ts'
import { EngineEvent, type EngineEventMap, type FollowedHero } from '../types/index.ts'
import type { AssistantPresenceController } from './assistant-presence.ts'
import { heroOf } from './heroes.ts'
import { isBuiltInRun } from './runtime-mode.ts'
import { isSeatedOverLine, nameOfPlayer } from './seats.ts'

type Said = EngineEventMap[EngineEvent.HERO_FOLLOWED]

/** Whoever builds in a run keeps a friend who plays there in view, until one of the two has done with it. */
export class HeroFollow {
  private now: FollowedHero | null = null

  /** `scene`: the map on the screen, `null` while another one opens. */
  constructor(
    private readonly engine: object,
    private readonly scene: () => MapScene | null,
    private readonly camera: Pick<AssistantPresenceController, 'panCameraTo' | 'stopCameraFollow'>,
    private readonly events: { emit(type: EngineEvent.HERO_FOLLOWED, said: Said): void },
  ) {}

  /** `null` ends it. */
  follow(playerId: string | null): void {
    if (playerId === (this.now?.playerId ?? null)) return
    if (this.now) this.camera.stopCameraFollow()
    const name = playerId === null ? undefined : nameOfPlayer(this.engine, playerId)
    this.say(playerId === null ? null : { playerId, ...(name && { name }), isHere: true })
    this.tick()
  }

  /** With each frame: they walk on, go through a door, come back or leave the game. */
  tick(): void {
    const { now, camera } = this
    const scene = now && this.scene()
    if (!scene) return
    if (!isBuiltInRun(scene) || !isSeatedOverLine(this.engine, now.playerId)) {
      this.follow(null)
      return
    }
    const hero = heroOf(scene, now.playerId)
    if (hero) camera.panCameraTo(hero.pos.x, hero.pos.y)
    else if (now.isHere) camera.stopCameraFollow()
    if (now.isHere !== (hero !== null)) this.say({ ...now, isHere: hero !== null })
  }

  private say(hero: FollowedHero | null): void {
    this.now = hero
    this.events.emit(EngineEvent.HERO_FOLLOWED, { hero })
  }
}
