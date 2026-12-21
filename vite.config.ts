import { defineConfig } from 'vite'
import { existsSync } from 'node:fs'

const intro = ['veyra-intro','scene-03-water-road'].find(name => {
  const video = existsSync(`public/video/${name}.mp4`)
  const subtitles = existsSync(`public/video/${name}.en.vtt`)
  if (video !== subtitles) console.warn(`Skipping ${name}: provide both the MP4 and English WebVTT files.`)
  return video && subtitles
})

// A full-page update discards the running mission. Opt in with npm run dev -- --mode live.
export default defineConfig(({ mode }) => ({
  define: { 'import.meta.env.VEYRA_INTRO': JSON.stringify(intro ?? '') },
  server: { hmr: mode === 'live' }
}))
