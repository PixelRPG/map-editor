/** How one walks: said until the first steps, for fingers and for keys, and to nobody twice. Really played, so it needs a canvas. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, type Engine as ExcaliburEngine, vec } from 'excalibur'

import { ControlLockComponent, type HudLine, HudStateComponent } from '../components/index.ts'
import { DOM_AVAILABLE, open } from '../engine/played-project.ts'
import { watchGamepads } from '../services/gamepads.ts'
import { noteGamepad, noteKeyboard } from '../services/keyboard-seen.ts'
import { MENU_WORDS } from '../services/menu-words.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { type PlayerOptions, StoragePlayerOptions } from '../services/player-options.ts'
import { noteTouch } from '../services/scene-touch.ts'
import { scenePixelRatio } from '../services/scene-ui.ts'
import { figuresOnScreen } from '../services/talk-place.ts'
import { overlaps } from '../services/ui-anchor.ts'
import { isStickExplained, WALK_HINT_SLOT } from '../services/walk-hint.ts'
import { EngineEvent } from '../types/index.ts'
import { standInPad } from '../utils/gamepad.fixture.ts'
import { SessionState } from '../utils/session-state.ts'

const { walkByFinger, walkByKeys, walkByPad } = MENU_WORDS

async function play(options: PlayerOptions, by: 'finger' | 'keys') {
  const game = await open((maps) => {
    for (const map of Object.values(maps)) map.objectPlacements = []
  })
  const { engine } = game
  engine.setPlayerOptions(options)
  game.data.languages = { default: 'en', others: ['de'] }
  await loadPixelFont()
  await engine.loadMap('room')
  if (by === 'finger') noteTouch(engine.excalibur as unknown as ExcaliburEngine)
  engine.setRuntimeMode(true)
  const line = () => {
    game.frame(2)
    const value = SessionState.get(game.scene(), HudStateComponent)?.values.get(WALK_HINT_SLOT) as HudLine | undefined
    const drawn = game.scene().entities.some(({ name, isActive }) => name === `hud-${WALK_HINT_SLOT}` && isActive)
    // What is said has to be on the screen too.
    expect(drawn).toBe(Boolean(value))
    return value?.text ?? null
  }
  return {
    ...game,
    line,
    step(times = 1) {
      for (let i = 0; i < times; i++)
        engine.mapEvents?.emit(EngineEvent.WALKED_ONTO_TILE, { playerId: 'local', tileX: i, tileY: 0, properties: {} })
      return line()
    },
  }
}

export default async () => {
  await describe('how one walks', async () => {
    if (!DOM_AVAILABLE) return

    await it('is said until the first steps, and never again to the same person', async () => {
      const options = new StoragePlayerOptions()
      const game = await play(options, 'finger')
      expect(game.line()).toBe(walkByFinger.en)
      expect(game.step()).toBe(walkByFinger.en)
      expect(game.step()).toBe(null)
      expect([options.walksByFinger, options.walksByKeys]).toStrictEqual([true, false])
      expect((await play(options, 'finger')).line()).toBe(null)
    })

    await it('names the arrow keys to somebody who has a keyboard, also after a finger', async () => {
      const options = new StoragePlayerOptions()
      const game = await play(options, 'keys')
      expect(game.line()).toBe(walkByKeys.en)
      expect(game.step(2)).toBe(null)
      const other = await play(options, 'finger')
      expect(other.line()).toBe(walkByFinger.en)
      noteKeyboard(other.engine.excalibur as unknown as ExcaliburEngine)
      expect(other.line()).toBe(null)
    })

    await it('tells somebody with a gamepad of its stick and not of the one on the screen', async () => {
      const options = new StoragePlayerOptions()
      const game = await play(options, 'finger')
      expect([game.line(), isStickExplained(game.scene())]).toStrictEqual([walkByFinger.en, true])
      noteGamepad(game.scene().engine)
      expect([game.line(), isStickExplained(game.scene())]).toStrictEqual([walkByPad.en, false])
      expect(game.step(2)).toBe(null)
      expect([options.walksByFinger, options.walksByKeys]).toStrictEqual([false, true])
    })

    await it('names the keys of the half somebody has, and nothing of what another one holds', async () => {
      const game = await play(new StoragePlayerOptions(), 'keys')
      game.engine.setSeats([
        { playerId: 'local', source: { kind: 'keyboard', part: 'left' } },
        { playerId: 'ana', source: { kind: 'keyboard', part: 'right' } },
      ])
      expect(game.line()).toBe(MENU_WORDS.walkByLeftKeys.en)
      game.engine.setSeats([
        { playerId: 'local', source: { kind: 'gamepad', place: 0 } },
        { playerId: 'ana', source: { kind: 'keyboard', part: 'whole' } },
      ])
      watchGamepads(game.scene().engine, () => [standInPad()])
      noteKeyboard(game.scene().engine)
      expect(game.line()).toBe(walkByPad.en)
    })

    await it('waits while a scene has the hero, and counts none of its steps', async () => {
      const options = new StoragePlayerOptions()
      const game = await play(options, 'keys')
      SessionState.set(game.scene(), new ControlLockComponent())
      expect(game.line()).toBe(null)
      game.step(5)
      SessionState.unset(game.scene(), ControlLockComponent)
      expect(game.line()).toBe(walkByKeys.en)
      expect(options.walksByKeys).toBe(false)
    })

    await it('keeps off the hero, who is what one looks for in the first picture', async () => {
      const game = await play(new StoragePlayerOptions(), 'finger')
      Object.assign(game.scene().engine.screen, { resolution: { width: 360, height: 640 } })
      game.line()
      const ratio = scenePixelRatio(game.scene())
      const hero = game.heroes()[0] as Actor
      const place = () => {
        const drawn = game.scene().entities.find(({ name }) => name === `hud-${WALK_HINT_SLOT}`) as Actor
        const { width, height } = drawn.graphics.localBounds
        return { x: drawn.pos.x * ratio, y: drawn.pos.y * ratio, width: width * ratio, height: height * ratio }
      }
      const heroIsUnder = (hint: ReturnType<typeof place>) =>
        figuresOnScreen(game.scene(), [hero], ratio).some((figure) => overlaps(hint, figure))
      const first = place()
      // The screen of this rig shows the world where it is.
      hero.pos = vec((first.x + first.width / 2) / ratio, (first.y + first.height / 2) / ratio)
      expect(heroIsUnder(first)).toBe(true)
      game.line()
      expect(heroIsUnder(place())).toBe(false)
    })

    await it('speaks the language of the run', async () => {
      const game = await play(new StoragePlayerOptions(), 'keys')
      game.engine.setPlayLocale('de')
      expect(game.line()).toBe(walkByKeys.de)
    })
  })
}
