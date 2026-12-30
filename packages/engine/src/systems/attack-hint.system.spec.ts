/** Which key hits: when the line comes, and that one swing is enough. Really played, so it needs a canvas. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Keys, PointerType } from 'excalibur'

import {
  CompanionComponent,
  ControlLockComponent,
  EquippedHandComponent,
  HudStateComponent,
  PlacementIdComponent,
  TouchInputComponent,
} from '../components/index.ts'
import { DOM_AVAILABLE, open } from '../engine/played-project.ts'
import { sceneTouchLayout } from '../services/scene-touch.ts'
import { noteGamepad, noteKeyboard, watchHands } from '../services/keyboard-seen.ts'
import { MENU_WORDS } from '../services/menu-words.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { isAttackPressed } from '../utils/player-input.ts'
import { SessionState } from '../utils/session-state.ts'
import { ATTACK_HINT_SLOT } from './attack-hint.system.ts'

const TILE = 16
const EN = MENU_WORDS.attackKey.en

const enemy = {
  id: 'slime',
  name: 'Slime',
  components: [
    { type: 'visual', spriteSetId: 'none', spriteId: 0 },
    { type: 'stats', maxHp: 50, hp: 50 },
    { type: 'hostile', behaviour: 'stationary', contactDamage: 0 },
    { type: 'hurtbox' },
  ],
} as unknown as EntityDefinition

/** A run in the first room, with an enemy that stands where a case puts it, in both rooms. */
async function play({ armed = true, needsHeldItem = false } = {}) {
  const game = await open((maps) => {
    for (const map of Object.values(maps)) {
      // Room for an enemy nine tiles from the middle.
      map.columns = 30
      map.objectPlacements = [{ id: 'slime', defId: 'slime', layerId: 'ground', tileX: 0, tileY: 0 }]
    }
  })
  const { data, engine } = game
  data.gameSystems = { 'combat-action': { enabled: true } }
  data.entityLibrary?.push(enemy)
  data.languages = { default: 'en', others: ['de'] }
  if (armed) data.entityLibrary?.find((e) => e.id === 'h1')?.components.push({ type: 'weapon', needsHeldItem } as never)
  engine.projectChanged()
  await engine.loadMap('cave')
  await engine.loadMap('room')
  engine.setRuntimeMode(true)
  game.frame(2)
  const line = () => SessionState.get(game.scene(), HudStateComponent)?.values.get(ATTACK_HINT_SLOT) ?? null
  return {
    ...game,
    line,
    /** The line with the enemy this many tiles from the hero. */
    at(tiles: number) {
      const hero = game.heroes()[0] as Actor
      const slime = game.entities().find((e) => e.get(PlacementIdComponent)?.id === 'slime') as Actor
      slime.pos.x = hero.pos.x + tiles * TILE
      slime.pos.y = hero.pos.y
      game.frame(1)
      return line()
    },
    swing() {
      const touch = SessionState.get(game.scene(), TouchInputComponent)!
      touch.attackHeld = true
      game.frame(1)
      touch.attackHeld = false
      game.frame(1)
    },
  }
}

