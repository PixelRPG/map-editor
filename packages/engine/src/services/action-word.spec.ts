import { describe, expect, it } from '@gjsify/unit'
import { type Component, Entity } from 'excalibur'

import {
  CarriableComponent,
  DialogueComponent,
  EntityStatesComponent,
  EventActionsComponent,
  InnComponent,
  ItemComponent,
  MovementComponent,
  ShopComponent,
  TeleportComponent,
} from '../components/index.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import type { ComponentData } from '../types/data/EntityDefinition.ts'
import { BUILT_IN_COMPONENT_SPECS } from '../entity/registry.ts'
import { canBeLifted } from '../entity/can-be-lifted.ts'
import { ACTION_WORDS, actionWord, isLiftable, isReadAndLifted } from './action-word.ts'

const wordFor = (...components: Component[]) => actionWord(new Entity(components))
const list = (...actions: Record<string, unknown>[]) =>
  new EventActionsComponent(actions.map((action, i) => ({ id: `a${i}`, ...action })) as ActionData[])
const GIVE = { type: 'give-item', itemId: 'apple' }
const LEAVE = { type: 'teleport', targetMapId: 'm', targetTileX: 0, targetTileY: 0 }
const SAY = { type: 'show-text', text: 'It is empty.' }

export default async () => {
  await describe('actionWord', async () => {
    await it('says every word in every language', async () => {
      const languages = Object.keys(ACTION_WORDS.look)
      for (const word of Object.values(ACTION_WORDS)) {
        expect(Object.keys(word)).toStrictEqual(languages)
        expect(Object.values(word).every((text) => text.trim() !== '')).toBe(true)
      }
    })

    await it('lifts what can be carried, unless the button does something else there', async () => {
      expect(wordFor(new CarriableComponent())).toBe(ACTION_WORDS.lift)
      expect(wordFor(new CarriableComponent(), new DialogueComponent(['Hello']))).toBe(ACTION_WORDS.read)
      expect(wordFor(new CarriableComponent(), list(GIVE))).toBe(ACTION_WORDS.take)
    })

    await it('lifts what the maker says can be lifted, and nothing else', async () => {
      const beside: Record<string, unknown>[] = [
        { type: 'dialogue', lines: ['Hello'] },
        { type: 'dialogue', lines: [' '] },
        { type: 'actions', actions: [{ id: 'a', ...GIVE }] },
        { type: 'actions', actions: [] },
        { type: 'shop', stock: [] },
        { type: 'inn', price: 5 },
        { type: 'item', itemId: 'apple', qty: 1 },
        { type: 'teleport', targetMapId: 'm', targetTileX: 0, targetTileY: 0 },
        { type: 'movement', tilesPerSec: 3 },
        { type: 'collision' },
        { type: 'dialogue', lines: ['Hello'], speaker: 'Mia' },
        { type: 'outfit' },
        { type: 'actions', actions: [{ id: 'a', ...SAY }] },
        { type: 'actions', actions: [{ id: 'a', ...SAY, speaker: 'Mia' }] },
        {
          type: 'actions',
          actions: [
            { id: 'a', ...SAY },
            { id: 'b', ...GIVE },
          ],
        },
      ]
      const answers = beside.map((more) => {
        const components = [{ type: 'carriable' }, { type: 'trigger', on: 'action-button' }, more] as ComponentData[]
        const thing = new Entity()
        for (const { type, ...data } of components) {
          const part = BUILT_IN_COMPONENT_SPECS[type].build({ type, ...data }, {} as never)
          for (const one of [part].flat()) if (one) thing.addComponent(one)
        }
        return [more.type, isLiftable(thing), canBeLifted({ components }), isReadAndLifted(thing)]
      })
      for (const [type, runs, said, isRead] of answers) expect([type, said]).toStrictEqual([type, runs || isRead])
      expect(answers.flatMap(([, , , isRead], i) => (isRead ? [i] : []))).toStrictEqual([0, 12])
      expect(answers.map(([, runs]) => runs)).toStrictEqual([
        false,
        true,
        false,
        true,
        false,
        false,
        false,
        false,
        true,
        true,
        false,
        true,
        false,
        false,
        false,
      ])
    })

    await it('leaves whatever is more than its words where it is', async () => {
      const words = { type: 'dialogue', lines: ['Hello'] }
      const beside = [
        { type: 'shop', stock: [] },
        { type: 'inn', price: 5 },
        { type: 'item', itemId: 'apple', qty: 1 },
        { type: 'teleport', targetMapId: 'm', targetTileX: 0, targetTileY: 0 },
        { type: 'movement', tilesPerSec: 3 },
        { type: 'npc-route', behavior: 'wander', radius: 1 },
        { type: 'outfit', body: 'apron' },
        { type: 'hostile' },
        { type: 'actions', actions: [{ id: 'a', ...GIVE }] },
      ]
      for (const more of beside) {
        const components = [{ type: 'carriable' }, { type: 'trigger', on: 'action-button' }, words, more]
        const thing = new Entity()
        for (const { type, ...data } of components) {
          const part = BUILT_IN_COMPONENT_SPECS[type].build({ type, ...data }, {} as never)
          for (const one of [part].flat()) if (one) thing.addComponent(one)
        }
        const said = canBeLifted({ components: components as ComponentData[] })
        expect([more.type, isReadAndLifted(thing), said]).toStrictEqual([more.type, false, false])
      }
    })

    await it('reads a sign and talks to somebody', async () => {
      expect(wordFor(new DialogueComponent(['Hello']))).toBe(ACTION_WORDS.read)
      expect(wordFor(new DialogueComponent(['Hello'], 'Mia'))).toBe(ACTION_WORDS.talk)
      expect(wordFor(new DialogueComponent(['Hello']), new MovementComponent(3))).toBe(ACTION_WORDS.talk)
      expect(wordFor(list({ type: 'call-routine', routineId: 'r' }), new MovementComponent(3))).toBe(ACTION_WORDS.talk)
    })

    await it('reads a sign that says something else by and by', async () => {
      const when = (otherwise: object) =>
        // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
        list({ type: 'if', condition: { flag: 'a' }, then: [SAY], otherwise: [otherwise] })
      expect(wordFor(when(SAY))).toBe(ACTION_WORDS.read)
      expect(wordFor(when({ type: 'wait', ms: 5 }))).toBe(ACTION_WORDS.look)
    })

    await it('talks to somebody whose words are in a list', async () => {
      const line = { ...SAY, id: 's', speaker: 'Mia' }
      const twice = { type: 'repeat', times: 2, actions: [line] }
      expect(wordFor(list(line, GIVE))).toBe(ACTION_WORDS.talk)
      expect(wordFor(list(twice))).toBe(ACTION_WORDS.talk)
      expect(wordFor(list(SAY))).toBe(ACTION_WORDS.look)
    })

    await it('names what a thing is for before what it says', async () => {
      const hello = () => new DialogueComponent(['Hello'], 'Mia')
      expect(wordFor(hello(), new ShopComponent([]))).toBe(ACTION_WORDS.shop)
      expect(wordFor(hello(), new InnComponent(5))).toBe(ACTION_WORDS.rest)
      expect(wordFor(new ItemComponent('apple'))).toBe(ACTION_WORDS.take)
      expect(wordFor(new TeleportComponent('m', 0, 0))).toBe(ACTION_WORDS.enter)
    })

    await it('opens a chest or a door until it is open', async () => {
      const states = (active: string | null) =>
        Object.assign(new EntityStatesComponent([], []), { activeStateId: active })
      expect(wordFor(list(GIVE), states(null))).toBe(ACTION_WORDS.open)
      expect(wordFor(list(SAY), states('open'))).toBe(ACTION_WORDS.look)
      expect(wordFor(list(LEAVE), states(null))).toBe(ACTION_WORDS.open)
      expect(wordFor(list(LEAVE), states('open'))).toBe(ACTION_WORDS.enter)
      expect(wordFor(list(GIVE))).toBe(ACTION_WORDS.take)
      const door = () => new TeleportComponent('m', 0, 0)
      expect(wordFor(door(), states(null))).toBe(ACTION_WORDS.open)
      expect(wordFor(door(), states('open'))).toBe(ACTION_WORDS.enter)
    })

    await it('opens a gate, whose list only says that it is locked', async () => {
      const way = { id: 'open', when: { flag: 'f' }, components: [{ type: 'collision', blocking: false }] }
      const states = Object.assign(new EntityStatesComponent([way], []), { activeStateId: null })
      expect(wordFor(list(SAY), states)).toBe(ACTION_WORDS.open)
    })

    await it('presses a switch, also one that goes off again', async () => {
      expect(wordFor(list({ type: 'set-flag', flag: 'f', value: true }))).toBe(ACTION_WORDS.press)
      const on = Object.assign(new EntityStatesComponent([], []), { activeStateId: 'on' })
      expect(wordFor(list({ type: 'set-flag', flag: 'f', value: false }), on)).toBe(ACTION_WORDS.press)
      expect(wordFor(list({ type: 'set-flag', flag: 'f', value: true }, SAY))).toBe(ACTION_WORDS.look)
    })

    await it('has no word where a press does nothing', async () => {
      expect(wordFor()).toBe(null)
      expect(wordFor(list())).toBe(null)
      expect(wordFor(new DialogueComponent([]), new MovementComponent(3))).toBe(null)
      // A line that is still blank in the language being played.
      const blank = new Entity([new DialogueComponent([{ en: 'Hello', de: ' ' }])])
      expect(actionWord(blank, { default: 'en', others: ['de'] }, 'de')).toBe(null)
      expect(actionWord(blank, { default: 'en', others: ['de'] }, 'en')).toBe(ACTION_WORDS.read)
    })
  })
}
