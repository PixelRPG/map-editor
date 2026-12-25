import { describe, expect, it } from '@gjsify/unit'
import { quietWhenHidden } from './quiet-when-hidden.ts'

function page(state: AudioContextState) {
  const asked: string[] = []
  let turned = () => {}
  const tab = { hidden: false, addEventListener: (_: string, heard: () => void) => (turned = heard) }
  const ask = (what: string) => async () => void asked.push(what)
  quietWhenHidden(tab as unknown as Document, () => ({ state, suspend: ask('suspend'), resume: ask('resume') }))
  const turn = (hidden: boolean) => {
    tab.hidden = hidden
    turned()
  }
  return { asked, turn }
}

export default async () => {
  await describe('the sound of a page nobody sees', async () => {
    await it('stops, and goes on when the page is back', async () => {
      const { asked, turn } = page('running')
      turn(true)
      expect(asked).toStrictEqual(['suspend'])
      turn(false)
      expect(asked).toStrictEqual(['suspend', 'resume'])
    })

    await it('is not woken by coming back when it never began', async () => {
      const { asked, turn } = page('suspended')
      turn(true)
      turn(false)
      expect(asked).toStrictEqual([])
    })
  })
}
