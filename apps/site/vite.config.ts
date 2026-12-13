import { defineConfig } from 'vite'
import { coursechart } from 'coursechart/vite'

export default defineConfig({
  // GitHub Pages serves the site under /<repo>/.
  base: process.env.BASE_PATH ?? '/',
  plugins: [coursechart({ content: 'content' })],
  server: { host: true, allowedHosts: true },
})
