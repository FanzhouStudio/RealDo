import { strict as assert } from 'node:assert'
import test from 'node:test'
import { rebrandIndex, realDoManifest, realDoIcon } from '../branding.js'

test('RealDo owns browser title, startup and icons without renaming provider text', () => {
  const html = rebrandIndex('<html><head><title>DeepSeek Harness</title><meta name="apple-mobile-web-app-title" content="DSH"><link rel="icon" href="./favicon.svg"><link rel="manifest" href="./manifest.webmanifest"></head><body>model: DeepSeek</body></html>')
  assert.match(html, /<title>RealDo<\/title>/)
  assert.match(html, /content="RealDo"/)
  assert.match(html, /href="\/realdo\/icon\.svg"/)
  assert.match(html, /data-dsh-boot/)
  assert.doesNotMatch(html, /\.\/favicon\.svg|<title>DeepSeek/)
  assert.match(html, /model: DeepSeek/)
  assert.equal(JSON.parse(realDoManifest).name, 'RealDo')
  assert.match(realDoIcon, /<svg/)
})
