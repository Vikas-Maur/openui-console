// Vercel Function: POST { prompt, previous? } and get OpenUI Lang streamed back
// as plain text. The key stays on the server. Set GEMINI_API_KEY, and
// optionally GEMINI_MODEL. The default answers in about two seconds. If the
// chosen model is busy, the request falls back to the default once.
import { systemPrompt } from './_prompt.js'

const MAX_PROMPT = 2000
const MAX_PREVIOUS = 24000
const DEFAULT_MODEL = 'gemini-3.5-flash-lite'

export async function POST(request: Request): Promise<Response> {
  const key = process.env.GEMINI_API_KEY
  if (!key) return text(501, 'Live generation is not configured. Set GEMINI_API_KEY.')
  let body: { prompt?: unknown; previous?: unknown }
  try {
    body = await request.json()
  } catch {
    return text(400, 'Send JSON: { "prompt": "…" }')
  }
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : ''
  const previous = typeof body.previous === 'string' ? body.previous : ''
  if (!prompt || prompt.length > MAX_PROMPT || previous.length > MAX_PREVIOUS)
    return text(400, `Send a prompt of 1–${MAX_PROMPT} characters.`)

  const call = (model: string) =>
    fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        signal: request.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: previous
                    ? `Current program:\n${previous}\n\nRequest: ${prompt}\n\nReturn the complete updated program.`
                    : prompt,
                },
              ],
            },
          ],
          generationConfig: { temperature: 0.4, maxOutputTokens: 6000 },
        }),
      },
    ).catch(() => undefined)
  let model = process.env.GEMINI_MODEL || DEFAULT_MODEL
  let upstream = await call(model)
  if (
    model !== DEFAULT_MODEL &&
    !request.signal.aborted &&
    (!upstream || upstream.status === 429 || upstream.status >= 500)
  )
    upstream = await call((model = DEFAULT_MODEL))
  if (!upstream?.ok || !upstream.body) {
    const status = upstream?.status === 429 ? 429 : 502
    return text(
      status,
      status === 429 ? 'The model is busy. Try again shortly.' : 'The model request failed.',
    )
  }

  // Server-sent events in, plain OpenUI Lang out.
  const reader = upstream.body.pipeThrough(new TextDecoderStream()).getReader()
  const encoder = new TextEncoder()
  let buffer = ''
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) return controller.close()
        buffer += value
        const events = buffer.split(/\r?\n\r?\n/)
        buffer = events.pop() ?? ''
        let out = ''
        for (const event of events) {
          const data = event
            .split(/\r?\n/)
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trim())
            .join('')
          if (!data) continue
          try {
            const parts = JSON.parse(data).candidates?.[0]?.content?.parts ?? []
            for (const part of parts)
              if (typeof part.text === 'string' && !part.thought) out += part.text
          } catch {}
        }
        if (out) return controller.enqueue(encoder.encode(out))
      }
    },
    cancel: () => reader.cancel(),
  })
  return new Response(stream, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-model': model,
    },
  })
}

const text = (status: number, message: string) =>
  new Response(message, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })
