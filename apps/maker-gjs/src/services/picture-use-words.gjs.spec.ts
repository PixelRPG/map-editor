import { describe, expect, it } from '@gjsify/unit'

import { useWords } from './picture-use-words.ts'

export default async () => {
  await describe('the words for where a picture is seen', async () => {
    const nowhere = { maps: 0, times: 0, things: 0, items: 0 }

    await it('are the maps and how often, and once needs no number', async () => {
      expect(useWords({ ...nowhere, maps: 2, times: 38, things: 1 })).toBe('On 2 maps, 38 times')
      expect(useWords({ ...nowhere, maps: 1, times: 1 })).toBe('On 1 map')
      expect(useWords({ maps: 1, times: 3, things: 1, items: 1 })).toBe('On 1 map, 3 times · For 1 item')
    })

    await it('are what has it where it is on no map', async () => {
      expect(useWords({ ...nowhere, things: 1, items: 2 })).toBe('For 1 thing · For 2 items')
      expect(useWords(nowhere)).toBe('Not in use yet')
    })
  })
}
