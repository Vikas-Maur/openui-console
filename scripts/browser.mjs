// A classic script for a page with no framework or build system.
import { build } from 'vite'
import { appendFileSync, readFileSync } from 'node:fs'
await build({
  configFile: false,
  build: {
    emptyOutDir: false,
    lib: {
      entry: 'src/index.ts',
      name: 'OpenUIConsole',
      formats: ['iife'],
      fileName: () => 'openui-console.global.js',
    },
  },
})
const licenses = ['LICENSE', 'NOTICE', 'node_modules/zod/LICENSE']
  .map((path) => readFileSync(path, 'utf8'))
  .join('\n')
appendFileSync('dist/openui-console.global.js', '\n/*!\n' + licenses + '\n*/\n')
