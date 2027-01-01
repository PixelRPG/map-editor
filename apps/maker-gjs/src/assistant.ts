// The maker for an assistant: its tools without a window. See `USAGE` and
// `docs/concepts/assistant-tools.md`.

import system from 'system'
import GLib from '@girs/glib-2.0'
import { pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'

import { callsIn, makeCalls } from './assistant/calls-file.ts'
import { Pieces } from './assistant/building/pieces.ts'
import { GameOnDisk } from './assistant/game-on-disk.ts'
import { KeptPictures } from './assistant/keep-for-figure.ts'
import { serveTools } from './assistant/mcp-server.ts'
import { Moments } from './assistant/moments.ts'
import { Papers } from './assistant/papers.ts'
import { KeptProposals } from './assistant/propose.ts'
import { startOptions, type StartOptions, USAGE } from './assistant/start-options.ts'
import type { Answer } from './assistant/tool.ts'
import { callTool, TOOLS } from './assistant/tool-list.ts'
import { Workbench } from './assistant/workbench.ts'
import { writeBinaryFile } from './services/file-io.ts'
import { KeptGames } from './services/kept-games.ts'
import { proposalFolder } from './services/proposals.ts'

declare const __PACKAGE_VERSION__: string

// The standard output is the line to the agent. The engine tells a lot, and all of it goes there.
const quiet = () => {}
Object.assign(console, { log: quiet, info: quiet, debug: quiet, warn: printerr, error: printerr })

const loop = GLib.MainLoop.new(null, false)
let status = 0

async function openedBench({ game, pictures, papers }: StartOptions): Promise<Workbench> {
  const absolute = GLib.canonicalize_filename(game, null)
  const isFile = absolute.endsWith('.json')
  const path = isFile ? absolute : GLib.build_filenamev([absolute, 'game-project.json'])
  if (!GLib.file_test(path, GLib.FileTest.IS_REGULAR)) throw new Error(`There is no game at ${path}.`)
  const onDisk = new GameOnDisk(path)
  await onDisk.refresh()
  const kept = (name: string) => () => {
    const folder = papers ? GLib.canonicalize_filename(papers, null) : new KeptGames().claim(path)
    // Whoever named a folder has the papers in it, and the moments in one of their own.
    return folder && (papers && name === 'papers' ? folder : GLib.build_filenamev([folder, name]))
  }
  const [papersOf, moments, pieces, pictureSteps] = [
    new Papers(kept('papers')),
    new Moments(kept('moments')),
    new Pieces(kept('pieces')),
    new KeptPictures(kept('kept')),
  ]
  // Always beside the game, wherever the papers are: there the app looks for them.
  const proposals = new KeptProposals(() => {
    const folder = new KeptGames().claim(path)
    return folder && proposalFolder(folder)
  })
  return new Workbench(onDisk, papersOf, moments, pieces, pictureSteps, proposals, pictures)
}

async function oneCall(bench: Workbench, { tool, input, out }: NonNullable<StartOptions['call']>): Promise<number> {
  const answer = await callTool(bench, tool, input)
  tell(answer, out)
  return answer.isRefused ? 1 : 0
}

async function callsOfFile(bench: Workbench, { file, out }: NonNullable<StartOptions['calls']>): Promise<number> {
  const text = new TextDecoder().decode(GLib.file_get_contents(GLib.canonicalize_filename(file, null))[1])
  const calls = callsIn(
    text,
    TOOLS.map(({ name }) => name),
  )
  if (typeof calls === 'string') throw new Error(calls)
  const isDone = await makeCalls(
    calls,
    ({ tool, input }) => callTool(bench, tool, input),
    (title, answer, number) => {
      print(title)
      tell(answer, out && `${out}-${number}`)
    },
  )
  return isDone ? 0 : 1
}

/** The words of an answer, and its pictures in files that begin with `out`. */
function tell({ text, pictures = [] }: Answer, out?: string): void {
  if (text) print(text)
  if (!out) return
  pictures.forEach((picture, i) => {
    const file = `${GLib.canonicalize_filename(out, null)}-${i + 1}.png`
    const png = pngOf(textureOf(picture))
    print(png && writeBinaryFile(file, png) ? `Picture: ${file}` : `The picture ${file} could not be written.`)
  })
}

async function main(): Promise<void> {
  const options = startOptions(system.programArgs)
  if (typeof options === 'string') throw new Error(`${options}\n\n${USAGE}`)
  const bench = await openedBench(options)
  if (!options.call && !options.calls) return serveTools(bench, __PACKAGE_VERSION__, () => loop.quit())
  status = options.calls
    ? await callsOfFile(bench, options.calls)
    : options.call
      ? await oneCall(bench, options.call)
      : 0
  loop.quit()
}

main().catch((error: unknown) => {
  printerr(error instanceof Error ? error.message : String(error))
  status = 2
  loop.quit()
})
loop.run()
system.exit(status)
