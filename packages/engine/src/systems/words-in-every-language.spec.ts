/**
 * What the game says goes out in every language it is written in, and whoever
 * shows it picks one. So two who play together each read their own, also a text
 * that is only put together while the game runs.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Entity } from 'excalibur'
import { AskStateComponent, DialogueStateComponent, EventActionsComponent } from '../components/index.ts'
import { LINE_IS_FULL } from '../services/friend-line.ts'
import { LOCKED_WORDS } from '../services/lock-words.ts'
import type { ActionData } from '../types/data/index.ts'
import { inEveryLanguage } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open } from '../utils/shipped-game.fixture.ts'
import { AskSystem } from './ask.system.ts'
import { DialogueSystem } from './dialogue.system.ts'

const GAME = 'harvest'
const TOLD = [EngineEvent.SHOW_TEXT_REQUESTED, EngineEvent.ASK_REQUESTED] as const

type Visit = Awaited<ReturnType<typeof open>>

const boxOf = ({ scene }: Visit) => {
  const box = SessionState.get(scene, DialogueStateComponent)
  return box && { speaker: box.speaker, text: box.pages.flat().join(' ') }
}
const answersOf = ({ scene }: Visit) => SessionState.get(scene, AskStateComponent)?.labels

/** Somebody who leads in English and somebody who looks on in German: what one says the other hears as JSON. */
async function two(actions: ActionData[]) {
  const leader = await open(GAME, { mapId: 'inn', locale: 'en' })
  const guest = await open(GAME, { mapId: 'inn', locale: 'de', looksOn: true })
  leader.frame(3)
  guest.frame(3)
  for (const type of TOLD) {
    leader.events.on(type, (event) => {
      // The box of a question is opened by the question, on each side.
      if ('hold' in event && event.hold) return
      guest.events.emit(type, JSON.parse(JSON.stringify(event)) as EngineEventMap[typeof type] as never)
    })
  }
  const holder = new Entity([new EventActionsComponent(actions)])
  leader.scene.world.add(holder)
  leader.events.emit(EngineEvent.TRIGGER_FIRED, { entityId: holder.id, by: 'action-button', playerId: 'me' })
  leader.frame()
  guest.frame()
  return { leader, guest }
}

export default async () => {
  await describe('a text put together while the game runs', async () => {
    await it('is there in every language of the project and of its parts', async () => {
      const make = (locale: string) => `[${locale}]`
      const languages = { default: 'en', others: ['de'] }
      expect(inEveryLanguage(make, languages)).toStrictEqual({ en: '[en]', de: '[de]' })
      expect(inEveryLanguage(make, languages, ['Key', { fr: 'Clé' }])).toStrictEqual({
        en: '[en]',
        de: '[de]',
        fr: '[fr]',
      })
    })

    await it('is one string where all languages say the same', async () => {
      expect(inEveryLanguage(() => 'Mia', { default: 'en', others: ['de'] })).toBe('Mia')
    })
  })

  if (!DOM_AVAILABLE) return

  await describe('two who read different languages', async () => {
    await it('each see a text and who says it in their own', async () => {
      const { leader, guest } = await two([
        {
          id: '1',
          type: 'show-text',
          text: { en: 'Good morning', de: 'Guten Morgen' },
          speaker: { en: 'Guard', de: 'Wächter' },
        },
      ])
      expect(boxOf(leader)).toStrictEqual({ speaker: 'Guard', text: 'Good morning' })
      expect(boxOf(guest)).toStrictEqual({ speaker: 'Wächter', text: 'Guten Morgen' })
    })

    await it('each see a question and its answers in their own', async () => {
      const { leader, guest } = await two([
        {
          id: 'q',
          type: 'ask',
          prompt: { en: 'Sure?', de: 'Sicher?' },
          options: [
            { id: 'yes', label: { en: 'Yes', de: 'Ja' }, actions: [] },
            { id: 'no', label: { en: 'No', de: 'Nein' }, actions: [] },
          ],
        },
      ])
      expect([boxOf(leader)?.text, answersOf(leader)]).toStrictEqual(['Sure?', ['Yes', 'No']])
      expect([boxOf(guest)?.text, answersOf(guest)]).toStrictEqual(['Sicher?', ['Ja', 'Nein']])
    })

    await it('each see what a lock wants, and that nobody else can come along', async () => {
      const lock = await two([
        {
          id: 'lock',
          type: 'if',
          condition: { type: 'has-item', itemId: 'watering-can' },
          // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
          then: [],
          otherwise: [{ id: 'l', type: 'show-text', text: LOCKED_WORDS }],
        },
      ])
      const [english, german] = [boxOf(lock.leader)?.text ?? '', boxOf(lock.guest)?.text ?? '']
      expect(english.startsWith(`${LOCKED_WORDS.en} You need “`)).toBe(true)
      expect(german.startsWith(`${LOCKED_WORDS.de} Du brauchst „`)).toBe(true)
      const full = LINE_IS_FULL as { en: string; de: string }
      const line = await two([{ id: 'f', type: 'show-text', text: LINE_IS_FULL }])
      expect([boxOf(line.leader)?.text, boxOf(line.guest)?.text]).toStrictEqual([full.en, full.de])
    })

    await it('read another language from the next text on', async () => {
      const visit = await open(GAME, { mapId: 'inn', locale: 'en' })
      visit.frame(3)
      const systems = visit.scene.world.systemManager.systems
      for (const system of systems) {
        if (system instanceof DialogueSystem || system instanceof AskSystem) system.setLocale('de')
      }
      visit.events.emit(EngineEvent.ASK_REQUESTED, {
        prompt: { en: 'Sure?', de: 'Sicher?' },
        options: [{ id: 'yes', label: { en: 'Yes', de: 'Ja' } }],
      })
      visit.frame()
      expect([boxOf(visit)?.text, answersOf(visit)]).toStrictEqual(['Sicher?', ['Ja']])
    })
  })
}
