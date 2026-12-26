import { describe, expect, it } from '@gjsify/unit'

import { type ActionData, BLOCK_MAX_DEPTH, type ComponentData, isActionData } from '@pixelrpg/engine'
import {
  type ActionListMember,
  ActionListSession,
  type ActionPath,
  adoptList,
  resolveList,
  type MapAnswer,
  withMapAnswer,
  speakerAt,
} from './action-list-path.model.ts'
import { MissingActionReason, missingActionReasons, pickableActionTypes } from './event-action-model.ts'

const wait = (id: string): ActionData => ({ id, type: 'wait', ms: 10 })

/** An `if` whose "then" holds a `repeat` holding an `ask` with one action in its first answer — three levels. */
function threeLevels(): ActionData[] {
  return [
    {
      id: 'if-1',
      type: 'if',
      condition: { type: 'flag-is', flag: 'gate' },
      // biome-ignore lint/suspicious/noThenProperty: the authored key of an `if` block, an action list.
      then: [
        {
          id: 'repeat-1',
          type: 'repeat',
          times: 2,
          actions: [
            {
              id: 'ask-1',
              type: 'ask',
              prompt: 'Again?',
              options: [
                { id: 'ask-1-opt-1', label: 'Yes', actions: [wait('wait-1')] },
                { id: 'ask-1-opt-2', label: 'No', actions: [] },
              ],
            },
          ],
        },
      ],
    },
  ]
}

const TO_ANSWER: ActionPath = [
  { action: 'if-1', body: 'then' },
  { action: 'repeat-1', body: 'actions' },
  { action: 'ask-1', body: 'ask-1-opt-1' },
]

const bodyOf = (root: ActionData[], path: ActionPath): ActionData[] => resolveList(root, path)?.list ?? []

/** A member that counts how often it was asked to redraw. */
function member(): ActionListMember & { refreshed: number } {
  const m = {
    refreshed: 0,
    refresh: () => {
      m.refreshed += 1
    },
  }
  return m
}

