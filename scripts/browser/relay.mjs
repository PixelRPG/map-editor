/** A relay of our own on this machine, for devices that find each other in a test, and what is bundled for it. */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')

export const freePort = () =>
  new Promise((done, failed) => {
    const server = createServer()
    server.once('error', failed).listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => done(port))
    })
  })

/** Puts a file of the workspace into one that `app` can run. */
export function bundle(source, app, outfile) {
  return new Promise((done, failed) => {
    // Its launcher takes GJS where there is one, and the bundler of the lockfile runs in Node only.
    const cli = join(ROOT, 'node_modules/@gjsify/cli/lib/index.js')
    const globals = app === 'gjs' ? ['--globals', 'auto,dom'] : []
    const child = spawn(process.execPath, [cli, 'build', source, '--app', app, '--outfile', outfile, ...globals], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let said = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (said += chunk))
    child.once('error', failed)
    child.once('close', (code) => (code === 0 ? done(outfile) : failed(new Error(`${source}:\n${said}`))))
  })
}

/** `options` are those of `hostDevices` and `joinDevice`; `bundle` puts a file of the workspace beside the relay. */
export async function openRelay() {
  const folder = mkdtempSync(join(tmpdir(), 'pixelrpg-line-'))
  const clear = () => rmSync(folder, { recursive: true, force: true })
  try {
    const file = await bundle('apps/signalling-server/src/server.ts', 'node', join(folder, 'relay.mjs'))
    const { startServer } = await import(pathToFileURL(file))
    const port = await freePort()
    const handle = await startServer({ host: '127.0.0.1', port, log: process.env.RELAY_LOG ?? 'quiet' })
    return {
      // No ICE servers: nobody outside of this machine is asked for anything.
      options: { relayUrl: `ws://127.0.0.1:${port}`, session: 'play', iceServers: [] },
      bundle: (source, app, name) => bundle(source, app, join(folder, name)),
      close() {
        void handle.close()
        clear()
      },
    }
  } catch (error) {
    clear()
    throw error
  }
}
