#!/usr/bin/env node
/**
 * Run a `@gjsify/unit` bundle built for the browser in a headless Chrome and
 * exit with its verdict: `node scripts/test-in-browser.mjs <bundle.mjs>`.
 *
 * Chrome gets a profile of its own that is removed afterwards, so nothing a
 * suite stores meets a real one. `CHROME` names the program when it is not
 * `google-chrome`.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { endWithUs } from './browser/wire.mjs'

const TIMEOUT_MS = 60_000
const PAGE = `<!doctype html><meta charset="utf-8"><title>tests</title>
<script>
const report = (body) => fetch('/done', { method: 'POST', body: JSON.stringify(body) })
addEventListener('error', (event) => report({ crash: event.message }))
addEventListener('unhandledrejection', (event) => report({ crash: String(event.reason) }))
const timer = setInterval(() => {
  if (!document.documentElement.dataset.testsDone) return
  clearInterval(timer)
  report(globalThis.__gjsify_test_results)
}, 50)
</script><script type="module" src="/bundle.mjs"></script>`

const bundle = readFileSync(process.argv[2])
const profile = mkdtempSync(join(tmpdir(), 'pixelrpg-chrome-'))

let stop = () => {}
const result = await new Promise((resolve) => {
  const server = createServer(async (request, response) => {
    if (request.method === 'POST') {
      let body = ''
      for await (const chunk of request) body += chunk
      response.end()
      return resolve(JSON.parse(body))
    }
    if (request.url === '/bundle.mjs') return response.setHeader('content-type', 'text/javascript').end(bundle)
    if (request.url === '/') return response.setHeader('content-type', 'text/html').end(PAGE)
    response.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1', () => {
    const flags = ['--headless=new', '--no-first-run', '--disable-gpu', `--user-data-dir=${profile}`]
    const chrome = spawn(
      process.env.CHROME ?? 'google-chrome',
      [...flags, `http://127.0.0.1:${server.address().port}/`],
      {
        stdio: 'ignore',
      },
    )
    if (chrome.pid) endWithUs(chrome, profile)
    chrome.on('error', (error) => resolve({ crash: `Chrome did not start: ${error.message}` }))
    chrome.on('exit', () => {
      server.close()
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    })
    const timer = setTimeout(() => resolve({ crash: `no result after ${TIMEOUT_MS} ms` }), TIMEOUT_MS)
    stop = () => {
      clearTimeout(timer)
      server.closeAllConnections()
      chrome.kill()
    }
  })
})
stop()

if (result.crash) console.error(`✖ ${result.crash}`)
for (const { suite, test, message } of result.errors ?? []) console.error(`✖ ${suite} › ${test}\n  ${message}`)
console.log(`${result.passed ?? 0} passed, ${result.failed ?? '?'} failed, ${result.assertions ?? 0} assertions`)
// No test at all is no success.
process.exitCode = result.crash || result.failed || !result.passed ? 1 : 0
