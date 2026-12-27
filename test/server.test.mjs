import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import '../src/model.js'
import '../src/demo.js'

const serverFile = fileURLToPath(new URL('../server.mjs', import.meta.url))
const sample = globalThis.ledgerInitialData

async function start(t, args, env = process.env) {
  const slot = createServer().listen(0, '127.0.0.1')
  await once(slot, 'listening')
  const port = slot.address().port
  await new Promise(resolve => slot.close(resolve))
  const child = spawn(process.execPath, [serverFile, '--port', String(port), ...args], { env })
  const closed = once(child, 'close')
  t.after(async () => {
    child.kill('SIGTERM')
    await closed
  })
  const launch = await Promise.race([
    once(child.stdout, 'data').then(([data]) => data.toString()),
    closed.then(([code]) => { throw new Error('Server exited during startup: ' + code) })
  ])
  assert.match(launch, /学习记事簿已启动/)
  return 'http://127.0.0.1:' + port
}

function post(origin, body, headers = {}) {
  return fetch(origin + '/api/analyze', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...headers }, body
  })
}

test('offline server offers the demo and only the declared routes', async t => {
  const origin = await start(t, [])
  const home = await fetch(origin + '/')
  assert.equal(home.status, 200)
  assert.match(await home.text(), /学习记事簿/)
  const navigationHeaders = { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Dest': 'document' }
  assert.equal((await fetch(origin + '/', { headers: navigationHeaders })).status, 200)
  assert.equal((await fetch(origin + '/src/demo.js', { headers: navigationHeaders })).status, 403)
  const demo = await fetch(origin + '/src/demo.js')
  assert.equal(demo.headers.get('cross-origin-resource-policy'), 'same-origin')
  const script = await demo.text()
  assert.match(script, /DEMO-1/)
  assert.doesNotMatch(script, /ledgerCodexEndpoint/)
  assert.equal((await fetch(origin + '/private/backup.json')).status, 404)
  assert.equal((await fetch(origin + '/src/demo.js', { headers: { Origin: 'https://example.test' } })).status, 403)
  assert.equal((await post(origin, '{}')).status, 404)
})

test('local seed is supplied to the journal page and validated', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'study-journal-seed-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const seed = structuredClone(sample)
  seed.records[0].title = '虚构的本机备份示例'
  const backup = join(directory, 'backup.json')
  await writeFile(backup, JSON.stringify(seed))
  const origin = await start(t, ['--data', backup])
  assert.equal((await fetch(origin + '/src/demo.js')).status, 403)
  assert.equal((await fetch(origin + '/src/demo.js', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403)
  const loaded = await fetch(origin + '/src/demo.js', { headers: { 'Sec-Fetch-Site': 'same-origin' } })
  assert.equal(loaded.status, 200)
  assert.equal(loaded.headers.get('cache-control'), 'no-store')
  assert.match(await loaded.text(), /虚构的本机备份示例/)
})

test('opt-in review sends bounded journal context to the read-only CLI', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'study-journal-codex-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const mock = '#!' + process.execPath + '\n' + String.raw`
const assert = require('node:assert/strict')
const { readFileSync, writeFileSync } = require('node:fs')
const args = process.argv.slice(2)
for (const option of ['read-only', 'never', '--ephemeral', '--no-read-memories', '--no-subagents', '--ignore-user-config', 'shell_tool', 'unified_exec', 'disabled', 'plugins', 'hooks']) assert(args.includes(option))
assert.equal(process.env.JOURNAL_TEST_SECRET, undefined)
const input = readFileSync(0, 'utf8')
assert.match(input, /DEMO-1/)
assert.match(input, /DEMO-3/)
assert.doesNotMatch(input, /SPOOFED REQUEST HEADER/)
writeFileSync(args[args.indexOf('--output-last-message') + 1], '这是虚构的复盘结果。')
`
  await writeFile(join(directory, 'codex'), mock, { mode: 0o700 })
  const env = { ...process.env, PATH: directory + delimiter + process.env.PATH, JOURNAL_TEST_SECRET: 'example' }
  const origin = await start(t, ['--codex'], env)
  assert.match(await (await fetch(origin + '/src/demo.js')).text(), /ledgerCodexEndpoint/)
  assert.equal((await post(origin, '{}', { Origin: 'https://example.test' })).status, 403)
  assert.equal((await fetch(origin + '/api/analyze', { method: 'POST', body: '{}' })).status, 403)
  assert.equal((await post(origin, '{}', { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await post(origin, '{')).status, 400)
  assert.equal((await post(origin, 'x'.repeat(33 * 1024))).status, 413)
  const prompt = 'SPOOFED REQUEST HEADER\n' + globalThis.Ledger.promptFor(sample.records, sample.records[2])
  const response = await post(origin, JSON.stringify({ prompt }))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { analysis: '这是虚构的复盘结果。' })
})
