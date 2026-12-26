export const width = 56, height = 40, capacity = 100
export const cost = { crawler:150, forge:300,gantry:450,wagon:260,sled:300,reclaimer:160, motorPool:300, raider:115, escortRig:235, hangar:220, lodge:250, bay:240, yard:280, carrier:260, engineer:105, truck:240, wind:120, vault:100, mast:150, barrier:40, retrofit:180, lancer:210,
  refinery:350, barracks:250, light:300, heavy:450, turret:260, rifle:70, rocket:140, guard:155, rover:300 }
export const productionLimit = 10
export const durations = { forge:8,gantry:11,wagon:7,sled:11,reclaimer:5, motorPool:8, raider:5, escortRig:9, hangar:6, lodge:7, bay:7, yard:8, carrier:10, engineer:6, truck:12, wind:4, vault:4, mast:6, barrier:2, retrofit:8, lancer:9,
  barracks:5, refinery:7, light:8, heavy:11, turret:7, rifle:5, rocket:8, guard:7, crawler:8, rover:11 }
export const vehicles = {
  forge:{speed:1.45,turn:3}, wagon:{speed:2,turn:4}, sled:{speed:1.65,turn:3},
  burst:{turn:7,tolerance:.12,range:3.6,cooldown:1.5,shotSpeed:14,radius:.48},
  shield:{turn:5,tolerance:.1,range:3.25,cooldown:1,shotSpeed:13,radius:.52},
  bolt:{turn:3,tolerance:.08,minRange:3,range:7,cooldown:2.6,shotSpeed:17,radius:.5},
  arc:{turn:5,tolerance:.12,range:5.5,cooldown:1.2,shotSpeed:15,radius:.48},
  escortRig: { speed:1.85, turn:4 },
  carrier: { speed:1.55, turn:4, tolerance:.1, range:3.25, cooldown:1.25, shotSpeed:12, radius:.52 },
  engineer: { speed:1.6, turn:8 },
  truck: { speed:1.55, turn:4 },
  lancer: { speed:2.9, turn:6, tolerance:.1, range:4.8, cooldown:1.5, shotSpeed:13, radius:.5 },
  rifle: { speed:1.55, turn:10, tolerance:.15, range:3.35, cooldown:.65, shotSpeed:16, radius:.48 },
  rocket: { speed:1.35, turn:6, tolerance:.12, range:5, cooldown:2.1, shotSpeed:9, radius:.52 },
  guard: { speed: 2.6, turn: 7, tolerance: .09, range: 4.5, cooldown: .85, shotSpeed: 14, radius: .48 },
  raider: { speed: 1.35, turn: 5, tolerance: .12, range: 3.6, cooldown: 1.1, shotSpeed: 11, radius: .48 },
  crawler: { speed: 2, turn: 4 },
  rover: { speed: 1.5, turn: 3, tolerance: .08, minRange: 2, range: 7, cooldown: 3, shotSpeed: 7, radius: .48, splash:1.5 },
  turret: { turn: 4, tolerance: .12, range: 5.5, cooldown: 1.4, shotSpeed: 15, radius: .48 }
}
export type Armor = 'infantry' | 'light' | 'heavy' | 'structure'
export type Weapon = Exclude<keyof typeof vehicles,'crawler'|'engineer'|'truck'|'escortRig'|'forge'|'wagon'|'sled'>
export const damage: Record<Weapon,Record<Armor,number>> = {
  burst:{infantry:12,light:11,heavy:7,structure:9},
  shield:{infantry:23,light:19,heavy:9,structure:12},
  bolt:{infantry:18,light:46,heavy:52,structure:110},
  arc:{infantry:38,light:32,heavy:13,structure:16},
  carrier: { infantry:26, light:24, heavy:12, structure:16 },
  lancer: { infantry:9, light:48, heavy:50, structure:10 },
  rifle:  { infantry:14, light:9,  heavy:3,  structure:4 },
  rocket: { infantry:9,  light:43, heavy:60, structure:52 },
  guard:  { infantry:30, light:22, heavy:8,  structure:10 },
  raider: { infantry:14, light:13, heavy:11, structure:13 },
  rover:  { infantry:68, light:44, heavy:15, structure:85 },
  turret: { infantry:32, light:21, heavy:14, structure:18 }
}
export const coverReduction = .25
export const buildings = ['wind','refinery','barracks','vault','light','mast','heavy','turret','barrier','bay','yard','hangar','lodge','reclaimer','motorPool','forge','gantry'] as const
export const recruits = ['rifle','rocket','guard','lancer','rover','carrier','engineer','truck','raider','escortRig','wagon','sled'] as const
export type Building = typeof buildings[number]
export type Recruit = typeof recruits[number]
export const producer = {raider:'forge',wagon:'forge',sled:'forge',escortRig:'motorPool',rifle:'barracks',rocket:'barracks',guard:'light',lancer:'light',rover:'heavy',carrier:'heavy',engineer:'barracks',truck:'yard'} as const
export const buildingNames = {forge:'Rolling Forge',gantry:'Rivet Gantry',reclaimer:'Reclamation Mill',motorPool:'Convoy Pool',hangar:'Survey Hangar',lodge:'Council Lodge',bay:'Repair Bay',yard:'Freight Yard',wind:'Wind Array',vault:'Spice Vault',mast:'Signal Mast',barrier:'Barricade',
  refinery:'Refinery',barracks:'Barracks',light:'Light Factory',heavy:'Heavy Factory',turret:'Gun Turret'}
