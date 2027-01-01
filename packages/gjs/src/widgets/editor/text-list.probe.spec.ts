/** The lines somebody says, and dragging one of them to another place. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the lines of a talk', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./text-list.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: dragging a line')
      return
    }

    await it('puts a line where it is let go, down and up', async () => {
      const list = probe.listOf('a', 'b', 'c')
      list.take(0)
      expect([0, 1, 2].map(list.landsAt)).toStrictEqual(['nowhere', 'below', 'below'])
      expect(list.letGoOver(2)).toBe(true)
      expect(list.lines()).toStrictEqual(['b', 'c', 'a'])
      list.take(2)
      expect([0, 1, 2].map(list.landsAt)).toStrictEqual(['above', 'above', 'nowhere'])
      expect(list.letGoOver(0)).toBe(true)
      expect(list.lines()).toStrictEqual(['a', 'b', 'c'])
      expect(list.edits()).toBe(2)
    })

    await it('takes neither itself nor a line of another list', async () => {
      const list = probe.listOf('a', 'b')
      list.take(1)
      expect(list.letGoOver(1)).toBe(false)
      probe.listOf('x', 'y').take(0)
      expect(list.landsAt(1)).toBe('nowhere')
      expect(list.letGoOver(1)).toBe(false)
      expect([list.lines(), list.edits()]).toStrictEqual([['a', 'b'], 0])
    })
  })
}
