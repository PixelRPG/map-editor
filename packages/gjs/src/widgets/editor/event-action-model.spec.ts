import { describe, expect, it } from '@gjsify/unit'

import { ACTION_TYPES, type ActionData, BLOCK_MAX_DEPTH, isActionData, REPEAT_MAX_TIMES } from '@pixelrpg/engine'
import {
  actionIcon,
  isKnownAction,
  ACTION_SECTIONS,
  ActionSection,
  actionMenuSections,
  groupBySection,
  type AskAction,
  actionSummary,
  addAnswer,
  blockBodyRows,
  canAddAnswer,
  canRemoveAnswer,
  collectActionIds,
  defaultAction,
  ENGLISH_SUMMARY,
  flagValueForKind,
  type IfAction,
  makeActionId,
  MissingActionReason,
  makeOptionId,
  mayBeOnce,
  missingActionReasons,
  newAction,
  moveAnswer,
  moveItemTo,
  pickableActionTypes,
  type RepeatAction,
  removeAnswer,
  setAnswerActions,
  setAnswerLabel,
  setCancelOption,
  setIfCondition,
  setRepeatTimes,
  valueEditorKind,
  withOtherwise,
} from './event-action-model.ts'

/** The component's own list, and an answer's: the same depth, only one may ask. */
const TOP = { depth: 0, questions: true }
const ANSWER = { depth: 1, questions: false }

const ask = (): AskAction => defaultAction('ask', 'ask-1') as AskAction

