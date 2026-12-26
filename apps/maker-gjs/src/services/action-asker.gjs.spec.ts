/** A teleport step that asks where it goes: where the answer is written, how the step is shown again, what Undo restores. */

import { describe, expect, it } from '@gjsify/unit'
import type { ActionData, EntityDefinition, RoutineDefinition } from '@pixelrpg/engine'
import type { MapAnswer } from '@pixelrpg/gjs'

import { type ActionAskerContext, type ActionHome, actionAsker, withEntityMapAnswer } from './action-asker.ts'
import type { ItemDraft } from './items-edit.ts'
import type { UndoOffer } from './undo-toasts.ts'

const teleport = (targetMapId = '', x = 0, y = 0) =>
  ({ id: 't', type: 'teleport', targetMapId, targetTileX: x, targetTileY: y }) as ActionData
/** The step is second in a block, so a wrong place shows. */
const steps = (step: ActionData) =>
  [
    { id: 's', type: 'stop' },
    { id: 'r', type: 'repeat', times: 2, actions: [{ id: 'q', type: 'stop' }, step] },
  ] as ActionData[]
const ANSWER: MapAnswer = { kind: 'arrival', mapId: 'cave', tile: { x: 4, y: 7 } }
const PLACE = { path: [{ action: 'r', body: 'actions' }], action: 't' }

function rig(home: ActionHome) {
  const lever = { id: 'lever', name: 'Lever', components: [{ type: 'actions', actions: steps(teleport()) }] }
  let entity = lever as unknown as EntityDefinition
  let routine = { id: 'home', name: 'Go home', actions: steps(teleport()) } as RoutineDefinition
  let form: readonly ActionData[] | null = null
  let offer: UndoOffer | null = null
  const log: string[] = []
  const ctx: ActionAskerContext = {
    entity: (id) => (id === 'lever' ? entity : null),
    storeEntity: (next) => {
      entity = next
    },
    routine: (id) => (id === 'home' ? routine : null),
    storeRoutine: (next) => {
      routine = next
    },
    answerPlacement: (id, _place, answer) => {
      log.push(`answer ${id}: ${JSON.stringify(answer)}`)
      return true
    },
    itemActions: () => form,
    setItemActions: (actions) => {
      form = actions
    },
    show: (where, _place, then) => {
      if (where.kind === 'item') form = where.draft.useActions
      log.push(`show ${where.kind}`)
      then()
    },
    keepItemForm: (where) => void log.push(`keep ${where.draft.name}`),
    reportCancelled: () => void log.push('cancelled'),
    reportSet: (_answer, made) => {
      offer = made
    },
    reportFailed: () => void log.push('failed'),
  }
  const asker = actionAsker(
    home,
    { place: PLACE, question: { kind: 'arrival', targetMapId: null }, leave: () => void log.push('leave') },
    ctx,
  )
  const answer = () => {
    const isSet = asker.answer(ANSWER)
    asker.comeBack(() => (isSet ? asker.reportSet(ANSWER, false, null) : asker.reportFailed()))
  }
  return {
    log,
    asker,
    answer,
    entity: () => entity.components[0].actions,
    routine: () => routine.actions,
    form: () => form,
    undo: () => offer?.undo(),
    offer: () => offer,
  }
}

const SET = steps(teleport('cave', 4, 7))
const UNSET = steps(teleport())

export default async () => {
  await describe('a teleport step that asks where it goes', async () => {
    await it('is written into the thing of the Library, and one Undo takes it back', async () => {
      const { entity, answer, undo } = rig({ kind: 'entity', id: 'lever' })
      answer()
      expect(entity()).toStrictEqual(SET)
      undo()
      expect(entity()).toStrictEqual(UNSET)
    })

    await it('is written into the routine, and one Undo takes it back', async () => {
      const { routine, answer, undo } = rig({ kind: 'routine', id: 'home' })
      answer()
      expect(routine()).toStrictEqual(SET)
      undo()
      expect(routine()).toStrictEqual(UNSET)
    })

    await it('comes back in the form of the item, with all that was typed', async () => {
      const draft = { name: 'Feather', useActions: UNSET } as unknown as ItemDraft
      const { form, log, answer, undo } = rig({ kind: 'item', id: null, draft, opened: draft })
      answer()
      expect(log).toStrictEqual(['show item'])
      expect(form()).toStrictEqual(SET)
      undo()
      expect(form()).toStrictEqual(UNSET)
    })

    await it('keeps the form of the item when the person goes elsewhere', async () => {
      const draft = { name: 'Feather', useActions: UNSET } as unknown as ItemDraft
      const { asker, log } = rig({ kind: 'item', id: null, draft, opened: draft })
      asker.abandoned?.()
      expect(log).toStrictEqual(['keep Feather'])
    })

    await it('leaves Undo to the map for a thing on it', async () => {
      const { asker, answer, offer, log } = rig({ kind: 'placement', mapId: 'village', placementId: 'p1' })
      expect(asker.mapId).toBe('village')
      answer()
      expect(log).toStrictEqual([`answer p1: ${JSON.stringify(ANSWER)}`, 'show placement'])
      expect(offer()).toBeNull()
    })

    await it('says so when the thing is gone meanwhile', async () => {
      const { answer, log } = rig({ kind: 'entity', id: 'gone' })
      answer()
      expect(log.at(-1)).toBe('failed')
    })

    await it('writes where a thing itself leads, and keeps what nobody asked for again', async () => {
      const way = { type: 'teleport', targetMapId: '', targetTileX: 0, targetTileY: 0, facing: 'up' }
      const trigger = { type: 'trigger', on: 'walk-onto' }
      const door = { id: 'way', name: 'Way', components: [trigger, way] } as unknown as EntityDefinition
      // As the file has it, where a label nobody wrote is no key at all.
      expect(JSON.parse(JSON.stringify(withEntityMapAnswer(door, null, ANSWER)?.components))).toStrictEqual([
        trigger,
        { type: 'teleport', targetMapId: 'cave', targetTileX: 4, targetTileY: 7, facing: 'up' },
      ])
      expect(withEntityMapAnswer(door, null, { kind: 'look', tile: { x: 1, y: 1 } })).toBe(null)
      expect(withEntityMapAnswer({ ...door, components: [] }, null, ANSWER)).toBe(null)
    })
  })
}
