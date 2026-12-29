/** Under which name the box shows the words of an action: the author's, else the person's own, in the language played. */

import { describe, expect, it } from '@gjsify/unit'
import { Entity, EventEmitter, Scene } from 'excalibur'

import { DialogueComponent, EventActionsComponent, PlacementIdComponent } from '../components/index.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import type { MapData } from '../types/data/MapData.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { EventActionSystem } from './event-action.system.ts'
import { heard } from '../utils/heard.fixture.ts'

const NPC = { template: 'npc' } as EntityDefinition['editorData']
const LIBRARY: EntityDefinition[] = [
  { id: 'pell', name: 'Mrs Pell', names: { de: 'Frau Pell' }, components: [], editorData: NPC },
  { id: 'sign', name: 'Sign', components: [], editorData: { ...NPC, template: 'sign' } as typeof NPC },
]
const say = (speaker?: unknown): ActionData => ({ id: 's', type: 'show-text', text: 'Hi', speaker }) as ActionData
const ask: ActionData = {
  id: 'q',
  type: 'ask',
  prompt: 'Well?',
  options: [{ id: 'y', label: 'Yes', actions: [] }],
}

/** The names over the texts and the questions of `kind`, `null` where there is none. */
function names(
  kind: string,
  actions: ActionData[],
  { locale = 'en', dialogue, map }: { locale?: string; dialogue?: string; map?: object } = {},
) {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  const entity = new Entity([new PlacementIdComponent('at', kind), new EventActionsComponent(actions)])
  if (dialogue !== undefined) entity.addComponent(new DialogueComponent(['Hello'], dialogue))
  scene.world.add(entity)
  const system = new EventActionSystem(
    events,
    { default: 'en', others: ['de'] },
    locale,
    undefined,
    undefined,
    undefined,
    () => map as MapData | undefined,
    { entityLibrary: LIBRARY },
  )
  system.onInitialize(scene.world, scene)
  const seen: (string | null)[] = []
  events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ speaker }) => {
    seen.push(heard(speaker, locale) || null)
    events.emit(EngineEvent.DIALOGUE_CLOSED, {})
  })
  events.on(EngineEvent.ASK_REQUESTED, ({ speaker }) => void seen.push(heard(speaker, locale) || null))
  events.emit(EngineEvent.TRIGGER_FIRED, { entityId: entity.id, by: 'action-button' })
  return seen
}

export default async () => {
  await describe('the name over the words of an action', async () => {
    await it('is the one of the person whose action it is, in the language of the game', async () => {
      expect(names('pell', [say(), ask])).toStrictEqual(['Mrs Pell', 'Mrs Pell'])
      expect(names('pell', [say(), ask], { locale: 'de' })).toStrictEqual(['Frau Pell', 'Frau Pell'])
    })

    await it('is the one the author wrote, and that one asks the question after it', async () => {
      expect(names('pell', [say({ en: 'The King', de: 'Der König' }), ask], { locale: 'de' })).toStrictEqual([
        'Der König',
        'Der König',
      ])
      expect(names('pell', [say()], { dialogue: 'Grandma' })).toStrictEqual(['Grandma', 'Grandma'])
    })

    await it('stays out where the author left it out', async () => {
      expect(names('pell', [say(''), ask])).toStrictEqual([null, null])
      expect(names('pell', [say()], { dialogue: '' })).toStrictEqual([null, null])
    })

    await it('is the one a person has on this map', async () => {
      const at = { id: 'at', layerId: 'l', tileX: 0, tileY: 0 }
      const renamed = { objectPlacements: [{ ...at, defId: 'pell', overrides: { name: 'Grandma' } }] }
      expect(names('pell', [say()], { map: renamed })).toStrictEqual(['Grandma'])
      const inline = { id: 'x', name: 'Holm', components: [], editorData: NPC }
      expect(names('', [say()], { map: { objectPlacements: [{ ...at, inline }] } })).toStrictEqual(['Holm'])
    })

    await it('is none for a sign and a thing', async () => {
      expect(names('sign', [say(), ask])).toStrictEqual([null, null])
      expect(names('nobody-knows', [say()])).toStrictEqual([null])
    })
  })
}
