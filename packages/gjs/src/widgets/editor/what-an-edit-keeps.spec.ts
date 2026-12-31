/** Whoever edits one field of a record keeps the rest of it, also a field that only a newer app knows. */

import { describe, expect, it } from '@gjsify/unit'
import type { ActionData, Condition, ConditionLeaf } from '@pixelrpg/engine'

import { ActionListSession } from './action-list-path.model.ts'
import { type LookAction, setLookTarget } from './camera-look.model.ts'
import { addLeaf, changeConditionKind, leafForFlag, removeLeaf, replaceLeaf } from './condition-model.ts'
import { overlayEditedField } from './component-inspector.model.ts'
import { withDoorTarget, withDoorTargetComponents, withoutDoorTarget } from './door-target.model.ts'
import { setAnswerActions, setAnswerLabel, setCancelOption } from './event-action-model.ts'
import { setGoodbyeTarget, setHelps } from './friend.model.ts'
import { setSign, setSignPicture, setSignTarget } from './show-sign.model.ts'
import { setAwayTarget } from './go-away.model.ts'
import { setMusicChange } from './music-and-mood.model.ts'
import { type MoveAction, setMoveTarget } from './move-route.model.ts'
import { setStockItem, setStockPrice } from './shop-stock.model.ts'

const newer = { fromNewer: { a: 1 } }
const lit: ConditionLeaf = { type: 'flag-is', flag: 'lit', equals: true, ...newer }
const group = (type: 'all' | 'any') => ({ type, of: [lit, lit], ...newer }) as Condition
const not = { type: 'not', of: lit, ...newer } as Condition
const ask = {
  id: 'ask-1',
  type: 'ask',
  prompt: 'Tea?',
  options: [{ id: 'yes', label: 'Yes', actions: [], ...newer }],
  ...newer,
} as never
const door = { type: 'teleport', targetMapId: 'a', targetTileX: 1, targetTileY: 1, ...newer }

const sign = { id: 's', type: 'show-sign', target: 'this', sign: 'heart', ...newer }

const EDITS: Record<string, () => unknown> = {
  'a field of an ability': () => overlayEditedField('item', { type: 'item', ...newer }, { key: 'qty', value: 2 }),
  'the item of a shop line': () => setStockItem([{ itemId: 'a', ...newer }], 0, 'b')[0],
  'the price of a shop line': () => setStockPrice([{ itemId: 'a', price: 2, ...newer }], 0, 0)[0],
  'where a door leads': () => withDoorTargetComponents([door], withDoorTarget(null, 'b', { x: 0, y: 0 }))[0],
  'a door without a target': () => withDoorTargetComponents([door], withoutDoorTarget(null))[0],
  'a question in a group': () => replaceLeaf(group('all'), 0, lit),
  'the question of a "not"': () => replaceLeaf(not, 0, lit),
  'one more question': () => addLeaf(group('any'), lit),
  'one question less': () => removeLeaf(group('any'), 0),
  'all becomes any': () => changeConditionKind(group('all'), 'any'),
  'any becomes not': () => changeConditionKind(group('any'), 'not'),
  'another flag': () => leafForFlag(lit, 'dusk', 'yes-no'),
  'whom the camera looks at': () =>
    setLookTarget({ id: 'l', type: 'camera-look-at', target: 'tile', ...newer } as unknown as LookAction, 'placement'),
  'who walks': () =>
    setMoveTarget({ id: 'm', type: 'move-route', target: 'player', steps: [], ...newer } as MoveAction, 'placement'),
  'who goes away': () => setAwayTarget({ id: 'a', type: 'go-away', target: 'this', ...newer } as never, 'placement'),
  'over whom a sign is': () => setSignTarget({ ...sign, target: 'player' } as never, 'this'),
  'which sign it is': () => setSign(sign as never, 'note'),
  'the picture of a sign': () => setSignPicture(sign as never, { spriteSetId: 's', spriteId: 1 }),
  'what music plays': () => setMusicChange({ id: 'a', type: 'change-music', to: 'map', ...newer } as never, 'sound'),
  'who says goodbye': () =>
    setGoodbyeTarget({ id: 'g', type: 'friend-leave', target: 'person', entityId: 'x', ...newer } as never, 'all'),
  'whether a friend helps': () => setHelps({ id: 'h', type: 'friend-join', helps: true, ...newer } as never, false),
  'an answer': () => setAnswerLabel(ask, 0, 'No'),
  'what an answer does': () => (setAnswerActions(ask, 0, []) as { options: unknown[] }).options[0],
  'the answer of Cancel': () => setCancelOption(ask, 'yes'),
}

export default async () => {
  await describe('An edit keeps what it does not know', async () => {
    for (const [name, edit] of Object.entries(EDITS)) {
      await it(name, async () => {
        expect((edit() as typeof newer).fromNewer).toStrictEqual(newer.fromNewer)
      })
    }

    await it('the action list hands back its whole component', async () => {
      let stored: unknown
      const session = new ActionListSession(true, (value) => {
        stored = value
      })
      session.others = newer
      session.replace([{ id: 's', type: 'stop' }] as ActionData[])
      session.changed({ refresh: () => undefined }, false)
      expect(stored).toStrictEqual({ ...newer, type: 'actions', actions: [{ id: 's', type: 'stop' }] })
    })
  })
}
