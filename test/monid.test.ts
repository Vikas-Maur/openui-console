import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { POST } from '../api/generate'
import { limits, resetMonid } from '../api/_monid'
import { MAX_ROWS, dataPrompt, matchTool, tools } from '../api/_tools'

const post = (body: unknown) =>
  POST(new Request('http://local/api/generate', { method: 'POST', body: JSON.stringify(body) }))
const sse = (text: string) =>
  new Response(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\r\n\r\n`)
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const prs = (count: number) => ({
  found: true,
  data: {
    total: count,
    hasMore: false,
    issues: Array.from({ length: count }, (_, i) => ({
      repo: 'octo/repo' + (i % 3),
      number: i + 1,
      title: 'Fix ' + 'x'.repeat(i === 0 ? 300 : 5),
      state: 'closed',
      draft: false,
      createdUtc: 1765000000 + i * 86400,
      mergedUtc: i % 2 ? 1765100000 + i * 86400 : null,
      comments: i,
      url: `https://github.com/octo/repo${i % 3}/pull/${i + 1}`,
      body: 'a long body that should never reach the model',
      author: 'octocat',
    })),
  },
})

/** Monid and Gemini behind one fetch mock. Monid answers come from `monid`. */
function mock(monid: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const fetch = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input)
    if (url.startsWith('https://api.monid.ai/')) return monid(url, init)
    return sse('root = Card([])')
  })
  vi.stubGlobal('fetch', fetch)
  const calls = (host: string) => fetch.mock.calls.filter(([url]) => String(url).includes(host))
  const geminiText = () =>
    JSON.parse(String(calls('googleapis')[0][1]!.body)).contents[0].parts[0].text as string
  return {
    fetch,
    monidCalls: () => calls('api.monid.ai'),
    geminiCalls: () => calls('googleapis'),
    geminiText,
  }
}

