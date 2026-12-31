#!/usr/bin/env node
/**
 * Installed-app guard.
 *
 * The app ran from a checkout every day and had never once been run as people
 * get it, so nobody noticed that the Flatpak packed the TypeScript sources
 * instead of the program, had no starter games, forgot every setting and could
 * not reach the network. A checkout hides all of that: there the files are in
 * the workspace and nothing is forbidden.
 *
 * This guard looks at what `gjsify run build` of the maker laid ready to be
 * packed (`dist/app/`) and at the package settings, and fails (exit 1) when
 *  - the settings name another program than the one that was built,
 *  - something the app reads at run time does not lie beside the program,
 *  - a native library the program imports is neither in the GNOME runtime nor
 *    packed,
 *  - pages of the storybook are in the program,
 *  - a permission the code needs is missing, or one is asked for that has no
 *    reason written down here.
 *
 * Needs a built maker. A real Flatpak build would first fetch the GNOME runtime
 * and SDK, 3.6 GB installed, in every run.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BUILTIN_SOUND_ASSET_DIR, builtinSoundFiles } from '../packages/engine/src/services/builtin-sounds.ts'

const MAKER = join(dirname(fileURLToPath(import.meta.url)), '../apps/maker-gjs')
const { ship } = JSON.parse(readFileSync(join(MAKER, 'package.json'), 'utf8')).gjsify
const payload = join(MAKER, 'dist/app')
const problems = []

/** Every permission with the reason why people are asked for it. */
const PERMISSIONS = {
  '--device=dri': 'draws maps with OpenGL',
  '--share=ipc': 'X11 needs it for its pictures',
  '--share=network': 'sharing a game: the host is reached over the network',
  '--socket=fallback-x11': 'a window without Wayland',
  '--socket=wayland': 'a window',
  '--socket=pulseaudio': 'sounds and music of a game, and the microphone for a sound of one’s own',
  '--filesystem=home': 'games lie in a folder that somebody picks, as several files',
  '--system-talk-name=org.freedesktop.Avahi': 'finding games nearby (system-avahi.ts)',
}
const asked = ship.flatpak?.finishArgs ?? []
for (const permission of Object.keys(PERMISSIONS)) {
  if (!asked.includes(permission)) problems.push(`permission ${permission} is missing: ${PERMISSIONS[permission]}`)
}
for (const permission of asked) {
  if (!(permission in PERMISSIONS))
    problems.push(`permission ${permission} has no reason in scripts/check-installed-app.mjs`)
}

const program = resolve(MAKER, ship.bundle ?? '')
if (dirname(program) !== payload || !existsSync(program)) {
  problems.push(`gjsify.ship.bundle is ${ship.bundle}, which is no program in dist/app/ (is the maker built?)`)
} else {
  const beside = [
    'org.pixelrpg.maker.data.gresource',
    'games/starter-packs.json',
    'games/blank-starter/game-project.json',
    'games/harvest/game-project.json',
    'guest-page/index.html.gz',
    'guest-page/guest.js.gz',
    ...builtinSoundFiles().map((file) => `engine/${BUILTIN_SOUND_ASSET_DIR}/${file}`),
  ]
  for (const file of beside) {
    if (!existsSync(join(payload, file)) || statSync(join(payload, file)).size === 0) {
      problems.push(`dist/app/${file} is missing: the app looks for it beside the program (src/app-files.ts)`)
    }
  }
  // The icons are in the resource, those of packages/gjs as well.
  const resource = join(payload, 'org.pixelrpg.maker.data.gresource')
  const packedIcons = existsSync(resource) ? readFileSync(resource) : Buffer.alloc(0)
  for (const folder of ['data/icons/scalable/actions', '../../packages/gjs/data/icons']) {
    for (const icon of readdirSync(join(MAKER, folder))) {
      if (!packedIcons.includes(icon)) problems.push(`the resource beside the program does not hold ${icon}`)
    }
  }
  // A game in here goes to everybody, with its pictures and their licences.
  const shipped = new Set(beside.filter((file) => file.startsWith('games/')).map((file) => file.split('/')[1]))
  const games = existsSync(join(payload, 'games')) ? readdirSync(join(payload, 'games')) : []
  for (const name of games.filter((name) => !shipped.has(name))) {
    problems.push(`dist/app/games/${name} is not on the list of what ships (scripts/check-installed-app.mjs)`)
  }
  const list = join(payload, 'games/starter-packs.json')
  const { packs } = existsSync(list) ? JSON.parse(readFileSync(list, 'utf8')) : { packs: [] }
  for (const { spriteSet } of packs) {
    if (!existsSync(join(payload, 'games', spriteSet))) problems.push(`dist/app/games/${spriteSet} is missing`)
  }

  // gjsify's own libraries come from npm, so no runtime has them.
  const packed = (ship.bundledTypelibs?.['linux-x64'] ?? []).flatMap((dir) =>
    existsSync(join(MAKER, dir)) ? readdirSync(join(MAKER, dir)) : [],
  )
  const code = readFileSync(program, 'utf8')
  const imported = code.matchAll(/gi:\/\/(Gwebgl|Gjsify\w+)/g)
  for (const name of new Set([...imported].map((match) => match[1]))) {
    if (!packed.some((file) => file.startsWith(`${name}-`) && file.endsWith('.typelib'))) {
      problems.push(`the program imports ${name}, and no directory in gjsify.ship.bundledTypelibs has it`)
    }
  }

  // A barrel that exports them is enough to take them along.
  const stories = [...code.matchAll(/GTypeName:\s*[`'"](Story\w*|\w+Story)[`'"]/g)].map((match) => match[1])
  if (stories.length > 0) problems.push(`the program holds pages of the storybook: ${stories.join(', ')}`)
}

if (problems.length > 0) {
  console.error(`The installed app would not work:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
  process.exit(1)
}
console.log(`check-installed-app: ${asked.length} permissions, dist/app/ complete`)