export default async () => {
  await describe('action-list-path.model', async () => {
    await it('finds the list three levels down, and edits made through it land in the root', async () => {
      const root = threeLevels()
      const found = resolveList(root, TO_ANSWER)
      expect(found?.list.map((a) => a.id)).toStrictEqual(['wait-1'])
      expect(found?.place).toStrictEqual({ depth: 3, questions: false })
      found?.list.push(wait('wait-2'))
      expect(JSON.stringify(root)).toContain('wait-2')
      expect(resolveList(root, [])?.place).toStrictEqual({ depth: 0, questions: true })
      expect(resolveList(root, TO_ANSWER.slice(0, 2))?.place).toStrictEqual({ depth: 2, questions: true })
    })

    await it('reads an item use as a list that may not ask, at every depth', async () => {
      const root = threeLevels()
      expect(resolveList(root, [], false)?.place.questions).toBe(false)
      expect(resolveList(root, TO_ANSWER.slice(0, 1), false)?.place.questions).toBe(false)
    })

    await it('answers undefined once a step is gone', async () => {
      const root = threeLevels()
      expect(resolveList(root, [{ action: 'if-1', body: 'otherwise' }])).toBe(undefined)
      expect(resolveList(root, [{ action: 'if-9', body: 'then' }])).toBe(undefined)
      expect(resolveList(root, [{ action: 'if-1', body: 'actions' }])).toBe(undefined)
      expect(resolveList(root, [...TO_ANSWER.slice(0, 2), { action: 'ask-1', body: 'ask-1-opt-3' }])).toBe(undefined)
      expect(
        resolveList(root, [
          { action: 'if-1', body: 'then' },
          { action: 'wait-1', body: 'actions' },
        ]),
      ).toBe(undefined)
    })

    await it('offers no block at the depth cap and says why', async () => {
      // Eight nested repeats: the innermost body is at depth 8.
      let inner: ActionData[] = []
      const root: ActionData[] = inner
      const path: { action: string; body: string }[] = []
      for (let i = 1; i <= BLOCK_MAX_DEPTH; i++) {
        const body: ActionData[] = []
        inner.push({ id: `repeat-${i}`, type: 'repeat', times: 1, actions: body })
        path.push({ action: `repeat-${i}`, body: 'actions' })
        inner = body
      }
      const place = resolveList(root, path)?.place
      expect(place?.depth).toBe(BLOCK_MAX_DEPTH)
      if (!place) return
      const offered = pickableActionTypes(place)
      expect(offered.some((type) => type === 'if' || type === 'repeat' || type === 'ask')).toBe(false)
      expect(offered.includes('stop')).toBe(true)
      expect(missingActionReasons(place)).toStrictEqual([MissingActionReason.TooDeep])
    })

    await it('ignores the echo of its own edit and redraws for a value from outside', async () => {
      const values: ComponentData[] = []
      const session = new ActionListSession(true, (v) => values.push(v))
      const a = member()
      session.join(a)
      expect(session.replace(threeLevels())).toBe(true)
      expect(a.refreshed).toBe(1)
      expect(session.replace(threeLevels())).toBe(false)
      expect(a.refreshed).toBe(1)
      expect(values.length).toBe(0)
    })

    await it('hands the host the whole component for an edit on a page, once', async () => {
      const values: ComponentData[] = []
      const session = new ActionListSession(true, (v) => values.push(v))
      session.replace(threeLevels())
      const inline = member()
      const page = member()
      session.join(inline)
      session.join(page)
      session.resolve(TO_ANSWER)?.list.push(wait('wait-2'))
      session.changed(page, true)
      expect(values.length).toBe(1)
      const sent = values[0] as { type: string; actions: ActionData[] }
      expect(sent.type).toBe('actions')
      expect(sent.actions.every(isActionData)).toBe(true)
      expect(resolveList(sent.actions, TO_ANSWER)?.list.map((a) => a.id)).toStrictEqual(['wait-1', 'wait-2'])
      // The page that made the edit has already redrawn itself; the rest catch up.
      expect(page.refreshed).toBe(0)
      expect(inline.refreshed).toBe(1)
      session.changed(page, false)
      expect(inline.refreshed).toBe(1)
      session.leave(page)
      session.refreshAll()
      expect(page.refreshed).toBe(0)
    })

    await it('keeps a steps page alive while its walk is there', async () => {
      const session = new ActionListSession(true, () => {})
      const walk: ActionData = { id: 'walk-1', type: 'move-route', target: 'this', steps: [] }
      session.replace([{ id: 'repeat-1', type: 'repeat', times: 2, actions: [walk] }])
      const path: ActionPath = [
        { action: 'repeat-1', body: 'actions' },
        { action: 'walk-1', body: 'steps' },
      ]

      expect(session.resolveSteps(path)).toStrictEqual([])
      expect(session.resolve(path)).toBeUndefined()
      expect(session.isLive(path)).toBe(true)
      // A peer takes the walk away.
      session.replace([{ id: 'repeat-1', type: 'repeat', times: 2, actions: [] }])
      expect(session.isLive(path)).toBe(false)
    })

    await it('keeps the component one last-writer-wins value when two peers edit different blocks', async () => {
      // Two peers open the same list; one edits the answer, the other the
      // `if`'s condition. Each sends the WHOLE component, and the host keeps
      // whichever arrived last — nesting changed the value's shape, not the op.
      let stored: ComponentData = { type: 'actions', actions: threeLevels() } as ComponentData
      const host = (v: ComponentData) => {
        stored = JSON.parse(JSON.stringify(v)) as ComponentData
      }
      const peerA = new ActionListSession(true, host)
      const peerB = new ActionListSession(true, host)
      peerA.replace(threeLevels())
      peerB.replace(threeLevels())
      const nobody = member()

      peerA.resolve(TO_ANSWER)?.list.push(wait('wait-a'))
      peerA.changed(nobody, true)
      const top = peerB.resolve([])?.list ?? []
      top[0] = { ...top[0], condition: { type: 'flag-is', flag: 'door' } } as ActionData
      peerB.changed(nobody, false)

      const actions = (stored as unknown as { actions: ActionData[] }).actions
      expect(JSON.stringify(actions)).toContain('"door"')
      expect(JSON.stringify(actions)).not.toContain('wait-a')
      expect(actions).toStrictEqual(peerB.root)
    })

    await it('keeps what a friend did not change as the very same objects, at every depth', async () => {
      const held = threeLevels()
      const [first] = held
      const before = held.map((action) => action)
      const next = structuredClone([wait('new'), ...held])
      expect(adoptList(held, next) === held).toBe(true)
      expect(held.slice(1).every((action, at) => action === before[at])).toBe(true)

      const inner = bodyOf(held, TO_ANSWER)
      const friends = structuredClone(held)
      bodyOf(friends, TO_ANSWER).push(wait('friend'))
      adoptList(held, friends)
      expect(held).toStrictEqual(friends)
      // Changed, so another object; the list somebody works in is still the same one.
      expect(held[1] === first).toBe(false)
      expect(bodyOf(held, TO_ANSWER) === inner).toBe(true)
    })

    await it('points the one teleport at a place somewhere else and touches nothing besides', async () => {
      const door = { id: 'go', type: 'teleport', targetMapId: '', targetTileX: 0, targetTileY: 0, facing: 'up' }
      const root = [wait('w'), { id: 'r', type: 'repeat', times: 2, actions: [door, wait('w2')] }] as ActionData[]
      const path: ActionPath = [{ action: 'r', body: 'actions' }]
      const before = JSON.stringify(root)
      const answer: MapAnswer = { kind: 'arrival', mapId: 'cave', tile: { x: 4, y: 7 } }
      const after = withMapAnswer(root, { path, action: 'go' }, answer)
      const pointed = { ...door, targetMapId: 'cave', targetTileX: 4, targetTileY: 7 }
      expect(after).toStrictEqual([wait('w'), { id: 'r', type: 'repeat', times: 2, actions: [pointed, wait('w2')] }])
      expect(JSON.stringify(root)).toBe(before)
      expect(withMapAnswer(root, { path, action: 'w2' }, answer)).toBeNull()
      expect(withMapAnswer(root, { path: [], action: 'go' }, answer)).toBeNull()
    })

    await it('puts a drawn way and a place to look at into the action that asked, and into no other', async () => {
      const go = { id: 'go', type: 'move-route', target: 'this', steps: [], wait: false }
      const look = { id: 'look', type: 'camera-look-at', target: 'tile', tileX: 0, tileY: 0 }
      const root = [go, look, { ...look, id: 'hero', target: 'player' }] as ActionData[]
      const way: MapAnswer = { kind: 'way', steps: [{ kind: 'walk', dir: 'up', tiles: 2 }] }
      const place: MapAnswer = { kind: 'look', tile: { x: 3, y: 4 } }
      const at = (action: string) => ({ path: [], action })
      expect(withMapAnswer(root, at('go'), way)?.[0]).toStrictEqual({ ...go, steps: way.steps } as ActionData)
      expect(withMapAnswer(root, at('look'), place)?.[1]).toStrictEqual({ ...look, tileX: 3, tileY: 4 } as ActionData)
      expect([withMapAnswer(root, at('go'), place), withMapAnswer(root, at('hero'), place)]).toStrictEqual([null, null])
    })

    await it('knows who speaks beside a new text, and else around it', async () => {
      const say = (id: string, speaker?: string) => ({ id, type: 'show-text', text: 'Hi', speaker }) as ActionData
      const ask = (actions: ActionData[]) =>
        ({ id: 'q', type: 'ask', prompt: '?', options: [{ id: 'yes', label: 'Yes', actions }] }) as ActionData
      const inIf = (...then: ActionData[]) =>
        // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
        [say('far', 'Bird'), { id: 'if', type: 'if', condition: { type: 'flag-is' }, then }] as ActionData[]
      const answer: ActionPath = [
        { action: 'if', body: 'then' },
        { action: 'q', body: 'yes' },
      ]
      expect(speakerAt(inIf(say('a', 'Holm'), ask([]), say('b', 'Pell')), answer)).toBe('Holm')
      expect(speakerAt(inIf(ask([]), say('b', 'Pell')), answer)).toBe('Pell')
      expect(speakerAt(inIf(say('a', 'Holm'), ask([say('c', 'Tilly'), say('d')])), answer)).toBe('Tilly')
      expect(speakerAt(inIf(ask([])), answer)).toBe('Bird')
      expect(speakerAt([ask([])], [{ action: 'q', body: 'yes' }])).toBeUndefined()

      const session = new ActionListSession(true, () => {})
      session.thingSpeaker = 'Tilly'
      expect(session.speakerAt([])).toBe('Tilly')
    })

    await it('knows under which name a text without a speaker is said', async () => {
      const languages = { default: 'en', others: ['de'], plain: 'en' }
      const session = new ActionListSession(true, () => {})
      expect(session.ownSpeaker(languages)).toBeUndefined()
      session.person = { name: 'Mrs Pell', names: { de: 'Frau Pell' } }
      expect(session.ownSpeaker(languages)).toStrictEqual({ en: 'Mrs Pell', de: 'Frau Pell' })
      session.thingSpeaker = ''
      expect(session.ownSpeaker(languages)).toBe('')
    })
  })
}
