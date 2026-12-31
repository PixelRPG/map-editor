// The maker for an assistant: its tools without a window. See `USAGE` and
// `docs/concepts/assistant-tools.md`.

import system from 'system'
import GLib from '@girs/glib-2.0'
import { pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'

import { serveTools } from './assistant/mcp-server.ts'
import { Papers } from './assistant/papers.ts'
import { startOptions, type StartOptions, USAGE } from './assistant/start-options.ts'
import { callTool } from './assistant/tool-list.ts'
import { Workbench } from './assistant/workbench.ts'
import { writeBinaryFile } from './services/file-io.ts'
import { KeptGames } from './services/kept-games.ts'
import { loadProjectAsAtlas } from './services/project-loader.ts'
import { ProjectStore } from './services/project-store.ts'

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
  const project = await loadProjectAsAtlas(path)
  if (!project.resource.data) throw new Error(`The game at ${path} cannot be read.`)
  const store = new ProjectStore()
  store.setProject(project)
  const kept = () => {
    const folder = new KeptGames().claim(path)
    return folder && GLib.build_filenamev([folder, 'papers'])
  }
  return new Workbench(store, new Papers(papers ? () => GLib.canonicalize_filename(papers, null) : kept), pictures)
}

async function oneCall(bench: Workbench, { tool, input, out }: NonNullable<StartOptions['call']>): Promise<number> {
  const { text, pictures = [], isRefused } = await callTool(bench, tool, input)
  print(text)
  if (!out) return isRefused ? 1 : 0
  pictures.forEach((picture, i) => {
    const file = `${GLib.canonicalize_filename(out, null)}-${i + 1}.png`
    const png = pngOf(textureOf(picture))
    print(png && writeBinaryFile(file, png) ? `Picture: ${file}` : `The picture ${file} could not be written.`)
  })
  return isRefused ? 1 : 0
}

async function main(): Promise<void> {
  const options = startOptions(system.programArgs)
  if (typeof options === 'string') throw new Error(`${options}\n\n${USAGE}`)
  const bench = await openedBench(options)
  if (!options.call) return serveTools(bench, __PACKAGE_VERSION__, () => loop.quit())
  status = await oneCall(bench, options.call)
  loop.quit()
}

main().catch((error: unknown) => {
  printerr(error instanceof Error ? error.message : String(error))
  status = 2
  loop.quit()
})
loop.run()
system.exit(status)
