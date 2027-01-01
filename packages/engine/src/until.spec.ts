import { describe, expect, it } from '@gjsify/unit'

import { until, watched } from './until.test-data.ts'

export default async () => {
  await describe('a reading that is watched', async () => {
    await it('is answered once whoever asked has what they asked for, and what they asked for after it', async () => {
      const answers: (() => void)[] = []
      const read = watched((word: string) => new Promise<string>((answer) => answers.push(() => answer(`${word}!`))))
      expect(read.isAnswered()).toBe(false)
      const got: string[] = []
      const asking = (async () => {
        got.push(await read('one'))
        got.push(await read('two'))
      })()
      expect(read.isAnswered()).toBe(false)
      answers[0]()
      await until(() => answers.length === 2)
      expect(read.isAnswered()).toBe(false)
      answers[1]()
      await until(read.isAnswered)
      expect(got).toStrictEqual(['one!', 'two!'])
      await asking
    })

    await it('is answered also when it fails', async () => {
      const read = watched(() => Promise.reject(new Error('gone')))
      const said = read().catch((error: Error) => error.message)
      await until(read.isAnswered)
      expect(await said).toBe('gone')
    })
  })
}
