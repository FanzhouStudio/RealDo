import { readFileSync } from 'node:fs'

export const realDoIcon = readFileSync(new URL('./realdo.svg', import.meta.url), 'utf8')
export const realDoManifest = JSON.stringify({
  name: 'RealDo', short_name: 'RealDo', start_url: '/', scope: '/', display: 'standalone',
  background_color: '#ffffff', theme_color: '#202925',
  icons: [{ src: '/realdo/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
})

/** Rebrand the web shell without changing model/provider names or the DSH license. */
export function rebrandIndex(html) {
  return html.replace(/<title\b[^>]*>[\s\S]*?<\/title>/i, '<title>RealDo</title>')
    .replace(/<meta\b[^>]*name=["']apple-mobile-web-app-title["'][^>]*>/i, '<meta name="apple-mobile-web-app-title" content="RealDo">')
    .replace(/<link\b[^>]*rel=["'](?:icon|apple-touch-icon|manifest)["'][^>]*>/gi, '')
    .replace(/<\/head>/i, `<link rel="icon" type="image/svg+xml" href="/realdo/icon.svg">
<link rel="apple-touch-icon" href="/realdo/icon.svg">
<link rel="manifest" href="/realdo/manifest.webmanifest">
<style>
[data-dsh-boot]>div>div:first-child{font-size:0!important;}
[data-dsh-boot]>div>div:first-child::before{content:"RealDo";font-family:system-ui,sans-serif;font-weight:720;font-size:24px;letter-spacing:-.04em;}
</style>
</head>`)
}
