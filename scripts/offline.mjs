// Bundle the production playground into one portable file for offline demos.
import { readFileSync, writeFileSync } from 'node:fs'
const read = (path) => readFileSync(new URL('../site/' + path, import.meta.url))
const data = (mime, path) => 'data:' + mime + ';base64,' + read(path).toString('base64')
const html = read('index.html')
  .toString()
  .replace(
    /<link rel="icon" href="([^"]+)"/,
    (_, href) => '<link rel="icon" href="' + data('image/svg+xml', href) + '"',
  )
  .replace(
    /<script type="module" crossorigin src="([^"]+)"><\/script>/,
    (_, src) =>
      '<script type="module">' +
      read(src)
        .toString()
        .replace(/<\/script/gi, '<\\/script') +
      '</script>',
  )
  .replace(/<link rel="stylesheet" crossorigin href="([^"]+)">/, (_, href) => {
    const css = read(href)
      .toString()
      .replace(
        /url\(["']?(\.\/[^"')]+\.woff2)["']?\)/g,
        (_, path) => 'url(' + data('font/woff2', 'assets/' + path) + ')',
      )
    return '<style>' + css + '</style>'
  })
  // The demo video is too large to carry. The portable file is the demo.
  .replace(/\s*<section class="demo"[\s\S]*?<\/section>/, '')
if (/(?:src|href|poster)="\.\/assets/.test(html)) throw new Error('Unbundled asset in offline build')
const licenses = [
  '@openuidev/lang-core',
  'zod',
  'lucide',
  '@fontsource-variable/inter',
  '@fontsource/instrument-serif',
  '@fontsource-variable/jetbrains-mono',
]
  .map((name) => name + '\n' + readFileSync('node_modules/' + name + '/LICENSE', 'utf8'))
  .join('\n')
const notice = readFileSync('LICENSE', 'utf8') + '\n' + licenses
writeFileSync('site/openui-console.html', html + '\n<!--\n' + notice.replaceAll('--', '- -') + '\n-->')
