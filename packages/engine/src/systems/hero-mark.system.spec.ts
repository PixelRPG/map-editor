/** Who is who over the heads: when the words come and go, what they say, and that they never flicker. Really played, so it needs a canvas. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Rectangle, type Scene, type ScreenElement, type Vector, vec } from 'excalibur'
import { HeroMarkComponent, WORDS_SHOWN_MS } from '../components/hero-mark.component.ts'
import { SitsOutComponent } from '../components/sits-out.component.ts'
import { DOM_AVAILABLE } from '../engine/played-project.ts'
import { play, SECOND, THIRD } from '../engine/seated-rig.ts'
import { playTwo } from '../engine/two-devices-rig.ts'
import { ME } from '../engine/two-heroes-rig.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { EngineEvent } from '../types/index.ts'
import { until } from '../until.test-data.ts'
import { pauseRun, resumeRun } from '../services/run-pause.ts'
import { seatsOf } from '../services/seats.ts'

const FRAME = 20
const SCREEN = { width: 768, height: 768 }

const seenAs = ({ graphics }: Actor) => graphics.use(new Rectangle({ width: 16, height: 24 }))

/** The whole room fills the picture, at the zoom the camera has then. */
function fillPicture(game: { scene(): Scene }) {
  const { engine } = game.scene()
  Object.assign(engine.screen, { worldToScreenCoordinates: (at: Vector) => at.scale(engine.currentScene.camera.zoom) })
}

