// Live data tools for /api/generate. Each one is a single Monid call
// (https://monid.ai) with a tight price cap. This file is pure: it decides
// whether a request needs live data and trims what comes back. The page
// imports `matchTool` too, so requests for live data always reach the server.
// The network side is in _monid.ts.

export type ToolName = 'github-prs' | 'trending-repos' | 'hacker-news' | 'reddit' | 'crypto' | 'weather'
export interface ToolCall {
  tool: ToolName
  args: Record<string, string>
}
export type Row = Record<string, string | number | null>
export interface ToolSpec {
  provider: string
  endpoint: string
  /** The most one call may cost, in US dollars. Monid refuses a dearer call. */
  maxCost: number
  /** How long to wait for Monid, polling included. GitHub lookups take about 20 seconds. */
  timeoutMs: number
  title(args: ToolCall['args']): string
  subtitle(args: ToolCall['args'], rows: Row[]): string
  input(args: ToolCall['args']): { body?: object; queryParams?: object }
  rows(output: unknown, args: ToolCall['args']): Row[]
  /** What to draw, for the model. */
  draw: string
}

/** At most this many rows reach the model. */
export const MAX_ROWS = 30
const GITHUB_USER = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i

const clip = (value: unknown, length: number) => {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
  return text.length > length ? text.slice(0, length - 1).trimEnd() + '…' : text
}
const num = (value: unknown, digits = 2) =>
  typeof value === 'number' && Number.isFinite(value) ? Number(value.toFixed(digits)) : null
const day = (value: unknown) => {
  const ms =
    typeof value === 'number' ? (value < 1e12 ? value * 1000 : value) : Date.parse(String(value))
  return value != null && Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : ''
}
const list = (value: unknown, ...path: string[]): Record<string, unknown>[] => {
  let at = value
  for (const key of path) at = (at as Record<string, unknown> | null)?.[key]
  return Array.isArray(at) ? at.filter((item) => item && typeof item === 'object') : []
}
const host = (url: unknown) => {
  try {
    return new URL(String(url)).hostname.replace(/^www\./, '')
  } catch {
    return 'news.ycombinator.com'
  }
}

