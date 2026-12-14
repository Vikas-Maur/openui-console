import { afterEach, expect, it, vi } from 'vitest'
import { POST } from '../api/generate'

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
  expect(response.headers.get('x-model')).toBe('gemini-3.5-flash-lite')
  const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
  expect(url).toContain('gemini-3.5-flash-lite:streamGenerateContent?alt=sse')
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
  expect(response.headers.get('x-model')).toBe('gemini-3.5-flash-lite')
  expect(fetch).toHaveBeenCalledTimes(2)
  fetch.mockResolvedValueOnce(new Response('limit', { status: 429 }))
  vi.stubEnv('GEMINI_MODEL', '')
  expect((await post({ prompt: 'Anything' })).status).toBe(429)
})
