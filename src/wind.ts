import type { Level } from './data/rules'

export function windAt(time: number, direction: Level['wind']) {
  // Integrate the gust so the sand keeps moving forward as the breeze subsides.
  const cycle = Math.floor(time/22)
  const local = time-cycle*22
  const start = 4+3*Math.sin(cycle*2.4)
  const phase = Math.max(0,Math.min(1,(local-start)/8))
  const gust = Math.sin(Math.PI*phase)**2
  const travel = 22*time+128*(cycle+phase-Math.sin(2*Math.PI*phase)/(2*Math.PI))
  return {direction,gust,travel}
}

export type Wind = ReturnType<typeof windAt>
