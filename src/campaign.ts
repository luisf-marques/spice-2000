import { firstLight } from './data/firstLight'
import { brokenSignal } from './data/brokenSignal'
import { spiceWar } from './data/spiceWar'
import { dryCrossing, brassGauge, emptyFreight } from './data/actTwo'
import { longWithdrawal, nineKeys, commonMeasure } from './data/actThree'
import { korranLevels } from './data/korran'
import type { CampaignLevel as Level } from './data/rules'

const veyraLevels: Level[] = [
  firstLight,brokenSignal,spiceWar,
  dryCrossing,brassGauge,emptyFreight,
  longWithdrawal,nineKeys,commonMeasure
]
export const chapterTitles: Record<Level['id'],string> = {
  firstLight:'First Light', brokenSignal:'Broken Signal', spiceWar:'Spice War',
  dryCrossing:'The Dry Crossing', brassGauge:'The Brass Gauge', emptyFreight:'Empty Freight',
  longWithdrawal:'The Long Withdrawal', nineKeys:'Nine Keys', commonMeasure:'A Common Measure',
  redDust:'Red Dust', tollOfIron:'Toll of Iron', lastTrain:'Last Train East',
  boneMarket:'Bone Market', twoReceipts:'Two Receipts', defaultDebt:'Default',
  rearGuard:'Rear Guard', witnessStones:'Witness Stones', charterGate:'A Seat at the Well'
}
export const missionLabel = (level: Level) => `Mission ${String(campaignFor(level).levels.indexOf(level)+1).padStart(2,'0')}`
const legacy = new Map<Level,string>([
  [firstLight,'dune3000.brokenSignal'],
  [brokenSignal,'dune3000.spiceWar'],
  [spiceWar,'dune3000.complete']
])
function campaign(house:'Veyra'|'Korran',levels:Level[],prefix:string) {
  const key = (level:Level) => `${prefix}.completed.${level.id}`
  const pending = new Set<Level>()
  const state = {house,levels,completed:0,unlocked:new Set<Level>(),storageNotice:''}
  function unavailable(error:unknown) {
    state.storageNotice = 'Campaign progress is available only in this tab.'
    console.warn(state.storageNotice,error)
  }
  try {
    for (const level of levels) {
      if (localStorage.getItem(key(level)) !== 'true') {
        const oldKey = legacy.get(level)
        if (!oldKey || localStorage.getItem(oldKey) !== 'true') break
        pending.add(level)
      }
      state.completed++
    }
  } catch (error) {
    unavailable(error)
  }
  state.unlocked = new Set(levels.slice(0,state.completed+1))
  function result(level:Level,won:boolean,demo:boolean) {
    const index = levels.indexOf(level)
    const before = demo ? index : state.completed
    const after = won && index===before ? before+1 : before
    if (!demo && after>before) {
      state.completed = after
      pending.add(level)
      if (levels[after]) state.unlocked.add(levels[after])
    }
    if (!demo && pending.size) {
      try {
        for (const victory of pending) localStorage.setItem(key(victory),'true')
        pending.clear()
        state.storageNotice = ''
      } catch (error) {
        unavailable(error)
      }
    }
    return {level,won,demo,before,after}
  }
  return Object.assign(state,{result})
}

export const veyra = campaign('Veyra',veyraLevels,'dune3000')
export const korran = campaign('Korran',korranLevels,'spice2000.korran')
export const allLevels = [...veyra.levels,...korran.levels]
export const campaignFor = (level:Level) => 'korran' in level ? korran : veyra
export const {levels,unlocked} = veyra
export let storageNotice = veyra.storageNotice
export function campaignResult(level:Level,won:boolean,demo:boolean) {
  const result = campaignFor(level).result(level,won,demo)
  storageNotice = veyra.storageNotice
  return result
}
