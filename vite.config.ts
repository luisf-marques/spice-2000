import { defineConfig } from 'vite'

// A full-page update discards the running mission. Opt in with npm run dev -- --mode live.
export default defineConfig(({ mode }) => ({
  server: { hmr: mode === 'live' }
}))
