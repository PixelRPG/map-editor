/**
 * The map editor's side of the Zones page, against a real view and a stand-in
 * engine: what the page asks of the engine, and what it shows of its answer.
 * Needs GTK and a display.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the Zones page in the map editor', async () => {
    const probe = isGjs ? await import('./zones-page.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the page starts and ends zone editing')
      return
    }

    await it('starts zone editing from its toggle and names the zone on the brush chip', async () => {
      const report = probe.openAndChoose()
      expect(report.asked).toStrictEqual(['none', 'pond'])
      expect(report.label.endsWith('Zone: Pond')).toBe(true)
    })

    await it('ends zone editing on the Layers page, and goes back to tiles', async () => {
      const report = probe.leaveFor('layers')
      expect(report.asked).toStrictEqual(['none', 'off'])
      expect(report.mode).toBe('tiles')
    })

    await it('ends a search for tiles on the Layers page, and zone editing with its start', async () => {
      expect(probe.searchAndLeaveFor('layers')).toStrictEqual([true, false])
    })

    await it('gives a zone the tapped mood, and holds the toast back until its dialog is closed', async () => {
      const cave = probe.chooseMood('Cave')
      expect(cave.edits).toStrictEqual([['pond', { mood: 'cave' }]])
      expect(cave.heard).toStrictEqual(['cave'])
      expect([cave.early, cave.late]).toStrictEqual([0, 1])
    })

    await it('takes the mood of a zone away again without a word to the window', async () => {
      const same = probe.chooseMood('Same as the map')
      expect(same.edits).toStrictEqual([['pond', { mood: null }]])
      expect(same.heard).toStrictEqual([])
    })

    await it('keeps it through a test run, which changes the pages by itself', async () => {
      expect(probe.playAndStop()).toStrictEqual(['none'])
    })
  })

  await describe('the page of a thing chosen on the map', async () => {
    const probe = isGjs ? await import('./zones-page.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the panel shows the chosen thing')
      return
    }

    await it('comes up by itself, and gives the brush back to who paints on', async () => {
      expect(probe.pagesAround(['take pencil', 'thing chosen', 'thing let go'])).toStrictEqual([
        'brush',
        'selected',
        'brush',
      ])
      expect(probe.pagesAround(['thing chosen', 'take pencil'])).toStrictEqual(['selected', 'brush'])
    })

    await it('stays while things are looked at with Select', async () => {
      expect(probe.pagesAround(['thing chosen', 'thing let go', 'thing chosen'])).toStrictEqual([
        'selected',
        'selected',
        'selected',
      ])
    })
  })
}
