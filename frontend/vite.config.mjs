import { defineConfig } from 'vite'

const target = process.env.API_TARGET || 'http://127.0.0.1:3000'
export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': target, '/media': target },
  },
})
