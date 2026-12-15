// Vercel Function: POST { prompt, previous? } and get OpenUI Lang streamed back
// as plain text. The key stays on the server. Set GEMINI_API_KEY, and
// optionally GEMINI_MODEL. The default answers in about two seconds. If the
// chosen model is busy, the request falls back to the default once.
//
// Requests for live data, such as "my GitHub PRs" or "weather in Tokyo", first
// fetch real rows through Monid (see _tools.ts), and the model draws only
// those. Set MONID_API_KEY, and MONID_GITHUB_USER for whose PRs "my PRs" are.
import { MonidError, runTool } from './_monid.js'
import { systemPrompt } from './_prompt.js'
import { BROKEN_OFF } from './_stream.js'
import { dataPrompt, matchTool, noticeProgram, tools, type Row } from './_tools.js'

const MAX_PROMPT = 2000
const MAX_PREVIOUS = 24000
// Under load a model turns requests away or stops mid-answer. In tests on
// 2026-12-15, gemini-3.5-flash-lite failed almost every request while
// gemini-3.1-flash-lite answered in about 3 seconds, so it goes first and the
// other one is the fallback.
const DEFAULT_MODEL = 'gemini-3.1-flash-lite'
const FALLBACK_MODEL = 'gemini-3.5-flash-lite'
/** Waits before asking again. Each retry takes the next model in turn. */
export const RETRY_MS = [1000, 2500]

export async function POST(request: Request): Promise<Response> {
  const key = process.env.GEMINI_API_KEY
  if (!key) return text(501, 'Live generation is not configured. Set GEMINI_API_KEY.')
  let body: { prompt?: unknown; previous?: unknown; fix?: unknown }
  try {
    body = await request.json()
  } catch {
    return text(400, 'Send JSON: { "prompt": "…" }')
  }
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : ''
  const previous = typeof body.previous === 'string' ? body.previous : ''
  // The Console sends a program's errors back to fix. That asks for no data.
  const fix = body.fix === true && !!previous
  if (!prompt || prompt.length > MAX_PROMPT || previous.length > MAX_PREVIOUS)
    return text(400, `Send a prompt of 1–${MAX_PROMPT} characters.`)

  let ask = prompt,
    data = ''
  const tool = fix ? undefined : matchTool(prompt, process.env.MONID_GITHUB_USER?.trim())
  if (tool) {
    const spec = tools[tool.tool]
    // Live data that cannot be fetched gets a short notice, not a made-up answer.
    const notice = (message: string, variant?: 'info') =>
      new Response(noticeProgram(spec.title(tool.args), message, variant), {
        headers: { ...plain, 'cache-control': 'no-store', 'x-data': 'unavailable' },
      })
    const monid = process.env.MONID_API_KEY?.trim()
    if (!monid) return notice('Live data is not configured on this server. Set MONID_API_KEY.')
    if (tool.tool === 'github-prs' && !tool.args.user)
      return notice('Say whose pull requests to show, for example “PRs by octocat”.')
    let rows: Row[]
    try {
      rows = (await runTool(tool, monid)).rows
    } catch (error) {
      return notice(error instanceof MonidError ? error.message : 'Monid could not fetch this data.')
    }
    if (!rows.length) return notice('Monid found no public data for this request.', 'info')
    ask = dataPrompt(tool, rows, prompt)
    data = `monid ${spec.provider}${spec.endpoint}`
  }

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
                  text: fix
                    ? `Current program:\n${previous}\n\n${prompt}`
                    : previous
                      ? `Current program:\n${previous}\n\n${data ? ask : 'Request: ' + prompt}\n\nReturn the complete updated program.`
                      : ask,
                },
              ],
            },
          ],
          generationConfig: { temperature: 0.4, maxOutputTokens: 6000 },
        }),
      },
    ).catch(() => undefined)
  const busy = (response?: Response) => !response || response.status === 429 || response.status >= 500
  // The chosen model, then the default and the fallback, in turn.
  const models = [...new Set([process.env.GEMINI_MODEL || DEFAULT_MODEL, DEFAULT_MODEL, FALLBACK_MODEL])]
  let attempt = 0
  const next = () => models[++attempt % models.length]
  let model = models[0]
  let upstream = await call(model)
  for (const wait of RETRY_MS) {
    if (!busy(upstream) || request.signal.aborted) break
    await upstream?.body?.cancel().catch(() => {})
    await new Promise((resolve) => setTimeout(resolve, wait))
    upstream = await call((model = next()))
  }
  if (!upstream?.ok || !upstream.body) {
    const status = upstream?.status === 429 ? 429 : 502
    return text(
      status,
      status === 429 ? 'The model is busy. Try again shortly.' : 'The model request failed.',
    )
  }

  // Server-sent events in, plain OpenUI Lang out. Gemini reports a failure,
  // such as a 503 when it is busy, as an error event inside the 200 stream.
  // Before the first word, ask once more. After it, a retry would repeat the
  // answer, so end it with BROKEN_OFF and the page says it broke off.
  const encoder = new TextEncoder()
  let source = open(upstream.body),
    sent = false,
    retried = false,
    cancelled = false
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        try {
          const { value, done } = await source.texts.next()
          if (cancelled) return
          if (done) return controller.close()
          sent = true
          return controller.enqueue(encoder.encode(value))
        } catch (error) {
          if (cancelled) return
          if (!sent && !retried && !request.signal.aborted) {
            retried = true
            await new Promise((resolve) => setTimeout(resolve, 800))
            const again = cancelled ? undefined : await call((model = next()))
            if (cancelled) return void again?.body?.cancel().catch(() => {})
            if (again?.ok && again.body) {
              source = open(again.body)
              continue
            }
          }
          // Say the answer broke off. Hosts end an errored stream cleanly.
          console.warn('Model stream failed:', String(error))
          controller.enqueue(encoder.encode((sent ? '\n' : '') + BROKEN_OFF + '\n'))
          return controller.close()
        }
      }
    },
    // Stop reading Gemini at once, even mid-read.
    cancel: () => {
      cancelled = true
      return source.reader.cancel().catch(() => {})
    },
  })
  return new Response(stream, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-model': model,
      ...(data ? { 'x-data': data } : {}),
    },
  })
}

/** A Gemini event stream: its reader, to cancel, and its text. */
function open(body: NonNullable<Response['body']>) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader()
  return { reader, texts: texts(reader) }
}
/** The text of a Gemini event stream. Throws on an error event. */
async function* texts(reader: ReadableStreamDefaultReader<string>) {
  let buffer = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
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
        let parsed: {
          error?: { message?: string }
          candidates?: { content?: { parts?: { text?: unknown; thought?: boolean }[] } }[]
        }
        try {
          parsed = JSON.parse(data)
        } catch {
          continue
        }
        if (parsed.error) {
          // Pass on what came before the failure, then fail.
          if (out) yield out
          throw new Error(parsed.error.message || 'The model stopped.')
        }
        for (const part of parsed.candidates?.[0]?.content?.parts ?? [])
          if (typeof part.text === 'string' && !part.thought) out += part.text
      }
      if (out) yield out
    }
  } finally {
    reader.cancel().catch(() => {})
  }
}

const plain = { 'content-type': 'text/plain; charset=utf-8' }
const text = (status: number, message: string) => new Response(message, { status, headers: plain })
