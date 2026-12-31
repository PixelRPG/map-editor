import { describe, expect, it } from '@gjsify/unit'

import { startOptions } from './start-options.ts'

export default async () => {
  await describe('the options of the assistant', async () => {
    await it('serve a game', async () => {
      expect(startOptions(['--game', 'g', '--pictures', 'none'])).toStrictEqual({ game: 'g', pictures: 'none' })
      expect(startOptions(['--papers', 'p', '--pictures', 'full', '--game', 'g'])).toStrictEqual({
        game: 'g',
        pictures: 'full',
        papers: 'p',
      })
    })

    await it('do one call', async () => {
      const line = ['--game', 'g', '--pictures', 'small', 'call', 'draw', '{"paper":"a"}', '--out', 'x']
      expect(startOptions(line)).toStrictEqual({
        game: 'g',
        pictures: 'small',
        call: { tool: 'draw', input: { paper: 'a' }, out: 'x' },
      })
    })

    await it('do the calls of a file', async () => {
      const line = ['--game', 'g', '--pictures', 'none', 'calls', 'hat.json']
      expect(startOptions([...line, '--out', 'x'])).toStrictEqual({
        ...{ game: 'g', pictures: 'none' },
        calls: { file: 'hat.json', out: 'x' },
      })
      expect(startOptions([...line, '{}'])).toBe('"calls hat.json {}" is not understood.')
      expect(startOptions(line.slice(0, -1))).toBe('"calls" is not understood.')
    })

    await it('say what is missing or not understood', async () => {
      expect(startOptions([])).toBe('Say which game: --game <folder>.')
      expect(startOptions(['--game', 'g'])).toBe(
        'Say whether the model can look at pictures: --pictures none|small|full.',
      )
      expect(startOptions(['--gmae', 'g'])).toBe('There is no option --gmae.')
      expect(startOptions(['--game'])).toBe('--game needs a value.')
      const line = ['--game', 'g', '--pictures', 'none']
      expect(startOptions([...line, 'cal', 'draw'])).toBe('"cal draw" is not understood.')
      expect(String(startOptions([...line, 'call', 'draw', '{'])).startsWith('The call is no JSON')).toBe(true)
    })
  })
}
