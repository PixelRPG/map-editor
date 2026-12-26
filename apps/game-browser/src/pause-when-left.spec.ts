import { describe, expect, it } from '@gjsify/unit'
import { pageLeaving, pauseWhenLeft } from './pause-when-left.ts'

function left() {
  const done: string[] = []
  const heard: Record<string, () => void> = {}
  const listens = {
    addEventListener(type: string, act: () => void) {
      heard[type] = act
    },
  }
  const page = { ...listens, hidden: false }
  const engine = { pauseRun: () => done.push('pause') > 0, saveOnLeaving: () => void done.push('save') }
  pauseWhenLeft(engine, listens as unknown as Window, page as unknown as Document)
  return { done, heard, listens, page }
}

export default async () => {
  await describe('a page the player leaves', async () => {
    await it('goes when it says so, hidden or not, until it is back', async () => {
      const { heard, listens, page } = left()
      const leaves = pageLeaving(listens as unknown as Window, page as unknown as Document)
      const said = [leaves()]
      heard.pagehide()
      said.push(leaves())
      heard.pageshow()
      said.push(leaves())
      page.hidden = true
      expect([...said, leaves()]).toStrictEqual([false, true, false, true])
    })

    await it('saves before it pauses, and not for another window in front', async () => {
      const { done, heard, page } = left()
      heard.visibilitychange()
      heard.blur()
      expect(done.splice(0)).toStrictEqual(['pause'])
      page.hidden = true
      heard.visibilitychange()
      heard.pagehide()
      expect(done).toStrictEqual(['save', 'pause', 'save'])
    })
  })
}
