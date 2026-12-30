#!/usr/bin/env node
/**
 * Lays the page for whoever plays along from a browser into `dist/guest-page`
 * of `apps/game-browser`, as an app serves it (`packages/home-line`): only what
 * that page asks for, and packed where that makes it smaller. Packing it while
 * somebody plays would cost the leader pictures.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const DIST = join(dirname(fileURLToPath(import.meta.url)), '../apps/game-browser/dist')
const OUT = join(DIST, 'guest-page')
/** Sounds and pictures are packed already. */
const PACKS = /\.(html|js|svg|ttf|txt)$/

const below = (folder) =>
  readdirSync(join(DIST, folder), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? below(join(folder, entry.name)) : [join(folder, entry.name)],
  )

rmSync(OUT, { recursive: true, force: true })
const files = [['guest.html', 'index.html'], 'guest.js', 'favicon.svg', ...below('fonts'), ...below('assets')]
let size = 0
for (const file of files) {
  const [from, to] = Array.isArray(file) ? file : [file, file]
  if (to.endsWith('.md')) continue
  const content = readFileSync(join(DIST, from))
  const packed = PACKS.test(to) ? gzipSync(content, { level: 9 }) : content
  const at = join(OUT, PACKS.test(to) ? `${to}.gz` : to)
  mkdirSync(dirname(at), { recursive: true })
  writeFileSync(at, packed)
  size += packed.length
}
console.log(`the page for a browser: ${files.length} files, ${Math.round(size / 1024)} KB`)
