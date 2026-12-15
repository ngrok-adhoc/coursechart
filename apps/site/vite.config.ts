import { defineConfig } from 'vite'
import { coursechart } from 'coursechart/vite'

export default defineConfig({
  plugins: [coursechart({ content: 'content' })],
  // Build to the repo root, where Railpack looks for a Vite site's output and serves it as static files.
  build: { outDir: '../../dist', emptyOutDir: true },
  server: { host: true, allowedHosts: true },
})
