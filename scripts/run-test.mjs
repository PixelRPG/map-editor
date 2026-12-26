#!/usr/bin/env node
/**
 * `gjsify test` with the time limit every suite of the workspace has
 * (`RUN_LIMIT`), for a package whose suite is one process. Those that run in
 * parts have `run-test-parts.mjs`. Arguments go on to `gjsify test`.
 */
import { spawn } from 'node:child_process'
import { claim } from './one-run.mjs'
import { RUN_LIMIT } from './test-parts.mjs'

claim(['dist/test-bundles'])
const child = spawn('gjsify', ['test', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, ...RUN_LIMIT },
})
child.on('error', (error) => {
  console.error(`✗ ${error.message}`)
  process.exitCode = 1
})
child.on('close', (code) => {
  process.exitCode = code ?? 1
})
