import {
  createLibrary,
  defineComponent,
  generateSystemPrompt,
  markReactive,
  type Library,
  type LibraryJSONSchema,
  type LibrarySpec,
} from '@openuidev/lang-core'
import { z } from 'zod'
import spec from './spec.json'

// Keep the reference library's argument order, unions and required fields.
// JSON Schema omits the two-way binding annotation, which the runtime reads
// from each prop's schema. Restore those markers from the same signatures.
export const catalog: Record<string, { signature: string; description: string }> = spec.components
const components = Object.entries(catalog).map(([name, { signature, description }]) => {
  const shape: Record<string, z.ZodUnknown> = {}
  for (const match of signature.matchAll(/(\w+)\??: \$binding</g)) {
    const binding = z.unknown()
    markReactive(binding)
    shape[match[1]] = binding
  }
  return defineComponent({ name, description, props: z.object(shape), component: name })
})
export const library: Library = {
  ...createLibrary({ root: spec.root, components }),
  toJSONSchema: () => spec.schema as LibraryJSONSchema,
  toSpec: () => spec,
  prompt: (promptOptions) => generateSystemPrompt({ library: spec as LibrarySpec, promptOptions }),
}
