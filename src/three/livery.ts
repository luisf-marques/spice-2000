import type { Level } from '../data/rules'
import type { Entity } from '../sim/entity'

export const liveries = {
  veyra:    { paint:0x008a80, trim:0x51efcd, shell:0xe2cfaa, lamp:0x8bfff5 },
  korran:   { paint:0xcc3026, trim:0xff7540, shell:0x635962, lamp:0xff4d26 },
  meridian: { paint:0x6431b9, trim:0xffcd57, shell:0xb3b3ce, lamp:0xd3a4ff },
}
export type Faction = keyof typeof liveries

export function faction(level:Level, unit?:Pick<Entity,'kind'|'hostile'|'captured'>):Faction {
  if ('korran' in level) {
    if (!unit?.hostile || unit.captured) return 'korran'
    return level.tier<=3 ? 'veyra' : 'meridian'
  }
  if (!unit?.hostile || unit.captured && ['valve','link','works'].includes(unit.kind)) return 'veyra'
  return 'korran'
}
