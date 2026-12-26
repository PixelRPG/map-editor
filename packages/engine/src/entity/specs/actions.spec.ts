import { describe, expect, it } from '@gjsify/unit'

import { EventActionsComponent } from '../../components/index.ts'
import type { ComponentData } from '../../types/data/index.ts'
import { BLOCK_MAX_DEPTH, isActionData, REPEAT_MAX_TIMES } from '../../types/data/ActionData.ts'
import { unknownActionTypes } from '../../types/data/action-list.ts'
import { actionsSpec } from './actions.ts'

export default async () => {
  await describe('isActionData', async () => {
    await it('accepts each well-formed action type', async () => {
      expect(isActionData({ id: '1', type: 'show-text', text: 'hi' })).toBe(true)
      expect(isActionData({ id: '2', type: 'teleport', targetMapId: 'm', targetTileX: 1, targetTileY: 2 })).toBe(true)
      expect(isActionData({ id: '3', type: 'give-item', itemId: 'potion' })).toBe(true)
      expect(isActionData({ id: '3', type: 'take-item', itemId: 'potion' })).toBe(true)
      expect(isActionData({ id: '3', type: 'change-gold', amount: -2 })).toBe(true)
      expect(isActionData({ id: '3', type: 'change-gold', amount: 'x' })).toBe(false)
      expect(isActionData({ id: '4', type: 'set-flag', flag: 'f', value: true })).toBe(true)
      expect(isActionData({ id: '7', type: 'change-counter', flag: 'coins', amount: 1 })).toBe(true)
      expect(isActionData({ id: '8', type: 'change-counter', flag: 'coins', amount: -2 })).toBe(true)
      expect(isActionData({ id: '5', type: 'play-sfx', sound: 's' })).toBe(true)
      expect(isActionData({ id: '5', type: 'change-music', to: 'sound', soundId: '' })).toBe(true)
      expect(isActionData({ id: '5', type: 'change-music', to: 'louder' })).toBe(false)
      expect(isActionData({ id: '5', type: 'change-mood', mood: 'a mood of a newer app' })).toBe(true)
      expect(isActionData({ id: '5', type: 'change-mood' })).toBe(false)
      expect(isActionData({ id: '6', type: 'wait', ms: 100 })).toBe(true)
    })

    await it('rejects malformed entries', async () => {
      expect(isActionData({ id: '1', type: 'show-text' })).toBe(false) // missing text
      expect(isActionData({ id: '2', type: 'teleport', targetMapId: 'm' })).toBe(false) // missing coords
      expect(isActionData({ type: 'show-text', text: 'x' })).toBe(false) // missing id
      expect(isActionData({ id: '3', type: '' })).toBe(false) // no type
      expect(isActionData({ type: 'fly' })).toBe(false) // of a newer version, but without an id
      expect(isActionData({ id: '9', type: 'change-counter', flag: 'coins' })).toBe(false) // missing amount
      expect(isActionData({ id: '9', type: 'change-counter', flag: 'coins', amount: Number.NaN })).toBe(false)
      expect(isActionData(null)).toBe(false)
    })

    await it('takes an action of a newer version, in a nested list too', async () => {
      const fly = { id: 'f', type: 'fly', height: 3 }
      const nested = { id: 'r', type: 'repeat', times: 2, actions: [fly, { id: 'g', type: 'sing' }] }
      expect(isActionData(fly)).toBe(true)
      expect(isActionData(nested)).toBe(true)
      expect(unknownActionTypes([fly, nested, { id: 'w', type: 'wait', ms: 1 }, null])).toStrictEqual(['fly', 'sing'])
      expect(unknownActionTypes('nope')).toStrictEqual([])
    })
  })

  await describe('actionsSpec.validate', async () => {
    const run = (actions: unknown): string[] =>
      actionsSpec.validate?.({ type: 'actions', actions } as ComponentData) ?? []

    await it('passes an empty or valid list', async () => {
      expect(run([]).length).toBe(0)
      expect(run([{ id: 'a', type: 'show-text', text: 'hi' }]).length).toBe(0)
      expect(run(undefined).length).toBe(0)
    })

    await it('flags a non-array, an invalid entry, and duplicate ids', async () => {
      expect(run('nope').length).toBeGreaterThan(0)
      expect(run([{ id: 'a', type: 'wait' }]).length).toBeGreaterThan(0)
      const dup = run([
        { id: 'x', type: 'play-sfx', sound: 's' },
        { id: 'x', type: 'play-sfx', sound: 't' },
      ])
      expect(dup.some((e) => e.includes('duplicate'))).toBe(true)
    })
  })

  await describe('ask validation', async () => {
    const opt = (id: string, actions: unknown[] = []) => ({ id, label: id, actions })
    const ask = (over: Record<string, unknown> = {}) => ({
      id: 'q',
      type: 'ask',
      prompt: 'Sure?',
      options: [opt('yes'), opt('no')],
      ...over,
    })
    const run = (actions: unknown): string[] =>
      actionsSpec.validate?.({ type: 'actions', actions } as ComponentData) ?? []

    await it('accepts 2-4 options and a known cancel option', async () => {
      expect(isActionData(ask())).toBe(true)
      expect(run([ask({ cancelOptionId: 'no' })]).length).toBe(0)
      expect(run([ask({ options: [opt('a'), opt('b'), opt('c'), opt('d')] })]).length).toBe(0)
    })

    await it('rejects fewer than 2 and more than 4 options', async () => {
      expect(run([ask({ options: [opt('a')] })]).length).toBeGreaterThan(0)
      expect(run([ask({ options: [opt('a'), opt('b'), opt('c'), opt('d'), opt('e')] })]).length).toBeGreaterThan(0)
    })

    await it('rejects duplicate option ids and an unknown cancel option', async () => {
      expect(run([ask({ options: [opt('a'), opt('a')] })]).some((e) => e.includes('duplicate option'))).toBe(true)
      expect(run([ask({ cancelOptionId: 'zzz' })]).some((e) => e.includes('cancelOptionId'))).toBe(true)
    })

    await it('checks nested lists, ids included', async () => {
      const bad = run([ask({ options: [opt('a', [{ id: 'x', type: 'wait' }]), opt('b')] })])
      expect(bad.length).toBeGreaterThan(0)
      const dup = run([
        { id: 'x', type: 'play-sfx', sound: 's' },
        ask({ options: [opt('a', [{ id: 'x', type: 'play-sfx', sound: 's' }]), opt('b')] }),
      ])
      expect(dup.some((e) => e.includes('duplicate action id'))).toBe(true)
    })
  })

  await describe('block action validation', async () => {
    const run = (actions: unknown): string[] =>
      actionsSpec.validate?.({ type: 'actions', actions } as ComponentData) ?? []
    const say = (id: string) => ({ id, type: 'play-sfx', sound: 's' })
    /**
     * A raw `if`, its branches given positionally. One builder rather
     * than a literal per case: the `then` key lints as a would-be thenable
     * wherever it is written with a value, and a parameter passed through
     * is not.
     */
    const ifBlock = (then: unknown, otherwise?: unknown, condition: unknown = { flag: 'f' }) => ({
      id: 'a',
      type: 'if',
      condition,
      then,
      ...(otherwise === undefined ? {} : { otherwise }),
    })
    /** `depth` blocks inside one another, innermost holding one step. */
    const nest = (depth: number): Record<string, unknown> => {
      let inner: Record<string, unknown> = { id: 'd0', type: 'repeat', times: 1, actions: [say('leaf')] }
      for (let i = 1; i < depth; i++) inner = { id: `d${i}`, type: 'repeat', times: 1, actions: [inner] }
      return inner
    }

    await it('accepts the three block shapes', async () => {
      expect(isActionData(ifBlock([]))).toBe(true)
      expect(isActionData(ifBlock([], []))).toBe(true)
      expect(isActionData({ id: 'b', type: 'repeat', times: 0, actions: [] })).toBe(true)
      expect(isActionData({ id: 'b', type: 'repeat', times: REPEAT_MAX_TIMES, actions: [] })).toBe(true)
      expect(isActionData({ id: 'c', type: 'stop' })).toBe(true)
    })

    await it('refuses half a block rather than running the part it understands', async () => {
      expect(isActionData({ id: 'a', type: 'if', condition: { flag: 'f' } })).toBe(false) // no `then`
      expect(isActionData(ifBlock([], undefined, 'nope'))).toBe(false)
      expect(isActionData(ifBlock([{ id: 'x', type: 'wait' }]))).toBe(false)
      expect(isActionData(ifBlock([], [{ id: 'x', type: 'wait' }]))).toBe(false)
      expect(isActionData(ifBlock('nope'))).toBe(false)
      expect(isActionData({ id: 'b', type: 'repeat', actions: [] })).toBe(false) // no `times`
      expect(isActionData({ id: 'b', type: 'repeat', times: -1, actions: [] })).toBe(false)
      expect(isActionData({ id: 'b', type: 'repeat', times: 1.5, actions: [] })).toBe(false)
      expect(isActionData({ id: 'b', type: 'repeat', times: REPEAT_MAX_TIMES + 1, actions: [] })).toBe(false)
      expect(isActionData({ id: 'b', type: 'repeat', times: 1, actions: 'nope' })).toBe(false)
    })

    await it('checks ids and entries inside every branch and loop body', async () => {
      const bad = run([ifBlock([{ id: 'x', type: 'wait' }])])
      expect(bad.length).toBeGreaterThan(0)
      const dup = run([
        say('x'),
        { id: 'a', type: 'repeat', times: 1, actions: [{ id: 'x', type: 'play-sfx', sound: 't' }] },
      ])
      expect(dup.some((e) => e.includes('duplicate action id'))).toBe(true)
      const otherwiseDup = run([say('x'), ifBlock([], [{ id: 'x', type: 'stop' }])])
      expect(otherwiseDup.some((e) => e.includes('duplicate action id'))).toBe(true)
    })

    await it('accepts nesting up to the cap and refuses the level past it', async () => {
      expect(run([nest(BLOCK_MAX_DEPTH)]).length).toBe(0)
      const tooDeep = run([nest(BLOCK_MAX_DEPTH + 1)])
      expect(tooDeep.some((e) => e.includes(`deeper than ${BLOCK_MAX_DEPTH}`))).toBe(true)
    })
  })

  await describe('actionsSpec.build', async () => {
    await it('builds an inert EventActionsComponent carrying the list', async () => {
      const comp = actionsSpec.build(
        { type: 'actions', actions: [{ id: 'a', type: 'play-sfx', sound: 's' }] } as ComponentData,
        { placementId: 'p', tileX: 0, tileY: 0, tileWidth: 16, tileHeight: 16 },
      )
      expect(comp instanceof EventActionsComponent).toBe(true)
      expect((comp as EventActionsComponent).actions.length).toBe(1)
    })

    await it('camera-look-at: an unpicked target loads, a time outside the bounds does not', async () => {
      const look = { id: 'a', type: 'camera-look-at', target: 'placement' }
      for (const fine of [
        look,
        { ...look, targetPlacementId: '' },
        { ...look, target: 'tile' },
        { ...look, target: 'tile', tileX: 3, tileY: 4, easeMs: 0, holdMs: 0 },
        { ...look, target: 'player', easeMs: 2000, holdMs: 10000 },
      ]) {
        expect(isActionData(fine)).toBe(true)
      }
      for (const wrong of [
        { ...look, target: 'sky' },
        { ...look, target: undefined },
        { ...look, targetPlacementId: 4 },
        { ...look, tileX: 1.5 },
        { ...look, easeMs: -1 },
        { ...look, easeMs: 2001 },
        { ...look, holdMs: 10001 },
        { ...look, holdMs: Number.NaN },
      ]) {
        expect(isActionData(wrong)).toBe(false)
      }
    })

    await it('friend-join: a draft loads, nobody or something else does not', async () => {
      const join = { id: 'a', type: 'friend-join', target: 'this' }
      expect(isActionData(join)).toBe(true)
      expect(isActionData({ ...join, target: 'placement' })).toBe(true)
      expect(isActionData({ ...join, target: 'placement', targetPlacementId: 'p' })).toBe(true)
      for (const target of [undefined, 'player', 3]) expect(isActionData({ ...join, target })).toBe(false)
      expect(isActionData({ ...join, targetPlacementId: 3 })).toBe(false)
      expect(isActionData({ id: 'a', type: 'friend-leave' })).toBe(true)
    })

    await it('move-route: a draft loads, a bad step or target does not', async () => {
      const route = { id: 'a', type: 'move-route', target: 'this', steps: [] }
      const step = { kind: 'walk', dir: 'left', tiles: 2 }
      for (const fine of [
        route,
        { ...route, target: 'placement' },
        { ...route, target: 'placement', targetPlacementId: '' },
        { ...route, target: 'player', steps: [step, { kind: 'face', dir: 'up' }, { kind: 'pause', ms: 0 }] },
        { ...route, wait: false, throughWalls: true },
      ]) {
        expect(isActionData(fine)).toBe(true)
      }
      for (const wrong of [
        { ...route, target: 'everyone' },
        { ...route, target: undefined },
        { ...route, targetPlacementId: 4 },
        { ...route, steps: undefined },
        { ...route, steps: [step, { ...step, tiles: 0 }] },
        { ...route, steps: [{ ...step, dir: 'north' }] },
        { ...route, wait: 'yes' },
        { ...route, throughWalls: 1 },
      ]) {
        expect(isActionData(wrong)).toBe(false)
      }
    })

    await it('equip and unequip: an item id, or one of the known slots', async () => {
      expect(isActionData({ id: 'a', type: 'equip', itemId: 'sword' })).toBe(true)
      expect(isActionData({ id: 'a', type: 'equip', itemId: 'sword', playerId: 'ben' })).toBe(true)
      expect(isActionData({ id: 'a', type: 'equip' })).toBe(false)
      expect(isActionData({ id: 'b', type: 'unequip', slot: 'body' })).toBe(true)
      expect(isActionData({ id: 'b', type: 'unequip', slot: 'feet' })).toBe(false)
    })
  })
}