export const prerequisite: Partial<Record<Building,Building>> = {forge:'refinery',gantry:'forge',reclaimer:'wind',motorPool:'forge',hangar:'heavy',lodge:'mast',bay:'heavy',yard:'light',refinery:'wind',barracks:'wind',vault:'refinery',
  mast:'barracks',light:'refinery',heavy:'light',turret:'light',barrier:'barracks'}
export const limits: Partial<Record<Building,number>> = {wind:2,turret:2,barrier:6}
export const generation = 100, refineryStorage = 500, vaultStorage = 600
export const demand: Record<Building|'wagon',number> = {forge:25,gantry:40,wagon:15,reclaimer:15,motorPool:25,hangar:10,lodge:10,bay:20,yard:20,wind:0,vault:0,barrier:0,refinery:30,barracks:15,light:25,mast:20,heavy:40,turret:15}
export function isBuilding(kind: string): kind is Building { return buildings.some(b => b===kind) }
export function isRecruit(kind: string): kind is Recruit { return recruits.some(r => r===kind) }
export function available(level: Level, kind: Building | Recruit) {
  if (level.id==='skirmish' && kind==='engineer') return false
  if ('korran' in level) {
    if (['light','heavy','turret','rover','guard','lancer','carrier','yard','truck','bay','hangar','lodge'].includes(kind)) return false
    if (kind==='engineer') return level.tier>=5
    if (kind==='gantry' || kind==='sled') return level.tier>=4
    if (kind==='motorPool' || kind==='escortRig' || kind==='wagon') return level.tier>=3
    if (kind==='mast' || kind==='rocket' || kind==='barrier') return level.tier>=2
    return true
  }
  if (['forge','gantry','sled','wagon','raider','escortRig','motorPool','reclaimer'].includes(kind)) return false
  if (level.id==='skirmish') return !['hangar','lodge','yard','truck'].includes(kind)
  if (kind==='hangar') return 'finale' in level
  if (kind==='lodge') return 'finale' in level && level.id!=='longWithdrawal'
  if (kind==='yard' || kind==='truck') return level.id==='emptyFreight' || 'finale' in level
  if (kind==='engineer') return level.id==='brassGauge' || level.id==='emptyFreight' || 'finale' in level
  if (kind==='bay' || kind==='carrier') return 'operation' in level
  if (kind==='rover' || kind==='heavy' || kind==='turret' || kind==='lancer' || kind==='barrier') return level.id==='spiceWar' || 'operation' in level
  if (kind==='rocket' || kind==='light' || kind==='guard' || kind==='mast') return level.id!=='firstLight'
  return true
}
export const siteSize = (kind: Building) => kind==='turret' || kind==='barrier' || kind==='vault' ? 1 : 2
export type Terrain = 'rock' | 'ridge' | 'sand'

