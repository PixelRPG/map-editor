/**
 * Small networks with a cable to the one at home, for devices that lose each
 * other: Linux only, with `ip`, `nsenter` and `unshare`. Without root it takes a
 * user namespace; a container has to have the rights NET_ADMIN and SYS_ADMIN.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { readlinkSync } from 'node:fs'
import { createServer } from 'node:net'
import { wait } from './wire.mjs'

const IN_OWN_NETWORK = 'PIXELRPG_OWN_NETWORK'
export const HOME = '10.99.0.1'
const START_MS = 5000

/** Runs this script again in a network of its own, and ends with it. Goes on where it is in one already. */
export function moveOut() {
  if (process.env[IN_OWN_NETWORK]) return
  const rights = process.getuid() === 0 ? '-n' : '-rn'
  const { status, error } = spawnSync('unshare', [rights, process.execPath, ...process.argv.slice(1)], {
    stdio: 'inherit',
    env: { ...process.env, [IN_OWN_NETWORK]: '1' },
  })
  if (error) console.error(`no network of our own: ${error.message}`)
  process.exit(status ?? 1)
}

const networkOf = (pid) => readlinkSync(`/proc/${pid}/ns/net`)

const ipIn = (through) => {
  const [program, ...words] = [...through, 'ip']
  return (...more) => execFileSync(program, [...words, ...more], { stdio: ['ignore', 'ignore', 'inherit'] })
}

/** The network at home, where we are ourselves at {@link HOME}. Each cable leads to another small network, for one device. */
export function openHome() {
  const here = ipIn([])
  here('link', 'set', 'lo', 'up')
  here('link', 'add', 'home', 'type', 'bridge')
  here('addr', 'add', `${HOME}/24`, 'dev', 'home')
  here('link', 'set', 'home', 'up')
  let cables = 0
  return { layCable: () => layCable(here, ++cables) }
}

/** `through` goes before a program that is to run at its far end; `cut` takes that end down. */
async function layCable(here, number) {
  // It ends with us, however we end, and the network with it.
  const holder = spawn('unshare', ['-n', 'cat'], { stdio: ['pipe', 'ignore', 'inherit'] })
  const end = Date.now() + START_MS
  while (networkOf(holder.pid) === networkOf('self')) {
    if (Date.now() > end || holder.exitCode !== null) throw new Error('There is no second network')
    await wait(20)
  }
  const through = ['nsenter', '-t', String(holder.pid), '-n']
  const there = ipIn(through)
  const [near, far] = [`home${number}`, `away${number}`]
  here('link', 'add', near, 'type', 'veth', 'peer', 'name', far)
  here('link', 'set', far, 'netns', String(holder.pid))
  here('link', 'set', near, 'master', 'home')
  here('link', 'set', near, 'up')
  there('link', 'set', 'lo', 'up')
  there('addr', 'add', `10.99.0.${number + 1}/24`, 'dev', far)
  there('link', 'set', far, 'up')
  return {
    through,
    cut: () => there('link', 'set', far, 'down'),
    mend: () => there('link', 'set', far, 'up'),
    close: () => holder.stdin.end(),
  }
}

/** A browser that is ended breaks its line off, and that is no fault: whoever reads the log would take it for one. */
const HAND_ON = `const there = require('node:net').connect(Number(process.argv[1]), '127.0.0.1')
there.on('error', ({ code, message }) => code === 'ECONNRESET' || console.error(message))
process.stdin.pipe(there).pipe(process.stdout)
there.on('close', () => process.exit())`

/** Whatever connects to this port here gets to the one behind `through`, also while that cable is cut. */
export async function reachPort(through, port) {
  const [program, ...words] = [...through, process.execPath, '-e', HAND_ON, String(port)]
  const server = createServer((socket) => {
    const { stdin, stdout } = spawn(program, words, { stdio: ['pipe', 'pipe', 'inherit'] })
    for (const end of [socket, stdin, stdout]) end.on('error', () => {})
    socket.pipe(stdin)
    stdout.pipe(socket)
  })
  // Not what keeps us alive.
  server.unref()
  await new Promise((done, failed) => server.once('error', failed).listen(port, '127.0.0.1', done))
}
