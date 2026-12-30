/**
 * Two small networks with a cable between them, for two devices that lose each
 * other: Linux only, with `ip`, `nsenter` and `unshare`. Without root it takes a
 * user namespace; a container has to have the rights NET_ADMIN and SYS_ADMIN.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { readlinkSync } from 'node:fs'
import { wait } from './wire.mjs'

const IN_OWN_NETWORK = 'PIXELRPG_OWN_NETWORK'
export const HOME = '10.99.0.1'
const NEIGHBOUR = '10.99.0.2'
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

/** The other network. `through` goes before a program that is to run in it; `cut` takes its end of the cable down. */
export async function layCable() {
  const ip = (...words) => execFileSync('ip', words, { stdio: ['ignore', 'ignore', 'inherit'] })
  // It ends with us, however we end, and the network with it.
  const holder = spawn('unshare', ['-n', 'cat'], { stdio: ['pipe', 'ignore', 'inherit'] })
  const end = Date.now() + START_MS
  while (networkOf(holder.pid) === networkOf('self')) {
    if (Date.now() > end || holder.exitCode !== null) throw new Error('There is no second network')
    await wait(20)
  }
  const through = ['nsenter', '-t', String(holder.pid), '-n']
  const there = (...words) =>
    execFileSync(through[0], [...through.slice(1), 'ip', ...words], { stdio: ['ignore', 'ignore', 'inherit'] })
  ip('link', 'set', 'lo', 'up')
  ip('link', 'add', 'home', 'type', 'veth', 'peer', 'name', 'away')
  ip('link', 'set', 'away', 'netns', String(holder.pid))
  ip('addr', 'add', `${HOME}/24`, 'dev', 'home')
  ip('link', 'set', 'home', 'up')
  there('link', 'set', 'lo', 'up')
  there('addr', 'add', `${NEIGHBOUR}/24`, 'dev', 'away')
  there('link', 'set', 'away', 'up')
  return {
    through,
    cut: () => there('link', 'set', 'away', 'down'),
    mend: () => there('link', 'set', 'away', 'up'),
    close: () => holder.stdin.end(),
  }
}
