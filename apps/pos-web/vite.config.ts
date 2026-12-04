import { defineConfig, type Plugin } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import { nitro } from 'nitro/vite'
import tailwindcss from '@tailwindcss/vite'
import viteReact from '@vitejs/plugin-react'

// V3f-02: the list of every client build file, so the offline worker (public/sw.js) can keep all route chunks with the
// till and a page never opened before still loads inside the app with no signal (it then shows its own signal screen).
function buildAssetList(): Plugin {
  return {
    name: 'pos-build-asset-list',
    applyToEnvironment: (env) => env.name === 'client',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle)
        .filter((f) => f.startsWith('assets/') && /\.(?:js|css|woff2?)$/.test(f))
        .map((f) => `/${f}`)
        .sort()
      this.emitFile({ type: 'asset', fileName: 'build-assets.json', source: JSON.stringify(files) })
    },
  }
}

export default defineConfig({
  server: { port: 3101 },
  resolve: { tsconfigPaths: true },
  plugins: [
    tailwindcss(),
    tanstackStart({ router: { routesDirectory: 'routes', generatedRouteTree: 'routeTree.gen.ts' } }),
    nitro({ preset: 'node-server' }),
    buildAssetList(),
    viteReact(), // after tanstackStart: React Refresh runtime, without which dev pages never hydrate
  ],
})
