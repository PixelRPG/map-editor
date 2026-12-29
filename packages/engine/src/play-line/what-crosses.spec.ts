import { describe, expect, it } from '@gjsify/unit'
import { Component } from 'excalibur'
import * as components from '../components/index.ts'
import { EngineEvent } from '../types/index.ts'
import { crosses, EVENTS, STATE } from './what-crosses.ts'

/** Whatever is in one of the two and not in the other. */
function apart(there: readonly string[], listed: readonly string[], list: string): string[] {
  return [
    ...there.filter((name) => !listed.includes(name)).map((name) => `${name} has no answer in ${list}`),
    ...listed.filter((name) => !there.includes(name)).map((name) => `${name} is in ${list} and nowhere else`),
  ]
}

export default async () => {
  await describe('what crosses the line', async () => {
    await it('is decided for every event', async () => {
      expect(apart(Object.values(EngineEvent), Object.keys(EVENTS), 'EVENTS')).toStrictEqual([])
    })

    await it('is decided for every component', async () => {
      const there = Object.entries(components)
        .filter(([, value]) => typeof value === 'function' && value.prototype instanceof Component)
        .map(([name]) => name)
      expect(there.length).toBeGreaterThan(50)
      expect(apart(there, Object.keys(STATE), 'STATE')).toStrictEqual([])
    })

    await it('always has a reason', async () => {
      const silent = [
        ...Object.entries(EVENTS).map(([name, answer]) => [name, answer.crosses ? answer.there : answer.because]),
        ...Object.entries(STATE).map(([name, { because }]) => [name, because]),
      ].filter(([, why]) => why.trim() === '')
      expect(silent).toStrictEqual([])
    })

    await it('is a text, but not the box of a question, which the question opens itself', async () => {
      expect(crosses(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hello' })).toBe(true)
      expect(crosses(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Sure?', hold: true })).toBe(false)
      expect(crosses(EngineEvent.ASK_REQUESTED, { prompt: 'Sure?', options: [] })).toBe(true)
      expect(crosses(EngineEvent.POINTER_TAP, { screenPos: { x: 0, y: 0 } })).toBe(false)
    })
  })
}
