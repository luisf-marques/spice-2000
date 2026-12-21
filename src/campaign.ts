import { firstLight } from './data/firstLight'
import { brokenSignal } from './data/brokenSignal'
import { spiceWar } from './data/spiceWar'
import { dryCrossing, brassGauge, emptyFreight } from './data/actTwo'
import { longWithdrawal, nineKeys, commonMeasure } from './data/actThree'
import type { Level } from './data/rules'

export const levels: Level[] = [
  firstLight,brokenSignal,spiceWar,
  dryCrossing,brassGauge,emptyFreight,
  longWithdrawal,nineKeys,commonMeasure
]
export const chapterTitles: Record<Level['id'],string> = {
  firstLight:'First Light', brokenSignal:'Broken Signal', spiceWar:'Spice War',
  dryCrossing:'The Dry Crossing', brassGauge:'The Brass Gauge', emptyFreight:'Empty Freight',
  longWithdrawal:'The Long Withdrawal', nineKeys:'Nine Keys', commonMeasure:'A Common Measure'
}
export const missionLabel = (level: Level) => `Mission ${String(levels.indexOf(level)+1).padStart(2,'0')}`
const key = (level: Level) => `dune3000.completed.${level.id}`
const legacy = new Map<Level,string>([
  [firstLight,'dune3000.brokenSignal'],
  [brokenSignal,'dune3000.spiceWar'],
  [spiceWar,'dune3000.complete']
])
const completed = new Set<Level>()
const pending = new Set<Level>()
export let storageNotice = ''

function unavailable(error: unknown) {
  storageNotice = 'Campaign progress is available only in this tab.'
  console.warn(storageNotice,error)
}
try {
  for (const level of levels) {
    if (localStorage.getItem(key(level)) !== 'true') {
      const oldKey = legacy.get(level)
      if (!oldKey || localStorage.getItem(oldKey) !== 'true') break
      // Defer migration writes so even a Demo session on a legacy save is read-only.
      pending.add(level)
    }
    completed.add(level)
  }
} catch (error) {
  unavailable(error)
}
export const unlocked = new Set(levels.slice(0,completed.size+1))

export function campaignResult(level: Level, won: boolean, demo: boolean) {
  const index = levels.indexOf(level)
  const before = demo ? index : completed.size
  const after = won && index===before ? before+1 : before
  if (!demo && after>before) {
    completed.add(level)
    pending.add(level)
    const next = levels[after]
    if (next) unlocked.add(next)
  }
  if (!demo && pending.size) {
    try {
      for (const victory of pending) localStorage.setItem(key(victory),'true')
      pending.clear()
      storageNotice = ''
    } catch (error) {
      unavailable(error)
    }
  }
  return {level,won,demo,before,after}
}
