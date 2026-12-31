import { PICTURES, type Pictures } from './tool.ts'

/** What the program for the assistant was started with. */
export interface StartOptions {
  /** The folder of the game, or its project file. Nothing outside of it is touched. */
  readonly game: string
  readonly pictures: Pictures
  /** Where papers are kept; without it with the other things the app keeps of this game. */
  readonly papers?: string
  /** One call and then the end, instead of a server. */
  readonly call?: { readonly tool: string; readonly input: unknown; readonly out?: string }
  /** The calls in a file, one after the other, and then the end. */
  readonly calls?: { readonly file: string; readonly out?: string }
}

export const USAGE = `Tools for an assistant that draws for a game, without a window.

  pixelrpg-assistant --game <folder> --pictures <none|small|full> [--papers <folder>]
      Speaks MCP on the standard streams. Whoever writes this line allows it to change that game.
      --pictures: whether the model can look at pictures. The text is complete without them.

  pixelrpg-assistant --game <folder> --pictures <…> call <tool> '<json>' [--out <file>]
      One call; pictures go to <file>-1.png, <file>-2.png.

  pixelrpg-assistant --game <folder> --pictures <…> calls <calls.json> [--out <file>]
      The calls of a file, one after the other: [{"draw": {…}}, {"keep_picture": {…}}]. The first that is refused
      ends it. The pictures of call 3 go to <file>-3-1.png, <file>-3-2.png.`

/** Reads the line, or says what is wrong with it. */
export function startOptions(args: readonly string[]): StartOptions | string {
  const known: Record<string, string> = {}
  const words: string[] = []
  for (let i = 0; i < args.length; i++) {
    const name = args[i]
    if (!name.startsWith('--')) words.push(name)
    else if (!['--game', '--pictures', '--papers', '--out'].includes(name)) return `There is no option ${name}.`
    else if (args[i + 1] === undefined) return `${name} needs a value.`
    else known[name.slice(2)] = args[++i]
  }
  const { game, papers, out } = known
  const pictures = PICTURES.find((one) => one === known.pictures)
  if (!game) return 'Say which game: --game <folder>.'
  if (!pictures) return `Say whether the model can look at pictures: --pictures ${PICTURES.join('|')}.`
  const options = { game, pictures, ...(papers ? { papers } : {}) }
  if (words.length === 0) return options
  const [verb, tool, json = '{}'] = words
  if (verb === 'calls' && tool && words.length === 2)
    return { ...options, calls: { file: tool, ...(out ? { out } : {}) } }
  if (verb !== 'call' || !tool || words.length > 3) return `"${words.join(' ')}" is not understood.`
  try {
    return { ...options, call: { tool, input: JSON.parse(json), ...(out ? { out } : {}) } }
  } catch (error) {
    return `The call is no JSON: ${error instanceof Error ? error.message : error}`
  }
}
