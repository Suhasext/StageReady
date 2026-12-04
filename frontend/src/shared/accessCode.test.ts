// Tests for the demo access code store. fetch is replaced by a fake, so there is no network.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, describe, it } from 'node:test'

type FakeCall = { url: string; header: string | null }

const realFetch = globalThis.fetch
let calls: FakeCall[] = []
let counter = 0

/** A fresh copy of the module each time, because it keeps its state in module variables. */
const load = async () => (await import(`./accessCode.ts?copy=${counter++}`)) as typeof import('./accessCode.ts')

function fakeBackend(opts: { required: boolean; code?: string; unreachable?: boolean }) {
  calls = []
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const header = new Headers(init?.headers).get('x-demo-code')
    calls.push({ url, header })
    if (opts.unreachable) throw new TypeError('network down')
    if (url === '/api/health') return Response.json({ status: 'ok', accessCodeRequired: opts.required })
    if (url === '/api/preflight') {
      if (header === opts.code) return Response.json({ backend: true })
      return Response.json({ error: { code: header ? 'access_code_invalid' : 'access_code_required', message: 'That access code was not accepted.' } }, { status: 401 })
    }
    return new Response('not found', { status: 404 })
  }) as typeof fetch
}

afterEach(() => {
  globalThis.fetch = realFetch
})

describe('access code store', () => {
  it('lets an action through without asking when the backend needs no code (local development)', async () => {
    fakeBackend({ required: false })
    const store = await load()
    assert.equal(await store.ensureAccessCode(), true)
    assert.equal(store.isAccessDialogOpen(), false)
    assert.deepEqual(store.accessHeaders(), {})
    assert.deepEqual(
      calls.map((c) => c.url),
      ['/api/health'],
    )
  })

  it('asks once, rejects a wrong code, accepts the right one and then sends it as a header', async () => {
    fakeBackend({ required: true, code: 'demo-9f3k' })
    const store = await load()
    const pending = store.ensureAccessCode()
    await new Promise((r) => setTimeout(r, 0))
    assert.equal(store.isAccessDialogOpen(), true)

    const wrong = await store.submitAccessCode('nope')
    assert.equal(wrong.ok, false)
    assert.equal(store.isAccessDialogOpen(), true)
    assert.deepEqual(store.accessHeaders(), {})

    const blank = await store.submitAccessCode('   ')
    assert.equal(blank.ok, false)

    const right = await store.submitAccessCode('  demo-9f3k ')
    assert.equal(right.ok, true)
    assert.equal(await pending, true)
    assert.equal(store.isAccessDialogOpen(), false)
    assert.deepEqual(store.accessHeaders(), { 'x-demo-code': 'demo-9f3k' })

    // A second credit-spending action does not ask again and makes no request.
    const before = calls.length
    assert.equal(await store.ensureAccessCode(), true)
    assert.equal(calls.length, before)
  })

  it('checks a typed code against /api/preflight, which spends no credits', async () => {
    fakeBackend({ required: true, code: 'abc' })
    const store = await load()
    const pending = store.ensureAccessCode()
    await new Promise((r) => setTimeout(r, 0))
    await store.submitAccessCode('abc')
    await pending
    const check = calls.find((c) => c.url === '/api/preflight')
    assert.ok(check)
    assert.equal(check.header, 'abc')
    assert.ok(calls.every((c) => c.url === '/api/health' || c.url === '/api/preflight'))
  })

  it('resolves false when the user cancels, and asks again next time', async () => {
    fakeBackend({ required: true, code: 'abc' })
    const store = await load()
    const pending = store.ensureAccessCode()
    await new Promise((r) => setTimeout(r, 0))
    store.cancelAccessCode()
    assert.equal(await pending, false)
    assert.equal(store.isAccessDialogOpen(), false)
    const again = store.ensureAccessCode()
    await new Promise((r) => setTimeout(r, 0))
    assert.equal(store.isAccessDialogOpen(), true)
    store.cancelAccessCode()
    assert.equal(await again, false)
  })

  it('forgets a code the backend stopped accepting', async () => {
    fakeBackend({ required: true, code: 'abc' })
    const store = await load()
    const pending = store.ensureAccessCode()
    await new Promise((r) => setTimeout(r, 0))
    await store.submitAccessCode('abc')
    await pending
    store.forgetAccessCode()
    assert.deepEqual(store.accessHeaders(), {})
  })

  it('lets the action run when the backend cannot be reached, so the action shows its own error', async () => {
    fakeBackend({ required: true, unreachable: true })
    const store = await load()
    assert.equal(await store.ensureAccessCode(), true)
  })
})

describe('access code storage', () => {
  it('never writes the code to storage, a cookie or the URL, and never logs it', () => {
    const source = readFileSync(new URL('./accessCode.ts', import.meta.url), 'utf8')
    assert.doesNotMatch(source, /\.setItem\(/)
    assert.doesNotMatch(source, /document\.cookie/)
    assert.doesNotMatch(source, /location\.(hash|search|href)\s*=/)
    assert.doesNotMatch(source, /history\.(push|replace)State/)
    assert.doesNotMatch(source, /console\./)
  })
})
