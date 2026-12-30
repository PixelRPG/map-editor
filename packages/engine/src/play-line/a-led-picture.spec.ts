import { type Actor, Keys, Logger, type Scene } from 'excalibur'
import { describe, expect, it, on } from '@gjsify/unit'
import { LooksOnComponent, PlacementIdComponent, PlayerComponent } from '../components/index.ts'
import { heroOf } from '../services/heroes.ts'
import { seatPlayers } from '../services/seats.ts'
import { turnNumber } from '../services/whose-turn.ts'
import { whoPlaysHere, whoseEyes } from '../services/whose-eyes.ts'
import { GAME } from '../utils/harvest-game.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from '../utils/shipped-game.fixture.ts'
import { dice } from './made-up-line.fixture.ts'
import { differences, type Rig, twoDevices } from './two-devices.fixture.ts'

type At = { readonly x: number; readonly y: number }

/** Where everybody is, by who they are. */
function placesIn(scene: Scene): Map<string, At> {
  const places = new Map<string, At>()
  for (const entity of scene.world.entities) {
    const id = entity.get(PlayerComponent)?.playerId ?? entity.get(PlacementIdComponent)?.id
    const { pos, isActive } = entity as Actor
    if (id !== undefined && isActive && pos) places.set(id, { x: pos.x, y: pos.y })
  }
  return places
}

const far = (a: At, b: At) => Math.hypot(a.x - b.x, a.y - b.y)
/** From `at` to the nearest point between two others. */
function besides(at: At, from: At, to: At): number {
  const long = far(from, to) ** 2
  const share =
    long && Math.max(0, Math.min(1, ((at.x - from.x) * (to.x - from.x) + (at.y - from.y) * (to.y - from.y)) / long))
  return far(at, { x: from.x + share * (to.x - from.x), y: from.y + share * (to.y - from.y) })
}

/** These play at the leader's device beside its first player, one after the other. */
function seat({ played: { here } }: Rig, ...others: string[]): void {
  const pads = others.map((playerId, place) => ({ playerId, source: { kind: 'gamepad' as const, place } }))
  const seats = [{ playerId: 'me', source: { kind: 'keyboard' as const, part: 'whole' as const } }, ...pads]
  seatPlayers(here.scene.engine, seats, 'me')
  here.frame(2)
}

export default async () => {
  await on('Gjs', async () => {
    Logger.getInstance().clearAppenders()
    if (!DOM_AVAILABLE) return
    await describe('the picture somebody looks on at', async () => {
      await it('glides: everybody is on the way they went a moment ago, and nobody jumps', async () => {
        const rig = await twoDevices(GAME)
        const { here } = rig.played
        rig.played.talk('granny', 'yes')
        const device = rig.device({ delayMs: 50, jitterMs: 40, loss: 0.05 })
        device.join()
        rig.rest()
        const roll = dice(3)
        const past: Map<string, At>[] = []
        const walked = new Set<string>()
        let shown = new Map<string, At>()
        const [strays, leaps, moved] = [[] as string[], [] as string[], { led: 0, shown: 0 }]
        for (let frame = 0; frame < 1800; frame++) {
          if (frame % 40 === 0) {
            here.held.clear()
            // A corner now and then, a stop, or a scene that wants to be read on.
            here.held.add([Keys.Up, Keys.Down, Keys.Left, Keys.Right, Keys.Enter][Math.floor(roll() * 5)])
          }
          here.frame()
          past.push(placesIn(here.scene))
          // Where two states in a row were lost a corner is cut by that much.
          const CUT = 3
          // The picture is 100 ms late, the way there takes up to 90 more, and a lost state is made good in 50.
          if (past.length > 20) past.shift()
          const now = placesIn(device.stage?.scene ?? here.scene)
          for (const [id, at] of now) {
            const way = past.flatMap((places) => places.get(id) ?? [])
            const off = Math.min(...way.slice(1).map((to, i) => besides(at, way[i], to)))
            if (way.length === 20 && off > CUT) strays.push(`${id} in frame ${frame}: ${off.toFixed(1)} px`)
            const before = shown.get(id)
            const step = before ? far(before, at) : 0
            moved.shown = Math.max(moved.shown, step)
            if (step > 0) walked.add(id)
            if (step > 6) leaps.push(`${id} in frame ${frame}: ${step.toFixed(1)} px`)
          }
          for (const [id, at] of past.at(-1) ?? []) {
            const before = past.at(-2)?.get(id)
            if (before) moved.led = Math.max(moved.led, far(before, at))
          }
          shown = now
        }
        expect(strays.slice(0, 5)).toStrictEqual([])
        expect(leaps.slice(0, 5)).toStrictEqual([])
        expect(walked.size).toBeGreaterThan(2)
        // A little faster than it was, to catch up; never a hop.
        expect(moved.shown).toBeLessThan(moved.led * 2)
      })

      await it('has every hero of the run in it and watches the first, then whoever is still there', async () => {
        const rig = await twoDevices(GAME)
        const { here } = rig.played
        seat(rig, 'player-2')
        const device = rig.device()
        device.join()
        rig.rest()
        const scene = () => device.stage?.scene as Scene
        const eyes = () => whoseEyes(scene(), 'me')
        expect(differences(rig, device)).toStrictEqual([])
        expect(eyes()).toBe('me')
        // Nobody sits here who plays, though the leader's hero has the name every first one has.
        expect(whoPlaysHere(scene(), 'me')).toBe(null)
        expect(SessionState.get(scene(), LooksOnComponent)?.plays).toBe(null)

        seat(rig, 'player-2', 'player-3')
        rig.rest()
        expect(differences(rig, device)).toStrictEqual([])
        expect(heroOf(scene(), 'player-3')).toBeDefined()

        heroOf(here.scene, 'me')?.kill()
        here.scene.world.entityManager.processEntityRemovals()
        rig.rest()
        expect(eyes()).toBe('player-2')
        seat(rig, 'player-3')
        rig.rest()
        expect(eyes()).toBe('player-3')
        expect(differences(rig, device)).toStrictEqual([])
      })

      await it('has the number of whoever is spoken to on the box, and none once nobody is', async () => {
        const rig = await twoDevices(GAME)
        const { here } = rig.played
        here.goTo('granny')
        const half = (playerId: string, part: 'left' | 'right') => ({
          playerId,
          source: { kind: 'keyboard' as const, part },
        })
        seatPlayers(here.scene.engine, [half('me', 'left'), half('player-2', 'right')], 'me')
        here.frame(2)
        const device = rig.device()
        device.join()
        rig.rest()
        const scene = () => device.stage?.scene as Scene
        const plates = () => scene().world.entities.filter(({ name, isActive }) => isActive && name === 'player-plate')
        expect([turnNumber(scene()), plates().length]).toStrictEqual([undefined, 0])
        here.use('granny', 'player-2')
        rig.rest()
        expect([rig.isTextOpen, turnNumber(here.scene), turnNumber(scene())]).toStrictEqual([true, 2, 2])
        expect(plates().length).toBe(1)
        // Whoever comes in now sees the same.
        const late = rig.device()
        late.join()
        rig.rest()
        const lateScene = late.stage?.scene as Scene
        expect(turnNumber(lateScene)).toBe(2)
        // Two who sit there have the ids of the run, and nothing to do with it.
        const gone = { kind: 'gamepad' as const, place: 0, isMissing: true }
        seatPlayers(lateScene.engine, [half('me', 'left'), { playerId: 'player-2', source: gone }], 'me')
        expect(turnNumber(lateScene)).toBe(2)
      })
    })
  })
}