export const tools: Record<ToolName, ToolSpec> = {
  'github-prs': {
    provider: 'anyapi',
    endpoint: '/github.search_issues',
    maxCost: 0.003,
    timeoutMs: 40000,
    title: ({ user }) => (user ? `GitHub pull requests by ${user}` : 'GitHub pull requests'),
    subtitle: ({ user, state }, rows) =>
      `${rows.length} ${state ? state + ' ' : ''}public PRs · GitHub search author:${user} via Monid`,
    input: ({ user, state }) => ({
      body: {
        query: `author:${user} is:pr${state ? ' is:' + state : ''}`,
        sort: 'created',
        order: 'desc',
        limit: MAX_ROWS,
        max_cost_usd: 0.003,
      },
    }),
    rows: (output) =>
      list(output, 'data', 'issues')
        .slice(0, MAX_ROWS)
        .map((pr) => ({
          repo: clip(pr.repo, 60),
          number: num(pr.number, 0),
          title: clip(pr.title, 90),
          state: pr.mergedUtc ? 'merged' : pr.draft ? 'draft' : clip(pr.state, 12),
          created: day(pr.createdUtc),
          merged: pr.mergedUtc ? day(pr.mergedUtc) : '',
          comments: num(pr.comments, 0),
          url: clip(pr.url, 160),
        })),
    draw: 'a stacked BarChart of PRs per repo split by state, and a Table with columns repo, title, state, created',
  },
  'trending-repos': {
    provider: 'anyapi',
    endpoint: '/github.trending_repositories',
    maxCost: 0.002,
    timeoutMs: 40000,
    title: ({ language }) => `Trending ${language ? language + ' ' : ''}repos on GitHub`,
    subtitle: ({ since }) => `GitHub Trending · ${since} · via Monid`,
    input: ({ language, since }) => ({
      body: { since, ...(language ? { language } : {}), max_cost_usd: 0.002 },
    }),
    rows: (output) =>
      list(output, 'data', 'repos')
        .slice(0, 12)
        .map((repo) => ({
          rank: num(repo.rank, 0),
          repo: clip(repo.fullName, 60),
          language: clip(repo.language, 20),
          stars: num(repo.stars, 0),
          stars_gained: num(repo.starsToday, 0),
          forks: num(repo.forks, 0),
          description: clip(repo.description, 80),
        })),
    draw: 'a HorizontalBarChart of stars gained per repo, and a Table with columns repo, language, stars, stars gained',
  },
  'hacker-news': {
    provider: 'litescrape',
    endpoint: '/hackernews/stories',
    maxCost: 0.0005,
    timeoutMs: 25000,
    title: ({ feed }) => `Hacker News · ${feed === 'top' ? 'front page' : feed + ' stories'}`,
    subtitle: () => 'Live from news.ycombinator.com via Monid',
    input: ({ feed }) => ({ queryParams: { feed, limit: 12, timeout: 20 } }),
    rows: (output) =>
      list(output, 'stories')
        .slice(0, 12)
        .map((story, i) => ({
          rank: i + 1,
          title: clip(story.title, 90),
          points: num(story.score, 0),
          comments: num(story.descendants, 0),
          by: clip(story.by, 30),
          site: host(story.url),
        })),
    draw: 'a HorizontalBarChart of points for the top 8 stories (titles cut to 24 characters as labels), and a Table with columns rank, title, points, comments',
  },
  reddit: {
    provider: 'anyapi',
    endpoint: '/reddit.subreddit_posts',
    maxCost: 0.002,
    timeoutMs: 30000,
    title: ({ subreddit, timeframe }) => `Top of r/${subreddit} ${spans[timeframe] ?? 'today'}`,
    subtitle: ({ subreddit }) => `reddit.com/r/${subreddit} · top posts via Monid`,
    input: ({ subreddit, timeframe }) => ({
      body: { subreddit, sort: 'top', timeframe, limit: 15, max_cost_usd: 0.002 },
    }),
    rows: (output) =>
      list(output, 'data', 'posts')
        // A public demo shows no adult posts, whatever the subreddit.
        .filter((post) => post.nsfw !== true)
        .slice(0, 12)
        .map((post, i) => ({
          rank: i + 1,
          title: clip(post.title, 90),
          score: num(post.score, 0),
          comments: num(post.numComments, 0),
          by: clip(post.author, 30),
          site: post.url && !String(post.url).includes('reddit.com') ? host(post.url) : 'reddit',
        })),
    draw: 'a HorizontalBarChart of score for the top 8 posts (titles cut to 24 characters as labels), and a Table with columns rank, title, score, comments',
  },
  crypto: {
    provider: 'crawl4ai',
    endpoint: '/coingecko/markets',
    maxCost: 0.0015,
    timeoutMs: 30000,
    title: ({ coins }) => (coins ? 'Crypto prices' : 'Top crypto by market cap'),
    subtitle: ({ currency }) => `CoinGecko markets in ${currency.toUpperCase()} via Monid`,
    input: ({ coins, currency }) => ({
      body: { coins, currency, limit: coins ? coins.split(',').length : 10, timeout: 15 },
    }),
    rows: (output) =>
      list(output, 'rows')
        .slice(0, 10)
        .map((coin) => ({
          rank: num(coin.rank, 0),
          coin: clip(coin.name, 30),
          symbol: clip(coin.symbol, 10),
          price: num(coin.price, 4),
          change_24h_pct: num(coin.change_24h),
          market_cap_billions: typeof coin.market_cap === 'number' ? num(coin.market_cap / 1e9) : null,
          volume_24h_billions: typeof coin.volume_24h === 'number' ? num(coin.volume_24h / 1e9) : null,
        })),
    draw: 'a BarChart of 24h change % per coin (symbols as labels), and a Table with columns coin, price, 24h %, market cap $B',
  },
  weather: {
    provider: 'crawl4ai',
    endpoint: '/open-meteo/forecast',
    maxCost: 0.0015,
    timeoutMs: 30000,
    title: ({ place }) => `Weather in ${place}`,
    subtitle: (_, rows) =>
      `${rows.length}-day forecast for ${rows[0]?.place || 'this place'} · Open-Meteo via Monid`,
    input: ({ place }) => ({ body: { place, days: 7, timeout: 15 } }),
    rows: (output) =>
      list(output, 'rows')
        .slice(0, 16)
        .map((d) => ({
          date: clip(d.date, 10),
          place: clip(d.place, 60),
          weather: clip(d.weather, 30),
          high_c: num(d.temp_max, 1),
          low_c: num(d.temp_min, 1),
          rain_mm: num(d.precipitation_mm, 1),
          rain_chance_pct: num(d.precipitation_chance, 0),
          wind_max_kmh: num(d.wind_max, 1),
        })),
    draw: 'a LineChart of daily high and low °C (short dates such as "Dec 15" as labels), and a Table with columns day, weather, high, low, rain %',
  },
}

