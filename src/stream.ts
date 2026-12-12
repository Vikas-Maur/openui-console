import { parseExpression, split, tokenize, walkAST } from '@openuidev/lang-core'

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
