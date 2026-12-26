import { describe, expect, it } from '@gjsify/unit'

import { type ActionData, BLOCK_MAX_DEPTH, type LocalizedText } from '@pixelrpg/engine'
import { type CrumbWords, fullTrail, levelsOf, pageCrumbs, shortTrail, TRAIL_BUDGET } from './action-crumbs.model.ts'
import type { ActionPath } from './action-list-path.model.ts'

const words: CrumbWords = {
  thenBody: 'Then',
  otherwise: 'Otherwise',
  eachTime: 'Each time',
  theWay: 'The way',
  answer: (index) => `Answer ${index + 1}`,
  says: (text) => (typeof text === 'object' ? (text.de ?? '') : (text ?? '')),
  block: (action) => (action.type === 'ask' ? `Ask: ${String(action.prompt)}` : action.type),
}

function ask(yes: LocalizedText): ActionData {
  return {
    id: 'ask-1',
    type: 'ask',
    prompt: 'Rest?',
    options: [
      { id: 'o1', label: yes, actions: [] },
      { id: 'o2', label: '', actions: [] },
    ],
  }
}

function sample(yes: string): ActionData[] {
  return [{ id: 'repeat-1', type: 'repeat', times: 2, actions: [ask(yes)] }]
}

const EACH: ActionPath = [{ action: 'repeat-1', body: 'actions' }]
const YES: ActionPath = [...EACH, { action: 'ask-1', body: 'o1' }]

export default async () => {
  await describe('action-crumbs.model', async () => {
    await it('calls the page of an answer by the words of the language being written', async () => {
      const both = ask({ en: 'Yes', de: 'Ja' })
      expect(pageCrumbs([both], [{ action: 'ask-1', body: 'o1' }], 'Sign', words)?.title).toBe('Ja')
    })

    await it('ends a trail at the steps of a walk', async () => {
      const root: ActionData[] = [{ id: 'walk-1', type: 'move-route', target: 'this', steps: [] }]
      expect(pageCrumbs(root, [{ action: 'walk-1', body: 'steps' }], 'Guard', words)).toStrictEqual({
        title: 'The way',
        segments: ['Guard', 'move-route', 'The way'],
      })
    })

    await it('names every level from the thing to this page', async () => {
      expect(pageCrumbs(sample('Yes'), YES, 'Sign', words)).toStrictEqual({
        title: 'Yes',
        segments: ['Sign', 'repeat', 'Each time', 'Ask: Rest?', 'Yes'],
      })
    })

    await it('lists one line for each level, the thing first and this page last', async () => {
      const { segments = [] } = pageCrumbs(sample('Yes'), YES, 'Sign', words) ?? {}
      expect(levelsOf(segments)).toStrictEqual(['Sign', 'repeat › Each time', 'Ask: Rest? › Yes'])
      expect(levelsOf(['Sign'])).toStrictEqual(['Sign'])
    })

    await it('titles an answer with its label and falls back while it is empty', async () => {
      expect(pageCrumbs(sample('Sure'), YES, 'Sign', words)?.title).toBe('Sure')
      expect(pageCrumbs(sample('  '), YES, 'Sign', words)?.title).toBe('Answer 1')
      expect(pageCrumbs(sample('Yes'), [...EACH, { action: 'ask-1', body: 'o2' }], 'Sign', words)?.title).toBe(
        'Answer 2',
      )
    })

    await it('reads the list as it is now', async () => {
      const root = sample('Yes')
      root[0] = { id: 'repeat-1', type: 'repeat', times: 2, actions: [ask('No way')] }
      expect(pageCrumbs(root, YES, 'Door', words)?.segments).toStrictEqual([
        'Door',
        'repeat',
        'Each time',
        'Ask: Rest?',
        'No way',
      ])
    })

    await it('answers undefined once the path leads nowhere', async () => {
      expect(pageCrumbs([], YES, 'Sign', words)).toBe(undefined)
    })

    await it('leaves a short trail whole', async () => {
      expect(shortTrail(['Sign', 'If the gate is open', 'Then'])).toBe('Sign › If the gate is open › Then')
    })

    await it('keeps the thing, the nearest block and the page at eight levels', async () => {
      const segments = ['Ein sehr langes Schild am Waldrand von Nebelhain']
      for (let i = 1; i <= BLOCK_MAX_DEPTH; i++) {
        segments.push(`Wenn „Das große Tor im Norden ${i}“ Ja ist`, 'Dann')
      }
      const short = shortTrail(segments)
      expect(short.startsWith('Ein sehr langes Schild am W… › … › ')).toBe(true)
      expect(short.endsWith(`Wenn „Das große Tor im Norden ${BLOCK_MAX_DEPTH}“ Ja ist › Dann`)).toBe(true)
      expect(short.length <= TRAIL_BUDGET).toBe(true)
      expect(fullTrail(segments)).toContain('Norden 1“')
    })

    await it('keeps outer levels whole, nearest first, while they fit', async () => {
      const short = shortTrail(['Sign', 'A'.repeat(60), 'Then', 'Repeat 2 times', 'Each time', 'If x is Yes', 'Then'])
      expect(short).toBe('Sign › … › Repeat 2 times › Each time › If x is Yes › Then')
    })

    await it('clips even the nearest segment when it is absurdly long, on one line', async () => {
      const short = shortTrail(['Sign', `Ask: ${'why\n'.repeat(80)}`, 'Yes'])
      expect(short.includes('\n')).toBe(false)
      expect(short.endsWith('… › Yes')).toBe(true)
      expect(short.length < 140).toBe(true)
    })
  })
}
