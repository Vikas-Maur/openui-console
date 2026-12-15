import { autoClose, parseExpression, split, tokenize, walkAST } from '@openuidev/lang-core'

/**
 * The core parser drops unresolved children. A Table([a,b]) with just "a"
 * resolved would therefore look like a valid one-column table. Follow the
 * source dependencies so each data block waits for its inputs. Containers
 * can still reveal their ready children independently.
 */
export function pendingStatements(source: string, unresolved: string[]): Set<string> {
  const waiting = new Set(unresolved)
  const dependents = new Map<string, string[]>()
  for (const stmt of split(tokenize(source))) {
    const ast = parseExpression(stmt.tokens)
    walkAST(ast, (node) => {
      if (node.k !== 'Ref' && node.k !== 'StateRef') return
      const readers = dependents.get(node.n) ?? []
      readers.push(stmt.id)
      dependents.set(node.n, readers)
    })
    if (ast.k === 'Comp' && ast.name === 'Query') waiting.add(stmt.id)
  }
  // Iteration visits newly added members. A set also terminates reference cycles.
  for (const name of waiting) {
    for (const id of dependents.get(name) ?? []) waiting.add(id)
  }
  return waiting
}

// Components whose arguments are prose, so a partial string reads as unfinished text.
const prose = new Set([
  'TextContent',
  'MarkDownRenderer',
  'CardHeader',
  'InlineHeader',
  'Callout',
  'TextCallout',
  'Text',
  'BoldText',
  'Label',
])

/** Whether the text ends inside a string that is an argument of a prose component. */
function insideProse(text: string) {
  const calls: string[] = []
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '\\') i++
      else if (c === '"') quoted = false
    } else if (c === '"') quoted = true
    else if (c === '(')
      calls.push(/([A-Za-z_]\w*)\s*$/.exec(text.slice(Math.max(0, i - 40), i))?.[1] ?? '')
    else if (c === '[' || c === '{') calls.push('')
    else if (c === ')' || c === ']' || c === '}') calls.pop()
  }
  return quoted && prose.has(calls.at(-1) ?? '')
}

/**
 * The statement still arriving, closed so it parses, when the cut falls inside
 * prose, even prose nested in a card. It ends on a whole word followed by a
 * caret. Anything else, such as a half-written number or list, waits for its line.
 */
export function growingText(tail: string): string {
  if (!/^\s*[A-Za-z_]\w*\s*=/.test(tail)) return ''
  // Never end on half a word or half an escape sequence.
  const partial = tail.replace(/\S+$/, '').replace(/\\+$/, (s) => (s.length % 2 ? s.slice(1) : s))
  if (!partial.trim() || !insideProse(partial)) return ''
  return autoClose(partial.trimEnd() + ' ▍').text
}
