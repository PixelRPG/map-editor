import type { Answer } from './tool.ts'

/** One call of a tool, as it stands in a file. */
export interface FileCall {
  readonly tool: string
  readonly input: unknown
}

const SHAPE = 'a list of calls, as [{"draw": {"paper": "hat"}}, {"keep_picture": {"paper": "hat", "name": "Hat"}}]'

/** The calls in the text of a file, or what is wrong with it. The file is read as a whole before the first is made. */
export function callsIn(text: string, tools: readonly string[]): readonly FileCall[] | string {
  let list: unknown
  try {
    list = JSON.parse(text)
  } catch (error) {
    return `The file is no JSON: ${error instanceof Error ? error.message : error}`
  }
  if (!Array.isArray(list) || list.length === 0) return `The file has to be ${SHAPE}.`
  const calls: FileCall[] = []
  for (const [i, one] of list.entries()) {
    const named: [string, unknown][] = typeof one === 'object' && one !== null ? Object.entries(one) : []
    const [[tool, input] = ['', null], ...others] = named
    if (Array.isArray(one) || named.length !== 1 || others.length > 0) {
      return `Call ${i + 1} has to be one tool with its fields: the file is ${SHAPE}.`
    }
    if (!tools.includes(tool)) return `Call ${i + 1} is of "${tool}". There are: ${tools.join(', ')}.`
    calls.push({ tool, input })
  }
  return calls
}

type Answered = Answer & { readonly isRefused: boolean }

/**
 * Makes the calls one after the other and hands on each answer. The first that
 * is refused ends it, for those behind it count on it; what was done before stays,
 * each with its own way back. Answers whether all were made.
 */
export async function makeCalls(
  calls: readonly FileCall[],
  make: (call: FileCall) => Promise<Answered>,
  tell: (title: string, answer: Answered, number: number) => void,
): Promise<boolean> {
  for (const [i, call] of calls.entries()) {
    const answer = await make(call)
    tell(`== ${i + 1} of ${calls.length}: ${call.tool}`, answer, i + 1)
    if (!answer.isRefused) continue
    const left = calls.length - i - 1
    const before = i > 0 ? `${i} before it ${i === 1 ? 'was' : 'were'} made and ${i === 1 ? 'stays' : 'stay'}` : ''
    const after = left > 0 ? `${left} behind it ${left === 1 ? 'was' : 'were'} not made` : ''
    const rest = [before, after].filter(Boolean).join('; ')
    tell(`Call ${i + 1} was refused${rest ? `: ${rest}` : ''}.`, { text: '', isRefused: true }, i + 1)
    return false
  }
  return true
}
