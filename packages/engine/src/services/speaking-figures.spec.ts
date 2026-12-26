/** Who a text box speaks for, and that the box leaves them in sight in a scene that runs on somebody else. */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, Color, type Engine, Entity, EventEmitter, Scene, type Vector, vec } from 'excalibur'

import {
  ActionRunComponent,
  DialogueComponent,
  EventActionsComponent,
  MovementComponent,
  PlacementIdComponent,
  PlayerComponent,
  TalkPlaceComponent,
} from '../components/index.ts'
import { DialogueSystem } from '../systems/dialogue.system.ts'
import type { ActionData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { loadPixelFont } from './pixel-font.ts'
import { figuresCalled } from './speaking-figures.ts'

const LIBRARY = [
  { id: 'holm', name: 'Mr Holm' },
  { id: 'pell', name: 'Mrs Pell', names: { de: 'Frau Pell' } },
]

const person = (kind: string) => new Entity([new PlacementIdComponent(`at-${kind}`, kind)])

export default async () => {
  await describe('figuresCalled', async () => {
    await it('finds them by their name, or by the name they speak under in any language', async () => {
      const [holm, pell, renamed, sign] = [person('holm'), person('pell'), person('milly'), person('sign')]
      const line = { id: 'a', type: 'show-text', text: 'Hi', speaker: { en: 'Tilly', de: 'Tilli' } } as ActionData
      const lines = [{ id: 'r', type: 'repeat', times: 2, actions: [line] } as unknown as ActionData]
      renamed.addComponent(new MovementComponent(3))
      renamed.addComponent(new EventActionsComponent([line]))
      sign.addComponent(new EventActionsComponent(lines))
      const all = [holm, pell, renamed, sign]
      expect(figuresCalled('Mr Holm', all, LIBRARY).map(({ id }) => id)).toStrictEqual([holm.id])
      expect(figuresCalled('Frau Pell', all, LIBRARY).map(({ id }) => id)).toStrictEqual([pell.id])
      // A sign that quotes Tilly is not Tilly.
      expect(figuresCalled('Tilli', all, LIBRARY).map(({ id }) => id)).toStrictEqual([renamed.id])
      pell.addComponent(new DialogueComponent(['Hello'], 'Grandma'))
      expect(figuresCalled('Grandma', all, LIBRARY).map(({ id }) => id)).toStrictEqual([pell.id])
      expect(figuresCalled(null, all, LIBRARY)).toStrictEqual([])
      expect(figuresCalled('Nobody', all, LIBRARY)).toStrictEqual([])
    })
  })

  // Node has no canvas to draw the box on.
  if (typeof document === 'undefined') return

  await describe('the text box in a scene', async () => {
    await it('goes to the other edge where it would cover the one who speaks', async () => {
      await loadPixelFont()
      const place = (y: number, speaker?: string) => {
        const scene = new Scene()
        const screen = {
          resolution: { width: 1280, height: 720 },
          pixelRatio: 1,
          contentAreaOffset: { x: 0, y: 0 },
          worldToScreenCoordinates: (at: Vector) => at,
        }
        scene.engine = { screen } as unknown as Engine
        const events = new EventEmitter<EngineEventMap>()
        const system = new DialogueSystem(events, undefined, LIBRARY as never)
        system.onInitialize(scene.world, scene)
        const run = new Entity([new ActionRunComponent([], true, 'auto', 'p1')])
        const holm = new Actor({ pos: vec(640, y), width: 32, height: 48, color: Color.Red })
        holm.addComponent(new PlacementIdComponent('at-holm', 'holm'))
        for (const entity of [run, holm]) scene.world.add(entity)
        events.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'The teapot is gone!', speaker })
        const edge = SessionState.get(scene, TalkPlaceComponent)?.place.edge
        system.dispose()
        return edge
      }
      expect(place(640, 'Mr Holm')).toBe('top')
      expect(place(300, 'Mr Holm')).toBe('bottom')
      expect(place(640)).toBe('bottom')
    })

    await it('brings a person who is hidden to the front, and no chest', async () => {
      const isLifted = (kind: string) => {
        const scene = new Scene()
        const events = new EventEmitter<EngineEventMap>()
        const screen = {
          resolution: { width: 1280, height: 720 },
          pixelRatio: 1,
          contentAreaOffset: { x: 0, y: 0 },
          worldToScreenCoordinates: (at: Vector) => at,
        }
        scene.engine = { screen } as unknown as Engine
        const library = ['npc', 'chest'].map((template) => ({ id: template, name: template, editorData: { template } }))
        const system = new DialogueSystem(events, undefined, library as never)
        system.onInitialize(scene.world, scene)
        const drawn = (y: number, height: number, z: number) =>
          new Actor({ pos: vec(640, y), width: 32, height, color: Color.Red, z })
        const [one, hero] = [drawn(300, 32, 4), drawn(300, 64, 5)]
        one.addComponent(new PlacementIdComponent('one', kind))
        one.addComponent(new ActionRunComponent([], true, 'action-button', 'one'))
        hero.addComponent(new PlayerComponent())
        for (const actor of [one, hero]) scene.world.add(actor)
        events.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'It is empty.' })
        const lifted = one.z > hero.z
        system.dispose()
        return lifted
      }
      await loadPixelFont()
      expect(['npc', 'chest'].map(isLifted)).toStrictEqual([true, false])
    })
  })
}
