#!/usr/bin/env node
/**
 * Serve the built page of `apps/game-browser` with one project folder beside
 * it, at `game/`: `node scripts/serve-game.mjs <project folder> [port]`.
 */
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PAGE = join(ROOT, 'apps/game-browser/dist')

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
}

/** The file a request asks for, `null` when it leads out of the page and the project. */
function fileFor(path, folder, page) {
  const inGame = path.startsWith('/game/')
  const base = inGame ? folder : page
  const file = normalize(join(base, inGame ? path.slice('/game/'.length) : path === '/' ? 'index.html' : path))
  return file.startsWith(base + sep) ? file : null
}

/**
 * @param folder a folder with a `game-project.json`
 * @param built the page to serve, when it is not the one in `apps/game-browser/dist`
 * @returns `url`, the paths asked for in vain so far in `missing`, `hold` a path
 *   unanswered until what it returns is called, with `false` for a file that is not there,
 *   `cut` the network or, with `false`, join it again, and `close`
 */
export async function serveGame(folder, port = 0, built = PAGE) {
  const project = resolve(folder)
  if (!existsSync(join(project, 'game-project.json'))) throw new Error(`No game-project.json in ${project}`)
  if (!existsSync(join(built, 'main.js'))) throw new Error('Build first: gjsify workspace @pixelrpg/game-browser build')
  const missing = []
  const held = new Map()
  let isCut = false
  const server = createServer(async (request, response) => {
    if (isCut) return request.destroy()
    let path = null
    try {
      path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
    } catch {
      // Not a path at all: answered like a file that is not there.
    }
    if ((await held.get(path)) === false) return response.writeHead(404).end()
    const file = path && fileFor(path, project, built)
    if (!file || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
      missing.push(path ?? request.url)
      return response.writeHead(404).end()
    }
    response.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    })
    createReadStream(file).pipe(response)
  })
  await new Promise((done, failed) => server.once('error', failed).listen(port, '127.0.0.1', done))
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    missing,
    hold(path) {
      let release
      held.set(path, new Promise((done) => (release = done)))
      return (isThere = true) => {
        held.delete(path)
        release(isThere)
      }
    },
    cut(off = true) {
      isCut = off
    },
    close() {
      server.closeAllConnections()
      server.close()
    },
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // `npm run` and `gjsify run` change the directory; the folder is meant from where the person stands.
  const from = process.env.INIT_CWD ?? process.cwd()
  const folder = process.argv[2] ? resolve(from, process.argv[2]) : join(ROOT, 'games/zelda-like')
  // Always the same port: the saves belong to the address.
  const { url } = await serveGame(folder, Number(process.argv[3] ?? 8080))
  console.log(`${folder}\n→ ${url}  (Ctrl+C ends it)`)
}
