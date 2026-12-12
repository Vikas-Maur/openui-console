import { catalog } from '../src/library'
import { matchExample, type Example } from './examples'

export type LocalRequest = { example: Example } | { component: string }
const normalize = (text: string) => text.toLowerCase().replace(/[\s_-]+/g, '')
const names = new Map(Object.keys(catalog).map((name) => [normalize(name), name]))

// Prefer an explicit component name to a broader keyword such as "chart" or "form".
export function matchRequest(text: string): LocalRequest | undefined {
  const subject = text
    .trim()
    .replace(/^(?:please\s+)?(?:show(?:\s+me)?|draw|render|open|try|display)\s+/i, '')
    .replace(/^(?:a|an|the)\s+/i, '')
    .replace(/[.!?]+$/, '')
  const component = names.get(normalize(subject))
  if (component) return { component }
  const example = matchExample(text)
  if (example) return { example }
}
