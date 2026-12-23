/**
 * What the Look section marks and what a tap on it sends, on real widgets.
 * Needs GTK and a display.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('Look section', async () => {
    const probe = isGjs ? await import('./look-section.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: marks and taps')
      return
    }
    const look = probe.openLook()

    await it('names every skin and colour, each with a place big enough for a finger', async () => {
      look.show(undefined)
      expect(look.names('skins')).toStrictEqual(['Plain', 'Paper', 'Wood', 'Night'])
      expect(look.names('tints')).toStrictEqual([
        'No colour',
        'Red',
        'Orange',
        'Yellow',
        'Green',
        'Turquoise',
        'Blue',
        'Purple',
        'Pink',
      ])
      expect(look.smallest() >= 44).toBe(true)
    })

    await it('sends what is tapped', async () => {
      look.tap('skins', 'Wood')
      look.tap('tints', 'Blue')
      look.tap('tints', 'No colour')
      expect(look.sent).toStrictEqual(['skin wood', 'tint #3584e4', 'tint '])
    })

    await it('marks one of each, and follows an edit from elsewhere', async () => {
      expect([look.chosen('skins'), look.chosen('tints')]).toStrictEqual([['Plain'], ['No colour']])
      look.show({ base: 'night', tint: '#3584e4' })
      expect([look.chosen('skins'), look.chosen('tints')]).toStrictEqual([['Night'], ['Blue']])
    })

    await it('shows what it does not offer for as long as the project has it', async () => {
      look.show({ base: 'of-tomorrow', tint: '#123456' })
      expect([look.chosen('skins'), look.chosen('tints')]).toStrictEqual([['Unknown'], ['Own colour']])
      look.show({ base: 'paper', image: { id: 'sheet', path: 'ui/sheet.png', type: 'image' } })
      expect([look.chosen('skins'), look.chosen('tints')]).toStrictEqual([['Own picture'], ['No colour']])
      look.show({ base: 'paper' })
      expect(look.chosen('skins')).toStrictEqual(['Paper'])
      expect([look.names('skins').length, look.names('tints').length]).toStrictEqual([4, 9])
    })

    await it('offers the corners and edges of an own picture only, and sends what is changed there', async () => {
      const { section, sent } = look
      const visible = () =>
        [section._corner_row, section._edges_row, section._letters_group].map((w) => w.get_visible())
      expect(visible()).toStrictEqual([false, false, false])
      sent.length = 0
      // Light letters on paper, as after painting on the wrong template.
      const image = { id: 'windows', path: 'ui/a.png', type: 'image' as const }
      look.show({ base: 'paper', image, insets: 8, edges: 'stretch', palette: { text: '#ffffff' } })
      expect(visible()).toStrictEqual([true, true, true])
      expect([section._corner_row.get_value(), section._edges_toggle.get_active_name()]).toStrictEqual([8, 'stretch'])
      expect(sent).toStrictEqual([])
      section._corner_row.set_value(7)
      section._edges_toggle.set_active_name('tile')
      section._use_letters_row.activate()
      look.openMore()
      section._save_template_row.activate()
      section._choose_picture_row.activate()
      expect(sent).toStrictEqual(['corner 7', 'edges tile', 'letters dark', 'template', 'picture'])
    })
    look.close()
  })
}
