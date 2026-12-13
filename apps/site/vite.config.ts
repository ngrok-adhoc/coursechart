import { defineConfig } from 'vite'
import { coursechart } from 'coursechart/vite'

export default defineConfig({
  plugins: [coursechart({ content: 'content' })],
  server: { host: true, allowedHosts: true },
})
