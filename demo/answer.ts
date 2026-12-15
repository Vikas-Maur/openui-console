import { BROKEN_OFF } from '../api/_stream'

export const brokenOff = 'The model stopped before finishing. Try again.'

/**
 * The OpenUI Lang in an /api/generate response, line by line, without code
 * fences. Throws `brokenOff` when the model stopped mid-answer or the stream
 * failed. `complete` gets the whole program once it has all arrived.
 */
export async function* modelText(body: ReadableStream<Uint8Array>, complete: (all: string) => void) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  const fence = /^\s*```/
  let pending = '',
    all = ''
  try {
    for (;;) {
      const { value, done } = await reader.read().catch(() => {
        throw new Error(brokenOff)
      })
      if (done) break
      pending += decoder.decode(value, { stream: true })
      const cut = pending.lastIndexOf('\n') + 1
      if (!cut) continue
      const parts = pending.slice(0, cut).split('\n')
      // The endpoint's last line when the model stopped mid-answer.
      if (parts.some((line) => line.trim() === BROKEN_OFF)) throw new Error(brokenOff)
      const lines = parts.filter((line) => !fence.test(line)).join('\n')
      pending = pending.slice(cut)
      all += lines
      if (lines) yield lines
    }
    if (pending.trim() === BROKEN_OFF) throw new Error(brokenOff)
    if (pending && !fence.test(pending)) {
      all += pending
      yield pending
    }
    // Only a complete answer is the model's program.
    complete(all.trim())
  } finally {
    reader.cancel().catch(() => {})
  }
}