beforeEach(() => {
  resetMonid()
  vi.stubEnv('GEMINI_API_KEY', 'gemini-key')
  vi.stubEnv('GEMINI_MODEL', '')
  vi.stubEnv('MONID_API_KEY', 'monid-key')
  vi.stubEnv('MONID_GITHUB_USER', 'octocat')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it.each([
  ['Show my GitHub pull requests', 'github-prs', { user: 'octocat', state: '' }],
  ['my merged PRs', 'github-prs', { user: 'octocat', state: 'merged' }],
  ['PRs by torvalds', 'github-prs', { user: 'torvalds', state: '' }],
  ["gaearon's open pull requests", 'github-prs', { user: 'gaearon', state: 'open' }],
  ['pull requests from @sindresorhus', 'github-prs', { user: 'sindresorhus', state: '' }],
  ['PRs by bad--name!', 'github-prs', { user: '', state: '' }],
  ['Show the Hacker News front page', 'hacker-news', { feed: 'top' }],
  ['latest show HN posts', 'hacker-news', { feed: 'show' }],
  ['trending rust repos this week', 'trending-repos', { since: 'weekly', language: 'rust' }],
  ['what is trending on GitHub', 'trending-repos', { since: 'daily', language: '' }],
  [
    'Show the top posts on r/programming today',
    'reddit',
    { subreddit: 'programming', timeframe: 'day' },
  ],
  ['r/Rust this week', 'reddit', { subreddit: 'rust', timeframe: 'week' }],
  ['best of /r/webdev of all time', 'reddit', { subreddit: 'webdev', timeframe: 'all' }],
  ['crypto prices', 'crypto', { coins: '', currency: 'usd' }],
  ['bitcoin vs ethereum in eur', 'crypto', { coins: 'bitcoin,ethereum', currency: 'eur' }],
  ['weather in New York this week', 'weather', { place: 'New York' }],
  ["What's the weather like in Paris?", 'weather', { place: 'Paris' }],
  ['Tokyo weather', 'weather', { place: 'Tokyo' }],
  ['show me the weather', 'weather', { place: 'London' }],
])('routes "%s" to %s', (prompt, tool, args) => {
  expect(matchTool(prompt, 'octocat')).toEqual({ tool, args })
})

it.each([
  'Why does Jupiter have so many moons?',
  'Show me a site traffic dashboard',
  'Build a sales forecast dashboard',
  'compare laptops',
  'a radar chart and a table',
  'press release checklist',
  'avalanche safety tips',
])('leaves "%s" to the model alone', (prompt) => {
  expect(matchTool(prompt, 'octocat')).toBeUndefined()
})

it('trims rows to the useful fields, at most 30, with clipped text and dates', () => {
  const rows = tools['github-prs'].rows(prs(45), {})
  expect(rows).toHaveLength(MAX_ROWS)
  expect(Object.keys(rows[0])).toEqual([
    'repo',
    'number',
    'title',
    'state',
    'created',
    'merged',
    'comments',
    'url',
  ])
  expect(String(rows[0].title).length).toBeLessThanOrEqual(90)
  expect(rows[0]).toMatchObject({ state: 'closed', created: '2025-12-06', merged: '' })
  expect(rows[1]).toMatchObject({ state: 'merged', merged: '2025-12-08' })
  expect(JSON.stringify(rows)).not.toContain('long body')
  // Odd shapes give no rows instead of throwing.
  for (const spec of Object.values(tools)) {
    expect(spec.rows(null, {})).toEqual([])
    expect(spec.rows({ rows: 'nope', data: { issues: [1, null] } }, {})).toEqual([])
  }
})

it('keeps Reddit posts to the useful fields and leaves out adult ones', () => {
  const post = (i: number, nsfw = false) => ({
    title: 'Post ' + i,
    score: 100 - i,
    numComments: i,
    author: 'user' + i,
    url: i % 2 ? 'https://example.com/a' : 'https://www.reddit.com/r/x/comments/1',
    nsfw,
    selftext: 'long text',
  })
  const rows = tools.reddit.rows({ data: { posts: [post(1), post(2, true), post(3), post(4)] } }, {})
  expect(rows.map((row) => row.title)).toEqual(['Post 1', 'Post 3', 'Post 4'])
  expect(rows[0]).toEqual({
    rank: 1,
    title: 'Post 1',
    score: 99,
    comments: 1,
    by: 'user1',
    site: 'example.com',
  })
  expect(rows[2].site).toBe('reddit')
  expect(tools.reddit.title({ subreddit: 'rust', timeframe: 'week' })).toBe('Top of r/rust this week')
  // A link that only looks like a subreddit is not one.
  expect(matchTool('see github.com/r/foo')).toBeUndefined()
})

it('gives the model only the fetched rows, as columns', () => {
  const call = { tool: 'weather' as const, args: { place: 'Tokyo' } }
  const text = dataPrompt(
    call,
    [
      { date: '2026-12-15', high_c: 8.1 },
      { date: '2026-12-16', high_c: 9 },
    ],
    'weather in Tokyo',
  )
  expect(text).toContain('Request: weather in Tokyo')
  expect(text).toContain('Data (use only this): 2 rows')
  expect(text).toContain('{"date":["2026-12-15","2026-12-16"],"high_c":[8.1,9]}')
  expect(text).toContain('CardHeader("Weather in Tokyo"')
})

it('fetches PRs through Monid with a price cap, then streams the drawing', async () => {
  const { monidCalls, geminiText } = mock(() =>
    json({ status: 'COMPLETED', providerResponse: { httpStatus: 200 }, output: prs(3) }),
  )
  const response = await post({ prompt: 'Show my GitHub pull requests' })
  expect(await response.text()).toBe('root = Card([])')
  expect(response.headers.get('x-data')).toBe('monid anyapi/github.search_issues')
  const [url, init] = monidCalls()[0]
  expect(url).toBe('https://api.monid.ai/v1/run')
  expect((init!.headers as Record<string, string>).authorization).toBe('Bearer monid-key')
  const body = JSON.parse(String(init!.body))
  expect(body).toMatchObject({
    provider: 'anyapi',
    endpoint: '/github.search_issues',
    maxCost: 0.003,
    input: { body: { query: 'author:octocat is:pr', limit: 30 } },
  })
  expect(geminiText()).toContain('Data (use only this): 3 rows')
  expect(geminiText()).toContain('"repo":["octo/repo0","octo/repo1","octo/repo2"]')
  expect(geminiText()).not.toContain('monid-key')
})

it('polls an asynchronous run until it completes', async () => {
  limits.pollMs = 1
  let polls = 0
  const { monidCalls } = mock((url) => {
    if (url.endsWith('/v1/run')) return json({ runId: 'run 1', status: 'RUNNING' }, 202)
    return ++polls < 3
      ? json({ runId: 'run 1', status: 'RUNNING' })
      : json({
          runId: 'run 1',
          status: 'COMPLETED',
          providerResponse: { httpStatus: 200 },
          output: prs(2),
        })
  })
  const response = await post({ prompt: 'my PRs' })
  expect(response.headers.get('x-data')).toContain('monid')
  expect(monidCalls().map(([url]) => url)).toEqual([
    'https://api.monid.ai/v1/run',
    'https://api.monid.ai/v1/runs/run%201',
    'https://api.monid.ai/v1/runs/run%201',
    'https://api.monid.ai/v1/runs/run%201',
  ])
  limits.pollMs = 800
})

it.each([
  [json({ errorCode: 'INSUFFICIENT_BALANCE' }, 402), 'balance is too low'],
  [json({ errorCode: 'MAX_COST_EXCEEDED' }, 400), 'costs more than the demo allows'],
  [json({ status: 'BLOCKED', reason: 'budget' }), 'budget or the wallet balance'],
  [json({ status: 'COMPLETED', providerResponse: { httpStatus: 500 } }, 500), 'could not fetch'],
  [json({}, 401), 'did not accept the API key'],
  [new Response('not json', { status: 200 }), 'could not fetch'],
])('answers with a notice instead of a crash when Monid fails (%#)', async (reply, message) => {
  const { geminiCalls } = mock(() => reply.clone())
  const response = await post({ prompt: 'weather in Tokyo' })
  expect(response.status).toBe(200)
  expect(response.headers.get('x-data')).toBe('unavailable')
  const program = await response.text()
  expect(program).toMatch(/^root = Card\(\[header, note\]\)\nheader = CardHeader\("Weather in Tokyo"/)
  expect(program).toContain('Callout("warning", "Live data unavailable", ')
  expect(program).toContain(message)
  expect(geminiCalls()).toHaveLength(0)
})

it('answers a network failure, an empty result, a missing key and an unknown user gracefully', async () => {
  const fetch = mock(() => {
    throw new TypeError('offline')
  })
  expect(await (await post({ prompt: 'crypto prices' })).text()).toContain('could not be reached')
  fetch.fetch.mockClear()
  mock(() => json({ status: 'COMPLETED', providerResponse: { httpStatus: 200 }, output: { rows: [] } }))
  expect(await (await post({ prompt: 'weather in Atlantis' })).text()).toContain('"Nothing found"')
  vi.stubEnv('MONID_GITHUB_USER', '')
  expect(await (await post({ prompt: 'my PRs' })).text()).toContain('Say whose pull requests')
  vi.stubEnv('MONID_API_KEY', '')
  const { monidCalls } = mock(() => json({}))
  expect(await (await post({ prompt: 'Hacker News' })).text()).toContain('Set MONID_API_KEY')
  expect(monidCalls()).toHaveLength(0)
})

it('reuses identical results for a few minutes and never caches failures', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    let fail = true
    const { monidCalls, geminiCalls } = mock(() =>
      fail
        ? json({}, 500)
        : json({
            status: 'COMPLETED',
            providerResponse: { httpStatus: 200 },
            output: { stories: [{ title: 'Hi', score: 5 }] },
          }),
    )
    await post({ prompt: 'Hacker News' })
    fail = false
    await post({ prompt: 'Hacker News' })
    await post({ prompt: 'hacker news top stories' })
    expect(monidCalls()).toHaveLength(2)
    expect(geminiCalls()).toHaveLength(2)
    vi.setSystemTime(Date.now() + limits.cacheMs + 1)
    await post({ prompt: 'Hacker News' })
    expect(monidCalls()).toHaveLength(3)
  } finally {
    vi.useRealTimers()
  }
})

it('limits paid calls per instance and keeps serving cached ones', async () => {
  const { monidCalls } = mock(() =>
    json({
      status: 'COMPLETED',
      providerResponse: { httpStatus: 200 },
      output: { rows: [{ date: 'd', temp_max: 1 }] },
    }),
  )
  for (let i = 0; i < limits.perMinute; i++) await post({ prompt: `weather in Town${'x'.repeat(i)}` })
  expect(monidCalls()).toHaveLength(limits.perMinute)
  const limited = await post({ prompt: 'weather in Elsewhere' })
  expect(await limited.text()).toContain('taking a short break')
  expect(monidCalls()).toHaveLength(limits.perMinute)
  const cached = await post({ prompt: 'weather in Town' })
  expect(cached.headers.get('x-data')).toContain('monid')
})

it('keeps ordinary requests away from Monid', async () => {
  const { monidCalls, geminiText } = mock(() => json({}))
  await post({ prompt: 'Why does Jupiter have so many moons?' })
  expect(monidCalls()).toHaveLength(0)
  expect(geminiText()).toBe('Why does Jupiter have so many moons?')
})
