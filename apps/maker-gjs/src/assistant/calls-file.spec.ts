import { describe, expect, it } from '@gjsify/unit'

import { callsIn, type FileCall, makeCalls } from './calls-file.ts'

const TOOLS = ['draw', 'keep_picture', 'build']
const read = (value: unknown) => callsIn(JSON.stringify(value), TOOLS)

/** What is told when these calls are made and the tool in `refused` says no. */
async function told(tools: string[], refused?: string) {
  const [lines, made]: [string[], FileCall[]] = [[], []]
  const isDone = await makeCalls(
    tools.map((tool) => ({ tool, input: {} })),
    async (call) => {
      made.push(call)
      return { text: `did ${call.tool}`, isRefused: call.tool === refused }
    },
    (title, { text }) => lines.push(...[title, text].filter(Boolean)),
  )
  return { isDone, lines, made: made.length }
}

export default async () => {
  await describe('calls from a file', async () => {
    await it('are read in their order', async () => {
      expect(read([{ draw: { paper: 'hat' } }, { build: { undo: 'b1' } }])).toStrictEqual([
        { tool: 'draw', input: { paper: 'hat' } },
        { tool: 'build', input: { undo: 'b1' } },
      ])
    })

    await it('say what is wrong with the file before any of them is made', async () => {
      expect(String(callsIn('[{', TOOLS))).toContain('The file is no JSON: ')
      for (const wrong of [{}, [], 'draw']) expect(String(read(wrong))).toContain('The file has to be a list of calls')
      for (const wrong of [['draw', {}], { draw: {}, build: {} }, {}, null, 3]) {
        expect(String(read([{ draw: {} }, wrong]))).toContain('Call 2 has to be one tool with its fields')
      }
      expect(read([{ paint: {} }])).toBe('Call 1 is of "paint". There are: draw, keep_picture, build.')
    })

    await it('are made one after the other, each with its answer', async () => {
      expect(await told(['draw', 'build'])).toStrictEqual({
        ...{ isDone: true, made: 2 },
        lines: ['== 1 of 2: draw', 'did draw', '== 2 of 2: build', 'did build'],
      })
    })

    await it('end at the first that is refused, and say what was made and what was not', async () => {
      const { isDone, lines, made } = await told(['draw', 'keep_picture', 'build', 'draw'], 'keep_picture')
      expect([isDone, made]).toStrictEqual([false, 2])
      expect(lines.at(-1)).toBe('Call 2 was refused: 1 before it was made and stays; 2 behind it were not made.')
      expect((await told(['draw'], 'draw')).lines.at(-1)).toBe('Call 1 was refused.')
    })
  })
}
