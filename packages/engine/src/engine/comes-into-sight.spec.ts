/** A map comes into sight or goes out of it while it is played, and nobody who plays there notices. */

import { describe, expect, it } from '@gjsify/unit'
import { Actor } from 'excalibur'
import { DialogueStateComponent } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { pauseRun, resumeRun } from '../services/run-pause.ts'
import { applyGameSystemsSet } from '../sync/project-operations.ts'
import type { MapMusic } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { named } from '../utils/named.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { play, SECOND } from './seated-rig.ts'
import { ME } from './two-heroes-rig.ts'

type Loader = Pick<ProjectLoader, 'playElsewhere' | 'mapElsewhere'> & { sounds: { service: unknown } }

const systemsOn = (scene: MapScene) => scene.world.systemManager.systems.map((system) => system.constructor.name)
/** The names of all that is on the map or over it, those that say one. */
const thingsOn = (scene: MapScene) =>
  scene.world.entities
    .filter((entity) => entity.isActive)
    .map(({ name }) => name.replace(/#?\d+$/, ''))
    .sort()

/** We play in the room, with sound and a mood, where an enemy stands far off or `comes` after us. */
async function run({ comes = false } = {}) {
  const enemy = [
    { type: 'visual', spriteSetId: 'none', spriteId: 0 },
    { type: 'stats', maxHp: 3 },
    { type: 'hurtbox' },
    { type: 'movement', tilesPerSec: 2 },
    comes
      ? { type: 'hostile', behaviour: 'chase', aggroTiles: 12, contactDamage: 1, respawn: false }
      : { type: 'hostile', behaviour: 'stationary', aggroTiles: 1, contactDamage: 0, respawn: false },
  ]
  const game = await play([SECOND], { things: [{ id: 'slime', at: [10, 10], components: enemy }] })
  const { engine, data, maps } = game
  // A run keeps the project as it was when it began.
  engine.setRuntimeMode(false)
  applyGameSystemsSet(data, { ...data.gameSystems, atmosphere: { enabled: true }, audio: { enabled: true } })
  data.sounds = ['song', 'drip'].map((id) => ({ id, name: id, path: `${id}.ogg`, kind: 'music' }))
  Object.assign(maps.room, { mood: 'evening', music: { soundId: 'song' } })
  Object.assign(maps.cave, { mood: 'cave', music: { soundId: 'drip' } })
  const { loader } = engine as unknown as { loader: Loader }
  let playing: MapMusic | null = null
  loader.sounds.service = {
    isReady: true,
    play() {},
    cueVisible: () => false,
    currentMusic: () => playing,
    startMusic: ({ id }: { id: string }) => {
      playing = { soundId: id }
    },
    stopMusic: () => {
      playing = null
    },
    holdMusic() {},
    dispose() {},
  }
  await engine.loadMap('room')
  engine.setRuntimeMode(true)
  game.frame(3)
  return { ...game, loader, music: () => playing?.soundId ?? null }
}

export default async () => {
  await describe('a map that goes out of sight and comes back', async () => {
    if (!DOM_AVAILABLE) return

    await it('has the systems it had, in their order', async () => {
      const { scene, frame } = await run()
      const before = systemsOn(scene())
      scene().setOutOfSight(true)
      frame(2)
      const hidden = systemsOn(scene())
      expect(hidden).toStrictEqual(before.filter((name) => hidden.includes(name)))
      for (const name of ['AudioSystem', 'InputSystem', 'HudSystem', 'TileEditorSystem', 'CameraControlSystem'])
        expect([name, before.includes(name), hidden.includes(name)]).toStrictEqual([name, true, false])
      scene().setOutOfSight(false)
      frame(2)
      expect(systemsOn(scene())).toStrictEqual(before)
    })

    await it('has them when nobody has seen it before', async () => {
      const { scene, frame, loader, music } = await run()
      expect(music()).toBe('song')
      await loader.playElsewhere('cave', [SECOND], { tileX: 6, tileY: 5 })
      const cave = loader.mapElsewhere('cave') as MapScene
      frame(3)
      expect([music(), thingsOn(cave).includes('mood')]).toStrictEqual(['song', false])
      cave.setOutOfSight(false)
      expect(systemsOn(cave)).toStrictEqual(systemsOn(scene()))
    })

    await it('shows what is open on it, and an enemy how much it has left at the next hit', async () => {
      const states: Record<string, (game: Awaited<ReturnType<typeof run>>) => void> = {
        nothing: () => {},
        text: ({ engine }) => engine.mapEvents?.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hello' }),
        question: ({ engine }) =>
          engine.mapEvents?.emit(EngineEvent.ASK_REQUESTED, {
            prompt: 'Well?',
            options: ['yes', 'no'].map((id) => ({ id, label: id })),
          }),
        pause: ({ scene }) => pauseRun(scene()),
      }
      const shown: string[] = []
      for (const [name, begin] of Object.entries(states)) {
        const game = await run()
        const { scene, frame, entities } = game
        begin(game)
        frame(3)
        const before = thingsOn(scene())
        const text = SessionState.get(scene(), DialogueStateComponent)
        shown.push(before.join())
        scene().setOutOfSight(true)
        frame(3)
        expect([name, thingsOn(scene()).filter((thing) => thing.startsWith('hud-'))]).toStrictEqual([name, []])
        scene().setOutOfSight(false)
        frame(3)
        // Nothing steps in a pause but its page, so the button it covers comes back after it.
        const isThere = (thing: string) => name !== 'pause' || thing !== 'touch-pause'
        expect([name, ...thingsOn(scene())]).toStrictEqual([name, ...before.filter(isThere)])
        expect(SessionState.get(scene(), DialogueStateComponent) === text).toBe(true)
        if (name === 'pause') {
          resumeRun(scene())
          frame(2)
          expect(thingsOn(scene()).includes('touch-pause')).toBe(true)
        }
        if (name !== 'nothing') continue
        const slime = entities().find(({ name: is }) => is === 'entity:slime') as Actor
        scene().mapEvents.emit(EngineEvent.DAMAGE_DEALT, { target: named(slime), amount: 1 })
        frame()
        expect(thingsOn(scene()).includes('enemy-hearts')).toBe(true)
      }
      // Each of them is something else to see.
      expect(new Set(shown).size).toBe(shown.length)
    })

    await it('goes on as one that is seen all the time', async () => {
      const played = async (isHidden: boolean) => {
        const { scene, frame, engine, entities } = await run({ comes: true })
        frame(10)
        if (isHidden) scene().setOutOfSight(true)
        frame(40)
        scene().mapEvents.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'apple', qty: 1, playerId: SECOND })
        frame(40)
        if (isHidden) scene().setOutOfSight(false)
        frame(200)
        const places = entities().flatMap((one) =>
          one instanceof Actor && /^(player|entity)/.test(one.name) ? [[one.pos.x, one.pos.y]] : [],
        )
        return [engine.getRuntimeSnapshot(), places]
      }
      const seen = await played(false)
      expect(await played(true)).toStrictEqual(seen)
    })

    await it('has its music and its mood again', async () => {
      const { scene, frame, music, loader } = await run()
      expect([music(), thingsOn(scene()).includes('mood')]).toStrictEqual(['song', true])
      scene().setOutOfSight(true)
      frame(2)
      expect(thingsOn(scene()).includes('mood')).toBe(false)
      ;(loader.sounds.service as { stopMusic(): void }).stopMusic()
      scene().setOutOfSight(false)
      frame(2)
      expect([music(), thingsOn(scene()).includes('mood')]).toStrictEqual(['song', true])
    })

    await it('does not hear the keys meanwhile, and nobody goes on by the last one', async () => {
      const { scene, frame, hold, heroOf: here } = await run()
      hold(ME, [1, 0])
      frame(5)
      scene().setOutOfSight(true)
      frame(20)
      const { x } = here(ME).pos
      frame(20)
      expect(here(ME).pos.x).toBe(x)
      scene().setOutOfSight(false)
      frame(10)
      expect(here(ME).pos.x > x).toBe(true)
    })

    await it('leaves the map of the editor as it always is when the run stops', async () => {
      const { scene, frame, engine } = await run()
      scene().setOutOfSight(true)
      frame()
      scene().setOutOfSight(false)
      frame()
      const after = systemsOn(scene())
      engine.setRuntimeMode(false)
      frame(2)
      expect(systemsOn(scene())).toStrictEqual(after)
      expect(thingsOn(scene()).includes('mood')).toBe(false)
    })
  })
}
