// Calls Monid (https://monid.ai), a pay-per-call gateway to public data.
// Credits are guarded three ways: every call carries a `maxCost` that Monid
// enforces, this instance makes only a few paid calls a minute, and identical
// calls share one result for five minutes. Set MONID_API_KEY on the server.
import { tools, type Row, type ToolCall } from './_tools.js'

const API = 'https://api.monid.ai/v1'

export const limits = {
  /** Reuse a result for identical calls this long. */
  cacheMs: 5 * 60_000,
  cacheSize: 100,
  /** Paid calls this instance may start per minute and per hour. */
  perMinute: 6,
  perHour: 60,
  /** Gap between polls of an asynchronous run. */
  pollMs: 800,
}

export class MonidError extends Error {}

export interface ToolResult {
  rows: Row[]
}

const cache = new Map<string, { at: number; result: Promise<ToolResult> }>()
let started: number[] = []

/** Forget cached results and the rate window. For tests. */
export function resetMonid() {
  cache.clear()
  started = []
}

function allow(now: number) {
  started = started.filter((at) => now - at < 3600_000)
  const lastMinute = started.filter((at) => now - at < 60_000).length
  if (lastMinute >= limits.perMinute || started.length >= limits.perHour) return false
  started.push(now)
  return true
}

/**
 * Runs one tool, or returns the rows of an identical recent call. A run is
 * not tied to the request that started it, so a cancelled request still
 * fills the cache for the next one instead of wasting the call.
 */
export function runTool(call: ToolCall, key: string): Promise<ToolResult> {
  const id = call.tool + ' ' + JSON.stringify(call.args)
  const now = Date.now()
  const hit = cache.get(id)
  if (hit && now - hit.at < limits.cacheMs) return hit.result
  if (!allow(now))
    return Promise.reject(
      new MonidError('The live demo is taking a short break to save credits. Try again in a minute.'),
    )
  const result = fetchRows(call, key)
  cache.set(id, { at: now, result })
  // Failures are never cached.
  result.catch(() => cache.delete(id))
  while (cache.size > limits.cacheSize) cache.delete(cache.keys().next().value!)
  return result
}

async function fetchRows(call: ToolCall, key: string): Promise<ToolResult> {
  const spec = tools[call.tool]
  const deadline = AbortSignal.timeout(spec.timeoutMs)
  const request = async (path: string, init?: RequestInit) => {
    const response = await fetch(API + path, {
      ...init,
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      signal: deadline,
    }).catch(() => {
      throw new MonidError(
        deadline.aborted
          ? 'Monid took too long to answer. Try again shortly.'
          : 'Monid could not be reached.',
      )
    })
    const run = await response.json().catch(() => null)
    return { status: response.status, run }
  }
  let { status, run } = await request('/run', {
    method: 'POST',
    body: JSON.stringify({
      provider: spec.provider,
      endpoint: spec.endpoint,
      input: spec.input(call.args),
      maxCost: spec.maxCost,
      tag: 'openui-console',
    }),
  })
  // Asynchronous runs answer 202. Poll until the run is done.
  while (status === 202 || ['READY', 'RUNNING', 'STOPPING'].includes(run?.status)) {
    if (typeof run?.runId !== 'string') break
    await new Promise((resolve) => setTimeout(resolve, limits.pollMs))
    ;({ status, run } = await request('/runs/' + encodeURIComponent(run.runId)))
  }
  const provider = run?.providerResponse?.httpStatus
  if (status === 402) throw new MonidError('The Monid balance is too low for live data right now.')
  if (status === 401 || status === 403) throw new MonidError('Monid did not accept the API key.')
  if (run?.errorCode === 'MAX_COST_EXCEEDED')
    throw new MonidError('This lookup costs more than the demo allows per call.')
  if (run?.status === 'BLOCKED')
    throw new MonidError('A Monid budget or the wallet balance stopped this call.')
  if (status === 429 || provider === 429)
    throw new MonidError('The data source is rate limited. Try again in a minute.')
  if (status === 408 || run?.status === 'TIMED_OUT')
    throw new MonidError('Monid took too long to answer. Try again shortly.')
  if (status === 404 || provider === 404)
    throw new MonidError('The data source found nothing for that. Check the name and try again.')
  if (status >= 400 || provider >= 400 || run?.status !== 'COMPLETED')
    throw new MonidError('Monid could not fetch this data. Try again shortly.')
  return { rows: spec.rows(run.output, call.args) }
}