export function grid(cols: number, rows: number, surface: (i: number,j: number) => Terrain) {
  const cell = (i: number,j: number) => j*cols+i
  const x = (p: number) => p%cols
  const y = (p: number) => Math.floor(p/cols)
  const distance = (a: number,b: number) => Math.hypot(x(a)-x(b),y(a)-y(b))
  const terrain = (p: number) => surface(x(p),y(p))
  const footprint = (p: number,size: number) =>
    Array.from({length:size*size},(_,i) => p+i%size+cols*Math.floor(i/size))
  return {cols,rows,cell,x,y,distance,terrain,footprint}
}
export type Grid = ReturnType<typeof grid>
export type Attacker = 'raider' | 'rifle' | 'rocket'
export type Wave = { at: number, lanes: number[], roster: Attacker[] }
type Stronghold = {
  depot: number
  turrets: number[]
  sentries: [Attacker,number][]
  routes: number[][]
  spring: { p: number, amount: number, interval: number }
}
export type KorranId = 'redDust'|'tollOfIron'|'lastTrain'|'boneMarket'|'twoReceipts'|'defaultDebt'|'rearGuard'|'witnessStones'|'charterGate'
type BaseLevel = {
  wind: -1 | 1
  grid: Grid
  hq: number
  guards: number[]
  credits: number
  stock: ReadonlyMap<number,number>
  fields: number[]
  camera: [number,number]
}
export type KorranLevel = BaseLevel & Stronghold & {
  korran:true
  id:KorranId
  tier:number
  patrol:{first:number,interval:number,roster:Attacker[],limit:number}
  start:[Building|Recruit|'crawler',number][]
  sites:number[]
}
export type SkirmishLevel = BaseLevel & Stronghold & {
  id:'skirmish'
  arena:'Narrows'|'Twin Basins'
  survival:boolean
  adaptive:boolean
  start:KorranLevel['start']
  patrol:KorranLevel['patrol']
} & ({korran:true,tier:number} | {veyra:true})
export type Level = CampaignLevel | SkirmishLevel
export function crawlerLimit(level:Level) {
  if (level.id==='skirmish' || 'finale' in level) return 4
  if ('korran' in level) return level.tier<=3 ? 2 : level.tier<=6 ? 3 : 4
  return 'operation' in level ? 3 : 2
}
export type CampaignLevel = KorranLevel | BaseLevel & ({
  id: 'firstLight'
  quota: number
  waves: Wave[]
} | Stronghold & {
  id: 'brokenSignal'
  relay: number
  patrol: { first: number, interval: number, roster: Attacker[], limit: number }
} | Stronghold & {
  id: 'spiceWar'
  dispatch: number
  refinery: number
  crawler: number
  enemyFields: number[]
  raid: { cost: number, count: number, limit: number }
} | Stronghold & {
  operation: true
  patrol: { first: number, interval: number, roster: Attacker[], limit: number }
  start: [Building | Recruit | 'crawler',number][]
} & ({
  id:'dryCrossing'
  shelter:number
  workshops:number[]
} | {
  id:'brassGauge'
  pump:number
  manifest:number
  gate:number
} | {
  id:'emptyFreight'
  yard:number
  roads:number[][]
} | {finale:true} & ({
  id:'longWithdrawal'
  reserves:number
  columns: {start:number, destination:number, departure:number}[]
  decoy:number
} | {
  id:'nineKeys'
  valves:number[]
  transmitter:number
  radio:number
} | {
  id:'commonMeasure'
  eastHQ:number
  eastCredits:number
  link:number
  works:number
  radio:number
})
)
)
