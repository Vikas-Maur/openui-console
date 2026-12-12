import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } })
  const errors = [],
    requests = [],
    logs = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url())
  })
  page.on('console', (m) => logs.push([m.type(), m.text()]))
  await page.goto(new URL('../site/openui-console.html', import.meta.url).href)
  await page.waitForSelector('#preview table')
  assert(logs.some(([type]) => type === 'table'))
  assert(logs.some(([, text]) => text.includes('data:image/svg+xml;base64,')))
  assert.equal(await page.locator('#preview img').evaluate((i) => i.naturalWidth), 480)
  await page.getByRole('button', { name: '30 days' }).click()
  assert.equal(await page.evaluate(() => window.ui.state.$range), '30d')
  await page.click('#keys')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  assert.equal(await page.evaluate(() => window.ui.state.$range), '7d')
  await page.keyboard.press('Escape')
  await page.click('#docs')
  await page.fill('#search', 'RadarChart')
  await page.click('summary')
  await page.getByText('Run example').click()
  await page.waitForSelector('#preview img')
  assert.match(await page.locator('#code').inputValue(), /RadarChart/)
  await page.getByRole('button', { name: 'Booking' }).click()
  await page.locator('[data-action="email"]').click()
  await page.fill('#value', 'reader@example.org')
  await page.click('#field-form button[type="submit"]')
  await page.evaluate(() => window.ui.fill('topic', 'tools'))
  await page.click('[data-action="submit"]')
  assert.equal(await page.evaluate(() => window.ui.state.$sent), true)
  await page.getByRole('button', { name: 'Queries' }).click()
  await page.waitForFunction(() => document.querySelector('#preview').innerText.includes('24 ms'))
  await page.click('[data-action="west"]')
  await page.waitForFunction(() => document.querySelector('#preview').innerText.includes('61 ms'))
  await page.evaluate(() => window.ui.ask('compare laptops'))
  await page.evaluate(() => window.ui.click('ram'))
  assert.equal(await page.locator('#preview tbody tr').count(), 2)
  await page.click('#run')
  await page.waitForFunction(() => window.ui.frame.streaming)
  await page.click('#run')
  await page.waitForTimeout(100)
  assert.equal(await page.locator('#preview').innerText(), '')
  await page.setViewportSize({ width: 375, height: 760 })
  await page.getByRole('button', { name: 'Traffic' }).click()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  // Load the packaged renderer by itself on a blank host. No demo code or DOM output.
  await page.goto('about:blank')
  await page.addScriptTag({
    path: fileURLToPath(new URL('../dist/openui-console.global.js', import.meta.url)),
  })
  const result = await page.evaluate(async () => {
    const ui = window.OpenUIConsole.createConsoleUI()
    ui.render(
      'root = Stack([b, TextContent($value)])\n$value = "before"\nb = Button("Change",@Set($value,"after"))',
    )
    await ui.click('b')
    return [ui.state.$value, ui.frame.blocks[1].text, document.body.innerHTML]
  })
  assert.deepEqual(result, ['after', 'after', ''])
  assert.deepEqual(errors, [])
  assert.deepEqual(requests, [])
  console.log(
    'Offline Chromium smoke passed: console calls, state, keyboard, catalog, form, async tools, stream cancellation and mobile layout.',
  )
} finally {
  await browser.close()
}
