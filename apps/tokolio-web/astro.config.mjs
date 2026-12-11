// Tokolio marketing site (tokolio.com). Static pages only: no server, no store data.
import { defineConfig } from 'astro/config'
import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  site: 'https://tokolio.com',
  trailingSlash: 'never',
  build: { format: 'file' },
  integrations: [sitemap({ filter: (page) => !/\/(privasi|syarat)$/.test(page) })],
  vite: { plugins: [tailwindcss()] },
})