export default async () => {
  await describe('attack hint', async () => {
    await it('names a key that hits', async () => {
      expect(isAttackPressed({ isHeld: (key) => key === Keys.X })).toBe(true)
      for (const words of Object.values(MENU_WORDS.attackKey)) expect(words).toContain('X')
    })
    if (!DOM_AVAILABLE) return

    await it('comes with an enemy and goes with it, without blinking at the edge', async () => {
      const game = await play()
      expect(game.at(9)).toBe(null)
      expect(game.at(5)).toBe(null)
      expect(game.at(3)).toBe(EN)
      expect(game.at(5)).toBe(EN)
      expect(game.at(9)).toBe(null)
      expect(game.at(3)).toBe(EN)
    })

    await it('is not about an enemy who comes along as a friend', async () => {
      const game = await play()
      const slime = game.entities().find((e) => e.get(PlacementIdComponent)?.id === 'slime') as Actor
      const home = { mapId: 'room', placementId: 'slime', entityId: 'slime' }
      slime.addComponent(new CompanionComponent(home, 'Slime', 0, { tileX: 0, tileY: 0 }))
      expect(game.at(3)).toBe(null)
    })

    await it('is over with the first swing, also behind a door, and back in the next run', async () => {
      const game = await play()
      expect(game.at(3)).toBe(EN)
      game.swing()
      expect(game.at(3)).toBe(null)
      await game.engine.loadMap('cave', { keepRuntimeMode: true } as never)
      expect(game.at(3)).toBe(null)
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      game.frame(2)
      expect(game.at(3)).toBe(EN)
    })

    await it('keeps out of a talk', async () => {
      const game = await play()
      expect(game.at(3)).toBe(EN)
      SessionState.set(game.scene(), new ControlLockComponent())
      expect(game.at(3)).toBe(null)
      SessionState.unset(game.scene(), ControlLockComponent)
      expect(game.at(3)).toBe(EN)
    })

    await it('says nothing to a hero without a weapon, or to a finger, which has the button', async () => {
      expect((await play({ armed: false })).at(3)).toBe(null)
      const game = await play()
      expect(game.at(3)).toBe(EN)
      game.engine.noteTouch()
      expect(game.at(3)).toBe(null)
      // A touch screen with a keyboard: the first key brings it back.
      noteKeyboard(game.scene().engine)
      expect(game.at(3)).toBe(EN)
    })

    await it('waits for something in the hand, and so do the button and the blow', async () => {
      const game = await play({ needsHeldItem: true })
      const hero = game.heroes()[0] as Actor
      let swings = 0
      game.engine.events.on(EngineEvent.ATTACK_SWUNG, () => void swings++)
      const buttons = () => sceneTouchLayout(game.scene())?.buttons.map(({ verb }) => verb)
      expect(game.at(3)).toBe(null)
      game.swing()
      expect(swings).toBe(0)
      const hand = new EquippedHandComponent('stick', 1, 250, 0.5)
      hero.addComponent(hand)
      expect(game.at(3)).toBe(EN)
      game.swing()
      expect(swings).toBe(1)

      game.engine.noteTouch()
      game.frame(1)
      expect(buttons()).toStrictEqual(['attack', 'action'])
      hero.removeComponent(hand, true)
      game.frame(1)
      expect(buttons()).toStrictEqual(['action'])
    })

    await it('leaves no button to a hero with no weapon at all', async () => {
      const game = await play({ armed: false })
      game.engine.noteTouch()
      game.frame(1)
      expect(sceneTouchLayout(game.scene())?.buttons.map(({ verb }) => verb)).toStrictEqual(['action'])
    })

    await it('follows the hand from the keys to a gamepad and back', async () => {
      const game = await play()
      game.engine.noteTouch()
      noteGamepad(game.scene().engine)
      expect(game.at(3)).toBe(MENU_WORDS.attackByPad.en)
      noteKeyboard(game.scene().engine)
      expect(game.at(3)).toBe(EN)
    })

    await it('names the key of the half somebody has', async () => {
      const game = await play()
      const halves = ['left', 'right'] as const
      for (const [mine, hers] of [halves, [...halves].reverse()]) {
        game.engine.setSeats([
          { playerId: 'local', source: { kind: 'keyboard', part: mine } },
          { playerId: 'ana', source: { kind: 'keyboard', part: hers } },
        ])
        const text = mine === 'left' ? MENU_WORDS.attackKeyLeft.en : MENU_WORDS.attackKeyRight.en
        expect(game.at(3)).toStrictEqual({ lines: [{ text, players: [1] }] })
      }
    })

    await it('tells somebody who clicks of the click', async () => {
      const game = await play()
      watchHands(game.scene().engine)
      const click = { pointerId: 1, pointerType: PointerType.Mouse, screenPos: { x: 9, y: 9 } }
      game.scene().engine.input.pointers.emit('down', click as never)
      expect(game.at(3)).toBe(MENU_WORDS.attackByMouse.en)
      noteKeyboard(game.scene().engine)
      expect(game.at(3)).toBe(EN)
      // The click on the host's Play button counts as well.
      game.engine.noteClick()
      expect(game.at(3)).toBe(MENU_WORDS.attackByMouse.en)
    })

    await it('speaks the language of the run, also when that changes', async () => {
      const game = await play()
      expect(game.at(3)).toBe(EN)
      game.scene().setLocale('de')
      expect(game.at(3)).toBe(MENU_WORDS.attackKey.de)
    })
  })
}
