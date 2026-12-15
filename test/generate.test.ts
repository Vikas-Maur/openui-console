import { afterEach, expect, it, vi } from 'vitest'
import { POST } from '../api/generate'
import { BROKEN_OFF } from '../api/_stream'

const post = (body: unknown) =>
  POST(new Request('http://local/api/generate', { method: 'POST', body: JSON.stringify(body) }))
const sse = (...texts: string[]) =>
  new Response(
    texts
      .map(
        (text) =>
          `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\r\n\r\n`,
      )
      .join(''),
    { status: 200 },
  )

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('explains a missing key and rejects bad requests without calling the model', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  vi.stubEnv('GEMINI_API_KEY', '')
  expect((await post({ prompt: 'hi' })).status).toBe(501)
  vi.stubEnv('GEMINI_API_KEY', 'test-key')
  expect((await post({})).status).toBe(400)
  expect((await post({ prompt: 'x'.repeat(2001) })).status).toBe(400)
  expect(fetch).not.toHaveBeenCalled()
})

it('streams model text as plain OpenUI Lang and keeps the key on the server', async () => {
  vi.stubEnv('GEMINI_API_KEY', 'test-key')
  vi.stubEnv('GEMINI_MODEL', '')
  const fetch = vi.fn(async () => sse('root = Stack([t])\n', 't = TextContent("Hi")'))
  vi.stubGlobal('fetch', fetch)
  const response = await post({ prompt: 'Say hi', previous: 'root = Stack([])' })
  expect(await response.text()).toBe('root = Stack([t])\nt = TextContent("Hi")')
  expect(response.headers.get('x-model')).toBe('gemini-3.1-flash-lite')
  const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
  expect(url).toContain('gemini-3.1-flash-lite:streamGenerateContent?alt=sse')
  expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key')
  const body = JSON.parse(String(init.body))
  expect(body.systemInstruction.parts[0].text).toContain('openui-lang')
  expect(body.contents[0].parts[0].text).toContain('Current program:\nroot = Stack([])')
})

it('falls back to the default model once when the chosen one is busy', async () => {
  vi.stubEnv('GEMINI_API_KEY', 'test-key')
  vi.stubEnv('GEMINI_MODEL', 'gemini-pro-latest')
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('busy', { status: 503 }))
    .mockResolvedValueOnce(sse('root = Stack([])'))
  vi.stubGlobal('fetch', fetch)
  const response = await post({ prompt: 'Anything' })
  expect(await response.text()).toBe('root = Stack([])')
  expect(response.headers.get('x-model')).toBe('gemini-3.1-flash-lite')
  expect(fetch).toHaveBeenCalledTimes(2)
  // Still busy after its retries: say so.
  fetch.mockReset().mockResolvedValue(new Response('limit', { status: 429 }))
  vi.stubEnv('GEMINI_MODEL', '')
  expect((await post({ prompt: 'Anything' })).status).toBe(429)
}, 20000)

it('asks once more when the model fails before its first word, and breaks off after it', async () => {
  vi.stubEnv('GEMINI_API_KEY', 'test-key')
  vi.stubEnv('GEMINI_MODEL', '')
  const busy = `data: ${JSON.stringify({ error: { code: 503, message: 'high demand' } })}\r\n\r\n`
  const failing = (...texts: string[]) =>
    new Response(
      texts
        .map(
          (text) =>
            `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\r\n\r\n`,
        )
        .join('') + busy,
      { status: 200 },
    )
  const fetch = vi.fn().mockResolvedValueOnce(failing()).mockResolvedValueOnce(sse('root = Stack([])'))
  vi.stubGlobal('fetch', fetch)
  expect(await (await post({ prompt: 'Anything' })).text()).toBe('root = Stack([])')
  expect(fetch).toHaveBeenCalledTimes(2)
  // Once text has gone out, a retry would repeat it. The answer ends with a
  // line that says it broke off, since hosts end an errored stream cleanly.
  fetch.mockReset().mockResolvedValue(failing('root = Stack([\n'))
  expect(await (await post({ prompt: 'Anything' })).text()).toBe(
    'root = Stack([\n\n' + BROKEN_OFF + '\n',
  )
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('stops reading the model as soon as the page cancels', async () => {
  vi.stubEnv('GEMINI_API_KEY', 'test-key')
  vi.stubEnv('GEMINI_MODEL', '')
  const cancel = vi.fn()
  const event = `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'root = Stack([])\n' }] } }] })}\r\n\r\n`
  // A model that sends one event and then keeps the stream open.
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => controller.enqueue(new TextEncoder().encode(event)),
    cancel,
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(body, { status: 200 })),
  )
  const reader = (await post({ prompt: 'Anything' })).body!.getReader()
  expect(new TextDecoder().decode((await reader.read()).value)).toBe('root = Stack([])\n')
  const next = reader.read()
  await reader.cancel()
  await vi.waitFor(() => expect(cancel).toHaveBeenCalled())
  expect((await next).done).toBe(true)
})

it('asks the default model again when it turns a request away under load', async () => {
  vi.stubEnv('GEMINI_API_KEY', 'test-key')
  vi.stubEnv('GEMINI_MODEL', '')
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('busy', { status: 503 }))
    .mockResolvedValueOnce(new Response('busy', { status: 429 }))
    .mockResolvedValueOnce(sse('root = Stack([])'))
  vi.stubGlobal('fetch', fetch)
  const response = await post({ prompt: 'Anything' })
  expect(await response.text()).toBe('root = Stack([])')
  expect(fetch).toHaveBeenCalledTimes(3)
  // Each retry asks the next model.
  const urls = fetch.mock.calls.map(([url]) => String(url).match(/models\/([\w.-]+):/)![1])
  expect(urls).toEqual(['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'])
  // It gives up after two more tries.
  fetch.mockReset().mockResolvedValue(new Response('busy', { status: 503 }))
  expect((await post({ prompt: 'Anything' })).status).toBe(502)
  expect(fetch).toHaveBeenCalledTimes(3)
}, 20000)