export default async () => {
  await describe('event-action-model', async () => {
    await it('builds a valid default action for every type', async () => {
      expect(defaultAction('show-text', 'a')).toStrictEqual({ id: 'a', type: 'show-text', text: '' })
      expect(defaultAction('teleport', 'b')).toStrictEqual({
        id: 'b',
        type: 'teleport',
        targetMapId: '',
        targetTileX: 0,
        targetTileY: 0,
      })
      expect(defaultAction('give-item', 'c')).toStrictEqual({ id: 'c', type: 'give-item', itemId: '', qty: 1 })
      expect(defaultAction('take-item', 'c')).toStrictEqual({ id: 'c', type: 'take-item', itemId: '', qty: 1 })
      expect(defaultAction('change-gold', 'c')).toStrictEqual({ id: 'c', type: 'change-gold', amount: 10 })
      expect(defaultAction('set-flag', 'd')).toStrictEqual({ id: 'd', type: 'set-flag', flag: '', value: true })
      expect(defaultAction('play-sfx', 'e')).toStrictEqual({ id: 'e', type: 'play-sfx', sound: '' })
      expect(defaultAction('wait', 'f')).toStrictEqual({ id: 'f', type: 'wait', ms: 500 })
      expect(defaultAction('heal', 'g')).toStrictEqual({ id: 'g', type: 'heal', amount: 1 })
      expect(defaultAction('open-bag', 'h')).toStrictEqual({ id: 'h', type: 'open-bag' })
      expect(defaultAction('save-game', 's')).toStrictEqual({ id: 's', type: 'save-game' })
      expect(actionSummary({ id: 's', type: 'save-game' }, (id) => id)).toBe('Save the game')
      expect(actionSummary({ id: 'g', type: 'heal', amount: 'full' }, (id) => id)).toBe('Heal fully')
      expect(actionSummary({ id: 'g', type: 'heal', amount: 2 }, (id) => id)).toBe('Heal 2')
      expect(pickableActionTypes(ANSWER).includes('open-bag')).toBe(false)
    })

    await it('keeps a flag value that fits the kind and replaces one that does not', async () => {
      expect(flagValueForKind(false, 'yes-no')).toBe(false)
      expect(flagValueForKind(3, 'number')).toBe(3)
      expect(flagValueForKind('a', 'text')).toBe('a')
      expect(flagValueForKind('a', 'yes-no')).toBe(true) // a switch starts as "set to yes"
      expect(flagValueForKind(true, 'number')).toBe(0)
      expect(flagValueForKind(7, 'text')).toBe('')
    })

    await it('follows the flag kind for the value editor, else the stored value', async () => {
      expect(valueEditorKind('number', true)).toBe('number')
      expect(valueEditorKind(undefined, 4)).toBe('number')
      expect(valueEditorKind(undefined, 'x')).toBe('text')
      expect(valueEditorKind(undefined, true)).toBe('yes-no')
    })

    await it('gives two people who add an action to the same list an id each', async () => {
      const list = new Set(['show-text-1'])
      const ids = [makeActionId('show-text', list), makeActionId('show-text', list)]
      expect(ids[0]).not.toBe(ids[1])
      for (const id of ids) expect(/^show-text-[0-9a-z]{5}$/.test(id)).toBe(true)
      const [ours, theirs] = [addAnswer(ask()), addAnswer(ask())]
      expect(ours.options[2].id).not.toBe(theirs.options[2].id)
    })

    await it('gives a new gift once, except where a number says how often or no thing remembers it', async () => {
      const own = { hasThing: true, repeats: false }
      expect(newAction('give-item', 'g', own).once).toBe(true)
      expect('once' in newAction('give-item', 'g', { ...own, repeats: true })).toBe(false)
      expect('once' in newAction('give-item', 'g', { ...own, hasThing: false })).toBe(false)
      expect('once' in newAction('take-item', 'g', own)).toBe(false)
      expect(newAction('change-gold', 'g', { ...own, handsOver: 'once' }).once).toBe(true)
      expect('once' in newAction('show-text', 'g', { ...own, handsOver: 'once' })).toBe(false)
      expect('once' in newAction('give-item', 'g', { ...own, handsOver: 'every-time' })).toBe(false)
      expect(newAction('show-text', 't', { ...own, speaker: 'Holm' })).toStrictEqual({
        ...defaultAction('show-text', 't'),
        speaker: 'Holm',
      } as ActionData)
      expect('speaker' in newAction('show-text', 't', own)).toBe(false)
      expect(ACTION_TYPES.filter(mayBeOnce).toSorted()).toStrictEqual(['change-gold', 'give-item', 'show-text'])
    })

    await it('says in the title that something is only for the first time', async () => {
      const gift: ActionData = { id: '1', type: 'give-item', itemId: 'sword', qty: 1, once: true }
      expect(actionSummary(gift, String)).toBe('Your hero gets 1× sword, only the first time')
      expect(isActionData(gift)).toBe(true)
      expect(isActionData({ ...gift, once: 'yes' })).toBe(false)
      const asked = { ...defaultAction('if', '2'), condition: { type: 'comes-along', entityId: 'dog' } } as ActionData
      const titleOf = (action: ActionData) =>
        actionSummary(action, String, String, undefined, String, String, String, String, undefined, () => 'Rex')
      expect(titleOf(asked)).toContain('Rex')
      expect(titleOf({ ...asked, once: true })).toBe(`${titleOf(asked)}, only the first time`)
    })

    await it('summarises each action type for the row title', async () => {
      const mapLabel = (id: string) => (id === 'cave' ? 'Cave' : id || '(None)')
      expect(actionSummary({ id: '1', type: 'give-item', itemId: 'potion', qty: 2 }, mapLabel)).toBe(
        'Your hero gets 2× potion',
      )
      expect(actionSummary({ id: '1', type: 'take-item', itemId: 'potion', qty: 2 }, mapLabel)).toBe(
        'Your hero gives away 2× potion',
      )
      expect(actionSummary({ id: '1', type: 'change-gold', amount: -5 }, mapLabel)).toBe('Change gold by -5')
      expect(
        actionSummary({ id: '2', type: 'teleport', targetMapId: 'cave', targetTileX: 4, targetTileY: 9 }, mapLabel),
      ).toBe('Go to Cave (4, 9)')
      expect(actionSummary({ id: '3', type: 'show-text', text: 'hi', speaker: 'Sign' }, mapLabel)).toBe('Sign: hi')
      expect(actionSummary({ id: '4', type: 'set-flag', flag: 'x', value: true }, mapLabel)).toBe(
        'The game remembers: “x”',
      )
      expect(actionSummary({ id: '4', type: 'set-flag', flag: 'x', value: false }, mapLabel, () => 'Met Mido')).toBe(
        'The game forgets: “Met Mido”',
      )
      expect(actionSummary({ id: '4', type: 'set-flag', flag: 'x', value: 3 }, mapLabel)).toBe('Set “x” to 3')
      expect(actionSummary({ id: '4', type: 'set-flag', flag: 'x', value: 'open' }, mapLabel)).toBe('Set “x” to open')
      expect(actionSummary({ id: '4', type: 'set-flag', flag: '', value: true }, mapLabel)).toBe(
        'The game remembers: “…”',
      )
      expect(
        actionSummary({ id: '4', type: 'wait', ms: 5 }, mapLabel, undefined, {
          ...ENGLISH_SUMMARY,
          wait: (ms) => `Warte ${ms}`,
        }),
      ).toBe('Warte 5') // the text comes from the caller
      expect(actionSummary({ id: '5', type: 'play-sfx', sound: 'chime' }, mapLabel)).toBe('Play sound: chime')
      expect(
        actionSummary(
          { id: '5', type: 'play-sfx', sound: 'chime' },
          mapLabel,
          undefined,
          undefined,
          undefined,
          () => 'Bell',
        ),
      ).toBe('Play sound: Bell') // the bank's name, not the id
      expect(actionSummary({ id: '6', type: 'wait', ms: 500 }, mapLabel)).toBe('Wait 500 milliseconds')
    })

    await it('names an action of a newer version and gives it an icon', async () => {
      const fly = { id: 'f', type: 'fly' } as unknown as ActionData
      expect(actionSummary(fly, (id) => id)).toBe('From a newer version')
      expect(actionIcon(fly)).toBe('dialog-question-symbolic')
      expect([isKnownAction(fly), isKnownAction({ id: 's', type: 'stop' })]).toStrictEqual([false, true])
    })

    await it('starts an ask with two stable, distinct answers', async () => {
      const a = ask()
      expect(a.options.map((o) => o.id)).toStrictEqual(['ask-1-opt-1', 'ask-1-opt-2'])
      expect(canAddAnswer(a)).toBe(true)
      expect(canRemoveAnswer(a)).toBe(false)
    })

    await it('adds answers up to four and then stops', async () => {
      let a = ask()
      a = addAnswer(addAnswer(a))
      expect(a.options.length).toBe(4)
      expect(new Set(a.options.map((o) => o.id)).size).toBe(4)
      expect(canAddAnswer(a)).toBe(false)
      expect(addAnswer(a)).toBe(a)
    })

    await it('does not reuse the id of a removed answer right away', async () => {
      const all = addAnswer(ask())
      const a = removeAnswer(all, 0)
      expect(a.options.map((o) => o.id)).toStrictEqual(all.options.slice(1).map((o) => o.id))
      expect(all.options.some(({ id }) => id === makeOptionId(a))).toBe(false)
    })

    await it('removes answers down to two and drops a cancel choice that pointed at the removed one', async () => {
      const three = addAnswer(ask())
      const last = three.options[2].id
      let a = setCancelOption(three, last)
      expect(a.cancelOptionId).toBe(last)
      const kept = removeAnswer(a, 0)
      expect(kept.cancelOptionId).toBe(last)
      a = removeAnswer(a, 2)
      expect('cancelOptionId' in a).toBe(false)
      expect(removeAnswer(a, 0)).toBe(a)
    })

    await it('sets and clears the cancel choice, refusing an unknown id', async () => {
      const a = ask()
      expect(setCancelOption(a, 'ask-1-opt-2').cancelOptionId).toBe('ask-1-opt-2')
      expect('cancelOptionId' in setCancelOption(setCancelOption(a, 'ask-1-opt-2'), undefined)).toBe(false)
      expect('cancelOptionId' in setCancelOption(a, 'nope')).toBe(false)
    })

    await it('reorders answers and actions by index', async () => {
      expect(moveItemTo(['a', 'b', 'c'], 0, 2)).toStrictEqual(['b', 'c', 'a'])
      expect(moveItemTo(['a', 'b', 'c'], 2, 0)).toStrictEqual(['c', 'a', 'b'])
      expect(moveItemTo(['a', 'b', 'c'], 1, 9)).toStrictEqual(['a', 'c', 'b'])
      expect(moveItemTo(['a', 'b'], 5, 0)).toStrictEqual(['a', 'b'])
      const a = moveAnswer(ask(), 0, 1)
      expect(a.options.map((o) => o.id)).toStrictEqual(['ask-1-opt-2', 'ask-1-opt-1'])
    })

    await it('edits an answer label and its nested list without touching the others', async () => {
      const inner: ActionData = { id: 'wait-1', type: 'wait', ms: 10 }
      const a = setAnswerActions(setAnswerLabel(ask(), 1, 'Yes'), 1, [inner])
      expect(a.options[0]).toStrictEqual({ id: 'ask-1-opt-1', label: '', actions: [] })
      expect(a.options[1]).toStrictEqual({ id: 'ask-1-opt-2', label: 'Yes', actions: [inner] })
    })

    await it('knows the ids inside an action of a newer version', async () => {
      const newer = {
        id: 'choose-1',
        type: 'choose',
        ways: [{ steps: [{ id: 'wait-1', type: 'wait', ms: 1 }] }],
        after: { id: 'wait-2' },
      } as unknown as ActionData
      expect([...collectActionIds([newer])].sort()).toStrictEqual(['choose-1', 'wait-1', 'wait-2'])
    })

    await it('collects ids through nested answer lists and keeps asks out of the nested picker', async () => {
      const a = setAnswerActions(ask(), 0, [{ id: 'wait-9', type: 'wait', ms: 1 }])
      const ids = collectActionIds([{ id: 'show-text-1', type: 'show-text', text: 'x' }, a])
      expect([...ids].sort()).toStrictEqual(['ask-1', 'ask-1-opt-1', 'ask-1-opt-2', 'show-text-1', 'wait-9'])
      expect(pickableActionTypes(TOP).includes('ask')).toBe(true)
      expect(pickableActionTypes(ANSWER).includes('ask')).toBe(false)
      expect(pickableActionTypes(ANSWER).length).toBe(pickableActionTypes(TOP).length - 2)
    })

    await it('builds blocks the validator accepts before anything is filled in', async () => {
      for (const type of ACTION_TYPES) expect(isActionData(defaultAction(type, `${type}-1`))).toBe(true)
      expect(defaultAction('repeat', 'r')).toStrictEqual({ id: 'r', type: 'repeat', times: 2, actions: [] })
      expect(defaultAction('stop', 's')).toStrictEqual({ id: 's', type: 'stop' })
      expect('otherwise' in defaultAction('if', 'i')).toBe(false)
    })

    await it('titles the blocks as sentences', async () => {
      const mapLabel = (id: string) => id
      const flagLabel = (id: string) => (id === 'gate' ? 'Gate open' : id)
      const itemLabel = (id: string) => (id === 'key' ? 'Key' : id)
      const titled = (action: ActionData) => actionSummary(action, mapLabel, flagLabel, ENGLISH_SUMMARY, itemLabel)
      const block = defaultAction('if', 'if-1') as IfAction
      expect(titled(block)).toBe('If “…” is yes')
      expect(titled(setIfCondition(block, { flag: 'gate' }))).toBe('If “Gate open” is yes')
      expect(titled(setIfCondition(block, { type: 'has-item', itemId: 'key' }))).toBe('If “Key” is in the bag')
      expect(titled({ id: 'r', type: 'repeat', times: 3, actions: [] })).toBe('Repeat 3 times')
      expect(titled({ id: 'r', type: 'repeat', times: 1, actions: [] })).toBe('Repeat 1 time')
      expect(titled({ id: 's', type: 'stop' })).toBe('Stop here')
    })

    await it('shows a camera look by what it looks at', async () => {
      const id = (value: string) => value
      const titled = (action: ActionData) =>
        actionSummary(action, id, id, ENGLISH_SUMMARY, id, id, id, (value) => (value === 'chest-1' ? 'Chest' : null))
      const look = (fields: Partial<Extract<ActionData, { type: 'camera-look-at' }>>): ActionData => ({
        id: 'c',
        type: 'camera-look-at',
        target: 'placement',
        ...fields,
      })
      expect(
        [
          look({ targetPlacementId: 'chest-1' }),
          look({ targetPlacementId: 'gone' }),
          look({ targetPlacementId: '' }),
          look({ target: 'tile', tileX: 3, tileY: 4 }),
          look({ target: 'tile' }),
          look({ target: 'player' }),
        ].map(titled),
      ).toStrictEqual([
        'Look at Chest',
        'Look at a thing that was removed',
        'Look at …',
        'Look at tile (3, 4)',
        'Look at …',
        'Look at the player',
      ])
      expect(isActionData(defaultAction('camera-look-at', 'c'))).toBe(true)
      expect(ACTION_SECTIONS['camera-look-at']).toBe(ActionSection.MakeItHappen)
      expect(pickableActionTypes(TOP).includes('camera-look-at')).toBe(true)
    })

    await it('titles the end by its words, and offers it', async () => {
      const id = (value: string) => value
      const ending = defaultAction('end-game', 'e')
      expect(isActionData(ending)).toBe(true)
      expect(actionSummary(ending, id)).toBe('The game ends')
      expect(actionSummary({ ...ending, text: 'Goodbye' } as ActionData, id)).toBe('The game ends: Goodbye')
      expect(pickableActionTypes(TOP).includes('end-game')).toBe(true)
      expect(pickableActionTypes(ANSWER).includes('end-game')).toBe(true)
    })

    await it('titles a move route by who walks, without counting entries, and offers it', async () => {
      const id = (value: string) => value
      const titled = (action: ActionData) =>
        actionSummary(action, id, id, ENGLISH_SUMMARY, id, id, id, (value) =>
          value === 'guard-1' ? 'Chest guard' : null,
        )
      const walk = (fields: Partial<Extract<ActionData, { type: 'move-route' }>>): ActionData => ({
        id: 'm',
        type: 'move-route',
        target: 'placement',
        steps: Array.from({ length: 4 }, () => ({ kind: 'walk', dir: 'up', tiles: 1 }) as const),
        ...fields,
      })
      expect(
        [
          walk({ targetPlacementId: 'guard-1' }),
          walk({ targetPlacementId: 'gone' }),
          walk({ target: 'this', steps: [{ kind: 'face', dir: 'up' }] }),
          walk({ target: 'player' }),
          defaultAction('move-route', 'm'),
        ].map(titled),
      ).toStrictEqual([
        'Chest guard walks',
        'A thing that was removed walks',
        'This thing walks',
        'The player walks',
        '… walks',
      ])
      expect(isActionData(defaultAction('move-route', 'm'))).toBe(true)
      expect(defaultAction('friend-join', 'm', true)).toStrictEqual({
        id: 'm',
        type: 'friend-join',
        target: 'this',
        helps: true,
      })
      expect(isActionData(defaultAction('friend-join', 'm'))).toBe(true)
      expect(ACTION_SECTIONS['move-route']).toBe(ActionSection.MakeItHappen)
      expect(pickableActionTypes(TOP).includes('move-route')).toBe(true)
      expect(defaultAction('move-route', 'm', true)).toStrictEqual({
        id: 'm',
        type: 'move-route',
        target: 'this',
        steps: [],
      })
    })

    await it('shows a call-routine by the routine’s name, or says that there is none', async () => {
      const id = (value: string) => value
      const named = (value: string) => (value === 'greet' ? 'Greeting' : null)
      const titled = (routineId: string) =>
        actionSummary({ id: 'c', type: 'call-routine', routineId }, id, id, ENGLISH_SUMMARY, id, id, named)
      expect(['greet', 'gone', ''].map(titled)).toStrictEqual([
        'Run “Greeting”',
        'Run a routine that was removed',
        'Run a routine: none chosen',
      ])
      expect(isActionData(defaultAction('call-routine', 'c'))).toBe(true)
      expect(ACTION_SECTIONS['call-routine']).toBe(ActionSection.Decide)
      // A routine may stand anywhere a step may: its own rules are the picker's.
      expect(pickableActionTypes(TOP).includes('call-routine')).toBe(true)
    })

    await it('keeps the bodies when the condition or the number of times changes', async () => {
      const inner: ActionData = { id: 'wait-1', type: 'wait', ms: 1 }
      const block = {
        ...(defaultAction('if', 'if-1') as IfAction),
        // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
        then: [inner],
        otherwise: [] as ActionData[],
      }
      const asked = setIfCondition(block, { type: 'counter', flag: 'coins', op: '<', value: 3 })
      expect(asked.then).toStrictEqual([inner])
      expect(asked.otherwise).toStrictEqual([])
      const loop: RepeatAction = { id: 'r', type: 'repeat', times: 2, actions: [inner] }
      expect(setRepeatTimes(loop, 5)).toStrictEqual({ ...loop, times: 5 })
      expect(setRepeatTimes(loop, 500).times).toBe(REPEAT_MAX_TIMES)
      expect(setRepeatTimes(loop, -1).times).toBe(0)
      expect(setRepeatTimes(loop, 2.6).times).toBe(3)
    })

    await it('lists a body row per branch that exists, with its action count', async () => {
      const inner: ActionData = { id: 'wait-1', type: 'wait', ms: 1 }
      const block = defaultAction('if', 'if-1') as IfAction
      expect(blockBodyRows(block)).toStrictEqual([{ body: 'then', count: 0 }])
      expect(blockBodyRows({ ...block, otherwise: [inner] })).toStrictEqual([
        { body: 'then', count: 0 },
        { body: 'otherwise', count: 1 },
      ])
      expect(blockBodyRows({ id: 'r', type: 'repeat', times: 2, actions: [inner, inner] })).toStrictEqual([
        { body: 'actions', count: 2 },
      ])
    })

    await it('offers the blocks everywhere a list may hold them, and none at the depth cap', async () => {
      for (const questions of [true, false]) {
        const offered = pickableActionTypes({ depth: 0, questions })
        for (const type of ['if', 'repeat', 'stop'] as const) expect(offered.includes(type)).toBe(true)
        const deepest = pickableActionTypes({ depth: BLOCK_MAX_DEPTH - 1, questions })
        expect(deepest.includes('if')).toBe(true)
        const full = pickableActionTypes({ depth: BLOCK_MAX_DEPTH, questions })
        expect(full.filter((type) => type === 'if' || type === 'repeat' || type === 'ask')).toStrictEqual([])
        expect(full.includes('stop')).toBe(true)
      }
    })

    await it('puts every type under exactly one section, in a stable order', async () => {
      const grouped = groupBySection(ACTION_TYPES)
      expect(grouped.flatMap((g) => g.types).length).toBe(ACTION_TYPES.length)
      expect(new Set(grouped.flatMap((g) => g.types)).size).toBe(ACTION_TYPES.length)
      for (const type of ACTION_TYPES) expect(Object.values(ActionSection).includes(ACTION_SECTIONS[type])).toBe(true)
      expect(grouped.map((g) => [g.section, g.types])).toStrictEqual([
        [ActionSection.Usual, ['show-text', 'ask', 'set-flag', 'give-item', 'take-item', 'teleport', 'play-sfx']],
        [ActionSection.Decide, ['if', 'repeat', 'stop', 'call-routine']],
        [
          ActionSection.MakeItHappen,
          [
            'change-music',
            'change-mood',
            'wait',
            'camera-look-at',
            'move-route',
            'go-away',
            'friend-join',
            'friend-leave',
            'end-game',
          ],
        ],
        [
          ActionSection.ChangeTheGame,
          ['change-counter', 'change-gold', 'heal', 'equip', 'unequip', 'open-bag', 'save-game'],
        ],
      ])
    })

    await it('drops a section the place leaves empty, and offers what the place allows', async () => {
      expect(groupBySection(['if', 'stop']).map((g) => g.section)).toStrictEqual([ActionSection.Decide])
      expect(actionMenuSections(TOP).length).toBe(4)
      const inAnswer = actionMenuSections(ANSWER).flatMap((g) => g.types)
      expect(inAnswer.includes('ask')).toBe(false)
      expect(inAnswer.includes('open-bag')).toBe(false)
      expect(inAnswer.includes('show-text')).toBe(true)
      expect(
        actionMenuSections({ depth: BLOCK_MAX_DEPTH, questions: false })
          .flatMap((g) => g.types)
          .includes('if'),
      ).toBe(false)
    })

    await it('says why types are missing instead of leaving them out silently', async () => {
      expect(missingActionReasons(TOP)).toStrictEqual([])
      expect(missingActionReasons(ANSWER)).toStrictEqual([MissingActionReason.NoQuestions])
      expect(missingActionReasons({ depth: BLOCK_MAX_DEPTH - 1, questions: true })).toStrictEqual([])
      expect(missingActionReasons({ depth: BLOCK_MAX_DEPTH, questions: true })).toStrictEqual([
        MissingActionReason.TooDeep,
      ])
      expect(missingActionReasons({ depth: BLOCK_MAX_DEPTH, questions: false })).toStrictEqual([
        MissingActionReason.TooDeep,
        MissingActionReason.NoQuestions,
      ])
    })

    await it('adds an empty otherwise on request and keeps one that exists', async () => {
      const inner: ActionData = { id: 'wait-1', type: 'wait', ms: 10 }
      const block = defaultAction('if', 'if-1') as IfAction
      expect(withOtherwise(block).otherwise).toStrictEqual([])
      expect(withOtherwise(block).then).toBe(block.then)
      const both = { ...block, otherwise: [inner] }
      expect(withOtherwise(both)).toBe(both)
      expect(isActionData(withOtherwise(block))).toBe(true)
    })
  })
}