/** Everybody at one screen, in figures one can see. */
async function together(others = [SECOND]) {
  await loadPixelFont()
  const game = await play(others, { screen: SCREEN })
  fillPicture(game)
  const dress = () => {
    for (const hero of game.heroes()) seenAs(hero as Actor)
  }
  dress()
  const mark = (playerId: string) => game.heroOf(playerId).get(HeroMarkComponent)
  return {
    ...game,
    dress,
    mark,
    wait: (ms: number) => game.frame(Math.ceil(ms / FRAME), FRAME),
    /** What is read over each now; `null` = only the drop. */
    read: () => [ME, ...others].map((playerId) => mark(playerId)?.text),
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('who is who over the heads', async () => {
    await it('is said by number for a while, and by the drop alone after that', async () => {
      const game = await together()
      game.put(SECOND, [9, 5])
      game.wait(100)
      expect(game.read()).toStrictEqual(['1', '2'])
      game.wait(WORDS_SHOWN_MS + 400)
      expect(game.read()).toStrictEqual([null, null])
      expect([game.mark(ME)?.drop?.isActive, game.mark(ME)?.word]).toStrictEqual([true, null])
    })

    await it('is said to all again when somebody comes in, and when somebody is back who sat out', async () => {
      const game = await together()
      game.put(SECOND, [9, 5])
      game.wait(WORDS_SHOWN_MS + 400)
      game.sit(SECOND, THIRD)
      game.dress()
      game.frame(2, FRAME)
      expect(game.read()).toStrictEqual(['1', '2'])
      game.put(THIRD, [2, 9])
      game.wait(WORDS_SHOWN_MS + 400)
      expect(game.read()).toStrictEqual([null, null])
      const second = game.heroOf(SECOND)
      second.addComponent(new SitsOutComponent(100))
      game.frame(1, FRAME)
      expect([game.mark(SECOND), game.mark(ME)?.text]).toStrictEqual([undefined, null])
      game.wait(1000)
      expect([second.has(SitsOutComponent), game.read()]).toStrictEqual([false, ['1', '2']])
    })

    await it('is said at once on a new map', async () => {
      const game = await together()
      game.put(SECOND, [9, 5])
      game.wait(WORDS_SHOWN_MS + 2000)
      expect(game.read()).toStrictEqual([null, null])
      const before = game.scene()
      const door = { targetMapId: 'cave', targetTileX: 6, targetTileY: 6, playerId: ME }
      game.engine.mapEvents?.emit(EngineEvent.TELEPORT_REQUESTED, door)
      await until(() => game.scene() !== before)
      game.frame()
      game.dress()
      game.wait(100)
      expect(game.read()).toStrictEqual(['1', '2'])
    })

    await it('is said while two stand close, at least for a moment, and not at the edge of it on and off', async () => {
      const game = await together()
      const [me, second] = [game.heroOf(ME), game.heroOf(SECOND)]
      const apart = (tiles: number) => {
        second.pos.x = me.pos.x + tiles * 16
        second.pos.y = me.pos.y
      }
      game.put(SECOND, [9, 5])
      game.wait(WORDS_SHOWN_MS + 400)
      apart(1)
      game.frame(1, FRAME)
      apart(4)
      game.wait(1000)
      expect(game.read()).toStrictEqual(['1', '2'])
      game.wait(1000)
      expect(game.read()).toStrictEqual([null, null])
      apart(1)
      game.wait(600)
      const turns = { now: '', count: 0 }
      for (let i = 0; i < 300; i++) {
        apart(i % 2 ? 1.05 : 1.35)
        game.frame(1, FRAME)
        const now = game.read().join()
        if (now !== turns.now) turns.count++
        turns.now = now
      }
      expect(turns).toStrictEqual({ now: '1,2', count: 1 })
    })

    await it('is said at once in a pause, and fades but with less motion', async () => {
      const game = await together()
      // Beside the menu, which has its place first.
      game.put(ME, [1, 9])
      game.put(SECOND, [10, 9])
      game.wait(WORDS_SHOWN_MS + 400)
      const opacity = () => (game.mark(ME)?.word as ScreenElement | null)?.graphics.opacity ?? 0
      pauseRun(game.scene())
      game.frame(1, FRAME)
      expect([game.read(), opacity()]).toStrictEqual([['1', '2'], 1])
      game.put(SECOND, [5, 6])
      game.frame(1, FRAME)
      expect(game.mark(SECOND)?.drop).toBeNull()
      game.put(SECOND, [10, 9])
      resumeRun(game.scene())
      game.frame(3, FRAME)
      expect([opacity() > 0, opacity() < 1]).toStrictEqual([true, true])
      game.engine.setReducedMotion(true)
      game.sit(SECOND, THIRD)
      game.dress()
      game.frame(1, FRAME)
      expect(opacity()).toBe(1)
    })
  })

  await describe('who is who on a device of their own', async () => {
    await it('is the name over somebody who plays along from elsewhere, in the language of the run', async () => {
      const game = await together()
      game.scene().setLocale('de')
      game.engine.setSeats([
        { playerId: ME, source: { kind: 'keyboard', part: 'whole' } },
        { playerId: SECOND, source: { kind: 'line', name: 'Jonas' } },
      ])
      game.frame(2, FRAME)
      game.dress()
      game.put(SECOND, [9, 5])
      game.wait(200)
      expect(game.read()).toStrictEqual(['Du', 'Jonas'])
    })

    await it('is a name on every device: over whoever leads, and over another guest', async () => {
      await loadPixelFont()
      const rig = await playTwo({ names: ['Mia', 'Ida'] })
      const heroes = (at: 'leader' | 'guest') => rig[at].game.heroes() as Actor[]
      const spread = () => {
        for (const [i, hero] of heroes('leader').entries()) hero.pos = vec(32 + i * 64, 150)
        for (const at of ['leader', 'guest'] as const) {
          fillPicture(rig[at].game)
          heroes(at).forEach(seenAs)
        }
      }
      // They begin side by side, where names that touch are numbers until the words go.
      spread()
      await rig.pass(WORDS_SHOWN_MS + 1000)
      const { game } = rig.leader
      game.engine.setSeats([
        ...seatsOf(game.scene().engine),
        { playerId: THIRD, source: { kind: 'line', name: 'Ben' } },
      ])
      spread()
      await rig.pass(100)
      spread()
      await rig.pass(600)
      const read = (at: 'leader' | 'guest') => heroes(at).map((hero) => hero.get(HeroMarkComponent)?.text)
      expect([read('leader'), read('guest')]).toStrictEqual([
        ['You', 'Ida', 'Ben'],
        ['Mia', 'You', 'Ben'],
      ])
      game.engine.setSeats([...seatsOf(game.scene().engine).slice(0, 2), { playerId: THIRD, source: { kind: 'line' } }])
      await rig.pass(300)
      expect([read('leader')[2], read('guest')[2]]).toStrictEqual(['3', '3'])
    })

    await it('says You over the own hero until they have walked', async () => {
      await loadPixelFont()
      const rig = await playTwo()
      for (const at of ['leader', 'guest'] as const) {
        for (const hero of rig[at].game.heroes()) seenAs(hero as Actor)
      }
      const read = (at: 'leader' | 'guest') =>
        rig[at].game.heroes().map((hero) => hero.get(HeroMarkComponent)?.text ?? null)
      await rig.pass(500)
      expect(read('guest')).toStrictEqual(['1', 'You'])
      rig.leader.wish = { moveX: -1, moveY: 0 }
      await rig.pass(800)
      rig.leader.wish = {}
      await rig.pass(WORDS_SHOWN_MS + 2000)
      expect(read('guest')).toStrictEqual([null, 'You'])
      rig.guest.wish = { moveX: 1, moveY: 0 }
      await rig.pass(1500)
      rig.guest.wish = {}
      await rig.pass(2000)
      expect(read('guest')).toStrictEqual([null, null])
    })
  })
}
