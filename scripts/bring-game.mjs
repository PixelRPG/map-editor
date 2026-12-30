#!/usr/bin/env node
/**
 * Two GJS processes in one network: one has a game, the other one knocks, is
 * let in, gets the whole game over a real line and finds it again the next
 * time. It has to be the same game there, and a No has to stay a No. A device
 * whose GStreamer lacks a part has to say so at once, and bother nobody.
 *
 * `node scripts/bring-game.mjs [<game-project.json>] [--slow]`, needs nothing built.
 * Says how long it took and how much memory both needed. `--slow` puts 2 Mbit/s,
 * 20 ms there and back and one lost packet in a hundred between the two, in a
 * network of their own (`unshare`, `tc`, Linux only, without root).
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs'
import { networkInterfaces, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { openGjs } from './browser/gjs.mjs'
import { bundle } from './browser/relay.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { slow: { type: 'boolean' } } })
const project = resolve(positionals[0] ?? fileURLToPath(new URL('../games/harvest/game-project.json', import.meta.url)))
const IN_OWN_NETWORK = 'PIXELRPG_OWN_NETWORK'
const OWN_ADDRESS = '10.99.0.1'

if (values.slow && !process.env[IN_OWN_NETWORK]) {
  const network = [
    'ip link set lo up',
    // The two would not take the loopback address for a way to each other.
    `ip link add home type dummy && ip addr add ${OWN_ADDRESS}/24 dev home && ip link set home up`,
    'tc qdisc add dev lo root netem rate 2mbit delay 10ms loss 1%',
    'exec "$@"',
  ].join(' && ')
  const args = ['-rn', 'sh', '-c', network, 'sh', process.execPath, ...process.argv.slice(1)]
  const { status, error } = spawnSync('unshare', args, {
    stdio: 'inherit',
    env: { ...process.env, [IN_OWN_NETWORK]: '1' },
  })
  if (error) console.error(`no network of our own: ${error.message}`)
  process.exit(status ?? 1)
}

function check(is, what) {
  if (!is) throw new Error(what)
}

const mb = ({ now, most }) => `${now.toFixed(0)} MB (at most ${most.toFixed(0)})`
const address = process.env[IN_OWN_NETWORK]
  ? OWN_ADDRESS
  : (Object.values(networkInterfaces())
      .flat()
      .find(({ family, internal }) => family === 'IPv4' && !internal)?.address ?? '127.0.0.1')

/** The plugins of this machine but for one, as on a system where its package is not installed. */
function withoutNice(nice) {
  const plugins = join(folder, 'plugins')
  mkdirSync(plugins)
  for (const name of readdirSync(dirname(nice))) {
    if (name !== basename(nice)) symlinkSync(join(dirname(nice), name), join(plugins, name))
  }
  return { GST_PLUGIN_SYSTEM_PATH_1_0: plugins, GST_REGISTRY_1_0: join(folder, 'registry') }
}

const folder = mkdtempSync(join(tmpdir(), 'pixelrpg-bring-'))
const devices = []
try {
  const peer = await bundle('scripts/browser/game-peer.mjs', 'gjs', join(folder, 'peer.mjs'))
  const open = async (env) => {
    const device = await openGjs(peer, env)
    devices.push(device)
    return device
  }
  const [host, guest, strict] = await Promise.all([open(), open(), open()])
  const say = (value) => JSON.stringify(value)
  const { code, port } = await host.evaluate(`device.host(${say(project)}, ${say(address)}, true)`)
  const cache = join(folder, 'played')
  const fetch = (from = { code, port }) => `(${say(from.code)}, ${say(address)}, ${from.port}, ${say(cache)})`
  const before = await host.evaluate('device.memory()')

  const first = await guest.evaluate(`device.fetch${fetch()}`)
  check(first.waited, 'the guest never heard that somebody is asked')
  check(first.files === undefined || first.files.leftOut.length === 0, `left out: ${first.files?.leftOut}`)
  check((await guest.evaluate(`device.markOf(${say(first.project)})`)) === first.mark, 'it is another game there')
  const after = await host.evaluate('device.memory()')
  const again = await guest.evaluate(`device.fetch${fetch()}`)
  check(again.mark === first.mark && again.files === undefined, 'the second time it was not found')
  check(say(await host.evaluate('device.names')) === say(['Fox', 'Fox']), 'nobody was asked, or about somebody else')

  const refused = await strict.evaluate(`device.host(${say(project)}, ${say(address)}, false)`)
  const problem = await guest.evaluate(`device.problem${fetch(refused)}`)
  check(problem === 'turned-away', `the No was heard as ${problem}`)

  const lacking = await open(withoutNice(await host.evaluate('device.nicePlugin()')))
  const sharing = await lacking.evaluate('device.sharing()')
  check(sharing?.problem === 'unsupported' && sharing.cause.includes('nice'), `without nice: ${say(sharing)}`)
  const knocking = await lacking.evaluate(`device.problem${fetch()}`)
  check(knocking === 'unsupported', `without nice the guest heard ${knocking}`)
  const leading = await lacking.evaluate(
    `device.host(${say(project)}, ${say(address)}, true).catch((error) => error.problem)`,
  )
  check(leading === 'unsupported', `without nice the host heard ${say(leading)}`)
  check((await host.evaluate('device.names.length')) === 2, 'somebody was asked about a device that cannot come in')

  const ms = (value) => `${value.toFixed(0)} ms`
  console.log(`${values.slow ? '2 Mbit/s, 1 % lost' : 'this machine'}, from the knock on:`)
  console.log(
    `  first time: in after ${ms(first.inMs)}, playing after ${ms(first.readyMs)}, whole after ${ms(first.wholeMs)}`,
  )
  console.log(`  next time:  in after ${ms(again.inMs)}, playing after ${ms(again.readyMs)}`)
  console.log(`  packed at the host in ${ms(await host.evaluate('device.packMs'))}`)
  console.log(`  memory of the host:  ${mb(before)} with the game open, ${mb(after)} after giving it away`)
  console.log(`  memory of the guest: ${mb(first.memoryIn)} when let in, ${mb(first.memoryWhole)} with the whole game`)
  console.log('✓ the same game on both devices')
} catch (error) {
  console.error(`✗ ${error.stack ?? error}`)
  process.exitCode = 1
} finally {
  await Promise.all(devices.map((device) => device.close()))
  rmSync(folder, { recursive: true, force: true })
}