const spans: Record<string, string> = {
  hour: 'this hour',
  day: 'today',
  week: 'this week',
  month: 'this month',
  year: 'this year',
  all: 'of all time',
}
const SUBREDDIT = /^[a-z0-9][a-z0-9_]{1,20}$/i

// Names that rarely mean anything else. "sol", "ada" or "avalanche" would.
const coinIds: Record<string, string> = {
  bitcoin: 'bitcoin',
  btc: 'bitcoin',
  ethereum: 'ethereum',
  eth: 'ethereum',
  solana: 'solana',
  dogecoin: 'dogecoin',
  doge: 'dogecoin',
  cardano: 'cardano',
  xrp: 'ripple',
  bnb: 'binancecoin',
  litecoin: 'litecoin',
  polkadot: 'polkadot',
}
const notPlaces = /^(show|me|what|whats|what's|how|the|today|current|local|my|tell|is|get|live|check)\b/i

/**
 * Whether a request needs live data, and which tool with which arguments.
 * Plain keyword rules: fast, free and predictable. `githubUser` is the
 * default author for "my PRs".
 */
export function matchTool(prompt: string, githubUser = ''): ToolCall | undefined {
  const text = prompt.trim()
  const lower = text.toLowerCase()

  if (/\bhacker\s*news\b|\bhn\b/.test(lower)) {
    const feed = /\bshow\s*hn\b/.test(lower)
      ? 'show'
      : /\bask\s*hn\b/.test(lower)
        ? 'ask'
        : /\b(new|newest|latest)\b/.test(lower)
          ? 'new'
          : /\bbest\b/.test(lower)
            ? 'best'
            : 'top'
    return { tool: 'hacker-news', args: { feed } }
  }

  // "r/programming", "top posts on r/rust this week"
  const subreddit = text.match(/(?:^|[\s(])\/?r\/([a-z0-9_]{2,21})\b/i)?.[1]
  if (subreddit && SUBREDDIT.test(subreddit)) {
    const timeframe = /\ball[ -]time\b|\bever\b/.test(lower)
      ? 'all'
      : /\byear\b/.test(lower)
        ? 'year'
        : /\bmonth\b/.test(lower)
          ? 'month'
          : /\bweek\b/.test(lower)
            ? 'week'
            : 'day'
    return { tool: 'reddit', args: { subreddit: subreddit.toLowerCase(), timeframe } }
  }

  if (/\btrending\b/.test(lower) && /\b(repos?|repositories|github|projects?)\b/.test(lower)) {
    const since = /\bmonth/.test(lower) ? 'monthly' : /\bweek/.test(lower) ? 'weekly' : 'daily'
    const language =
      lower.match(/\btrending\s+([a-z][\w+#.-]{0,20})\s+(?:repos?|repositories|projects?)\b/)?.[1] ??
      lower.match(
        /\b(?:repos?|repositories|projects?)\s+(?:in|for|written in)\s+([a-z][\w+#.-]{0,20})/,
      )?.[1] ??
      ''
    return {
      tool: 'trending-repos',
      args: { since, language: ['github', 'the', 'today', 'top'].includes(language) ? '' : language },
    }
  }

  if (/\b(pull\s+requests?|prs?)\b/i.test(text)) {
    const named =
      text.match(/\b(?:prs?|pull\s+requests?)\s+(?:by|from|of|for)\s+@?([\w-]+)/i)?.[1] ??
      text.match(/@([\w-]+)/)?.[1] ??
      text.match(
        /\b([\w-]+)['’]s\s+(?:github\s+|open\s+|merged\s+|recent\s+)*(?:prs?|pull\s+requests?)\b/i,
      )?.[1]
    const user = named && !/^(me|my|mine)$/i.test(named) ? named : githubUser
    const state = /\bmerged\b/i.test(text) ? 'merged' : /\bopen\b/i.test(text) ? 'open' : ''
    return {
      tool: 'github-prs',
      args: { user: GITHUB_USER.test(user) ? user : '', state },
    }
  }

  const coins = [...new Set((lower.match(/[a-z]+/g) ?? []).map((w) => coinIds[w]).filter(Boolean))]
  if (coins.length || /\b(crypto\w*|coins?\s+prices?|coingecko)\b/.test(lower)) {
    const currency = lower.match(/\bin\s+(usd|eur|gbp|inr|jpy)\b/)?.[1] ?? 'usd'
    return { tool: 'crypto', args: { coins: coins.join(','), currency } }
  }

  if (/\bweather\b/.test(lower) || /\bforecast\s+(?:in|for)\s+[A-Z]/.test(text)) {
    const place = [
      text.match(
        /\b(?:in|for|at|near)\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ .,'-]{1,48}?)\s*(?:this week|today|tomorrow|next week|now)?[?.!]*$/i,
      )?.[1],
      text.match(
        /^(?:show\s+(?:me\s+)?)?(?:the\s+)?([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ .'-]{1,40}?)\s+(?:weather|forecast)\b/i,
      )?.[1],
    ].find((p) => p && !notPlaces.test(p.trim()))
    return { tool: 'weather', args: { place: (place ?? 'London').trim().replace(/\s+/g, ' ') } }
  }
}

/** The request text for the model: the user's words plus the rows, as columns. */
export function dataPrompt(call: ToolCall, rows: Row[], prompt: string) {
  const spec = tools[call.tool]
  const columns: Record<string, unknown[]> = {}
  for (const row of rows)
    for (const [key, value] of Object.entries(row)) (columns[key] ??= []).push(value)
  return [
    `Request: ${prompt}`,
    '',
    `Data (use only this): ${rows.length} rows of live data fetched just now through Monid (${spec.provider} ${spec.endpoint}), as columns:`,
    JSON.stringify(columns),
    '',
    `Build the answer from this data only. Never invent, drop or change values. Start with CardHeader(${JSON.stringify(spec.title(call.args))}, ${JSON.stringify(spec.subtitle(call.args, rows))}), then ${spec.draw}. Use the column arrays above as the labels, series and Col data. The Console is narrow, so keep the Table to the columns named, with short headers, and leave out urls. Add a one-line MarkDownRenderer insight under the chart only if the data supports it.`,
  ].join('\n')
}

/** A complete program that says why there is no live data. No model needed. */
export function noticeProgram(title: string, message: string, variant: 'warning' | 'info' = 'warning') {
  return [
    'root = Card([header, note])',
    `header = CardHeader(${JSON.stringify(title)}, "Live data via Monid")`,
    `note = Callout(${JSON.stringify(variant)}, ${JSON.stringify(variant === 'info' ? 'Nothing found' : 'Live data unavailable')}, ${JSON.stringify(message)})`,
  ].join('\n')
}
