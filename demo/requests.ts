import { catalog } from '../src/library'
import { matchExample, examples, type Example } from './examples'
import { componentSource } from './catalog'

export const templates = {
  Traffic: {
    title: 'Site traffic',
    prompt: 'Show me a site traffic dashboard',
    detail: 'Explore visits by day and traffic source.',
  },
  Booking: {
    title: 'Workshop booking',
    prompt: 'Build a workshop booking form',
    detail: 'Choose a session and reserve seats locally.',
  },
  Portfolio: {
    title: 'Portfolio overview',
    prompt: 'Show my portfolio allocation',
    detail: 'Compare holdings and performance over time.',
  },
  Laptops: {
    title: 'Laptop comparison',
    prompt: 'Compare laptops under ₹1 lakh',
    detail: 'Filter three models by memory and price.',
  },
  Inventory: {
    title: 'Inventory editor',
    prompt: 'Edit studio inventory',
    detail: 'Update stock levels in an editable table.',
  },
  Queries: {
    title: 'API health',
    prompt: 'Check API latency by region',
    detail: 'Compare simulated response times against a target.',
  },
} satisfies Record<Example, { title: string; prompt: string; detail: string }>

export const templateNames = Object.keys(templates) as Example[]

/**
 * Live data templates. The hosted demo fetches real public data through Monid
 * (api/_tools.ts) and the model draws it. Offline there is no data to show.
 */
// The same live requests as the page's live data section.
export const liveTemplates: {
  title: string
  prompt: string
  glyph: 'grid' | 'bars'
  finish?: string
}[] = [
  {
    title: 'GitHub PRs by…',
    prompt: 'Show GitHub pull requests by ',
    finish: 'Type a GitHub handle and press Enter.',
    glyph: 'grid',
  },
  {
    title: 'Trending repos',
    prompt: 'Show trending repos on GitHub today',
    glyph: 'bars',
  },
]
export const liveOffline =
  'Live data comes from Monid on the hosted demo at openui-console.vercel.app. Try “PRs by octocat”, “weather in Tokyo”, “top of r/rust this week” or “trending rust repos” there.'
export type LocalRequest = { example: Example } | { component: string }
export const normalize = (text: string) => text.toLowerCase().replace(/[\s_-]+/g, '')
const names = new Map(Object.keys(catalog).map((name) => [normalize(name), name]))

export function matchRequest(text: string): LocalRequest | undefined {
  const subject = text
    .trim()
    .replace(
      /^(?:please\s+)?(?:show(?:\s+me)?|draw|render|open|try|display|build|create|make|add)(?:\s+me)?\s+/i,
      '',
    )
    .replace(/^(?:a|an|the)\s+/i, '')
    .replace(/[.!?]+$/, '')
  const component = names.get(normalize(subject))
  if (component) return { component }
  const example = matchExample(text)
  if (example) return { example }
}

export interface Reply {
  message: string
  source?: string
  patch?: string
  /** Nothing local fits. A live model may answer instead. */
  unmatched?: boolean
}

function combine(sources: string[]) {
  const children: string[] = [],
    rest: string[] = []
  for (const source of sources) {
    const [root, ...lines] = source.split('\n')
    children.push(root.replace(/^root\s*=\s*/, ''))
    rest.push(...lines)
  }
  return ['root = Stack([' + children.join(', ') + '])', ...rest].join('\n')
}

// Component words can be spaced, e.g. "a radar chart and a table".
// Take the longest name at each position so "editable table" stays together.
function componentsIn(text: string) {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? []
  const found = new Set<string>()
  for (let i = 0; i < words.length; i++) {
    for (let j = Math.min(words.length, i + 5); j > i; j--) {
      const name = names.get(words.slice(i, j).join(''))
      if (name) {
        found.add(name)
        i = j - 1
        break
      }
    }
  }
  return [...found]
}

const chart = /\b(?:Area|Line|Bar|HorizontalBar|Radar)Chart\(/
function plot(prompt: string): Reply | undefined {
  const result = prompt.match(/^(?:plot|chart)\s+([^:]{1,48}):\s*(.+)$/i)
  if (!result) return
  const [, name, raw] = result
  const pairs = raw.split(',').map((pair) => pair.trim().match(/^(.{1,32}?)\s+(-?\d+(?:\.\d+)?)$/))
  if (pairs.length > 48 || pairs.some((pair) => !pair))
    return { message: 'Try "plot orders: Mon 12, Tue 19, Wed 16". Use up to 48 comma-separated pairs.' }
  const labels = JSON.stringify(pairs.map((pair) => pair![1]))
  const values = JSON.stringify(pairs.map((pair) => Number(pair![2])))
  const title = JSON.stringify(name.trim())
  return {
    message: '',
    source: [
      'root = Card([title, chart, table])',
      'title = CardHeader(' + title + ')',
      'labels = ' + labels,
      'values = ' + values,
      'chart = AreaChart(labels,[Series(' + title + ',values)])',
      'table = Table([Col("Label",labels),Col(' + title + ',values)])',
    ].join('\n'),
  }
}

export function replyFor(text: string, previous = ''): Reply {
  const prompt = text.trim().replace(/^```(?:openui)?\s*\n([\s\S]*)\n```$/i, '$1')
  if (/^root\s*=/.test(prompt)) return { message: 'OpenUI preview', source: prompt }
  if (/^(hi|hello|hey|help|\/help|what can you do)[?!.]*$/i.test(prompt))
    return {
      message:
        'Try “compare laptops”, “radar chart and table” or “plot orders: Mon 12, Tue 19”. Use /history for prior requests, /source for code, or paste a program starting with root =.',
    }
  const data = plot(prompt)
  if (data) return data
  const components = componentsIn(prompt)
  const request = matchRequest(prompt)
  const example = request && 'example' in request ? request.example : undefined
  const specific =
    components.length > 1 ||
    (components.length === 1 &&
      !['Form', 'Card', 'Table', 'Text', 'Input', 'Button'].includes(components[0]))
  const add = /^add\b/i.test(prompt) && /^root = \w+\([^\n]*\)(?:\n|$)/.test(previous)
  if (components.length && (specific || !example || add)) {
    const type = components[0]
    if (
      components.length === 1 &&
      chart.test(type + '(') &&
      chart.test(previous) &&
      /\b(instead|switch|change|make it|convert|as a|turn it)\b/i.test(prompt)
    )
      return { message: '', patch: previous.replace(chart, type + '(') }
    const programs = components.map(componentSource)
    if (add) programs.unshift(previous)
    return {
      message: (add ? 'Added ' : '') + components.join(' + '),
      ...(add
        ? { patch: combine(programs) }
        : { source: programs.length > 1 ? combine(programs) : programs[0] }),
    }
  }
  if (example) {
    let source: string = examples[example]
    if (example === 'Traffic' && /30\s*days?|month/i.test(prompt))
      source = source.replace('$range = "7d"', '$range = "30d"')
    if (example === 'Laptops' && /16\s*gb/i.test(prompt))
      source = source.replace('$pro = false', '$pro = true')
    if (example === 'Queries' && /west/i.test(prompt))
      source = source.replace('$region = "east"', '$region = "west"')
    return { message: templates[example].detail, source }
  }
  return {
    message:
      'I couldn’t match that to a local template or component. Type / to browse, or try “compare laptops”.',
    unmatched: true,
  }
}
