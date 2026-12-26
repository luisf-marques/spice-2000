import { durations, height, width, isBuilding, isRecruit, siteSize, vehicles, type Armor, type Building, type Grid, type Recruit, type Weapon } from '../data/rules'

type Kind = Building | 'hq' | Recruit | 'crawler' | 'relay' | 'depot' | 'shelter' | 'workshop' | 'pump' | 'manifest'
  | 'eastHQ' | 'bunker' | 'camp' | 'radio' | 'valve' | 'link' | 'works'
const health = {forge:460,gantry:530,wagon:240,sled:125,reclaimer:360, motorPool:510, escortRig:365, bay:380, yard:550, carrier:315, engineer:75, truck:210, shelter:820, workshop:320, pump:480, manifest:220,
  hangar:360, lodge:380, eastHQ:950, bunker:1100, camp:680, radio:620, valve:380, link:550, works:560,
  wind:320, vault:230, mast:270, barrier:340, lancer:110, hq: 950, refinery: 450, barracks: 400, light:460, heavy:530, rifle:85, rocket:65, guard: 125, crawler: 240, raider: 105, rover:90, relay:450, depot:700, turret:240 }
export const step = .05
export class SiteJob {
  readonly total: number
  ticks: number
  constructor(readonly kind: keyof typeof durations, ready = false, readonly paidCrawler = false) {
    this.total = Math.round(durations[kind]/step)
    this.ticks = ready ? 0 : this.total
  }
  get construction() { return isBuilding(this.kind) }
  get progress() { return 1-this.ticks/this.total }
  get remaining() { return Math.ceil(this.ticks*step) }
}

export type Location = { cx: number, cy: number }
export type Stance = 'defensive' | 'aggressive' | 'hold' | 'retaliate'
export type Wreck = {p:number,expires:number,claim?:Entity}

export type Order =
  | { type:'deploy',p:number,angle:number }
  | { type:'repair',p:number,wreck:Wreck }
  | { type: 'move' | 'advance', p: number, squad?: Entity[] }
  | { type: 'harvest', p: number }
  | { type: 'attack' | 'escort' | 'capture', target: Entity }
  | { type:'overrun', target:Entity, p:number }
  | { type: 'return' | 'hold' | 'stop' }
export type Action = 'context' | 'advance' | 'escort' | 'return' | 'hold' | 'stop' | 'overrun'

export function hostileByDefault(kind: Kind) {
  return ['raider','turret','relay','depot','camp','bunker','valve','link','works'].includes(kind)
}

export class Entity {
  job?: SiteJob
  waiting: Recruit[] = []
  get production(): Recruit[] {
    const kind = this.job?.kind
    return kind && isRecruit(kind) ? [kind,...this.waiting] : this.waiting
  }
  sentryPost?: number
  autoTarget?: Entity
  stance: Stance = 'defensive'
  readonly attackers = new WeakMap<Entity,number>()
  pursuitOrigin?: number
  charging = false
  powered = true
  upgraded = false
  captured = false
  tooClose = false
  packed = false
  transition?: {toPacked:boolean,ticks:number,angle:number}
  facing = 0
  brace = 0
  repairTicks = 0
  get repairing() { return this.repairTicks>0 }
  get convertible() { return this.kind==='forge' || this.kind==='wagon' }
  get operational() { return this.hp > 0 && !this.job?.construction && !this.packed && !this.transition }
  hp: number
  max: number
  size: number
  cooldown = 0
  barrel = 0
  cargo = 0
  work = 0
  unloading = false
  field?: number
  manualField = false
  rally?: number
  order?: Order
  queue: Order[] = []
  next?: number
  progress = 0
  hit = 0
  angle = 0
  wait = 0
  constructor(public kind: Kind, public p: number, readonly grid: Grid, readonly hostile = hostileByDefault(kind),
      readonly armoredTransport = false) {
    this.max = this.hp = health[kind]
    this.size = isBuilding(kind) ? siteSize(kind) : ['hq','depot','eastHQ','bunker'].includes(kind) ? 3 :
      ['relay','shelter','workshop','pump','manifest','camp','valve','link','works','radio'].includes(kind) ? 2 : 1
    if (this.hostile) this.angle = Math.PI
  }
  get mobile() { return this.convertible ? this.packed : this.size === 1 && !isBuilding(this.kind) }
  get speed() {
    const order = this.order
    const squad = order && (order.type==='move' || order.type==='advance') && order.squad
    if (!squad) return this.travelSpeed
    let speed = this.travelSpeed
    for (const ally of squad) {
      const active = ally.order
      if (ally.hp>0 && active && (active.type==='move' || active.type==='advance') && active.squad===squad)
        speed = Math.min(speed,ally.travelSpeed)
    }
    return speed
  }
  private get travelSpeed() {
    if (this.kind==='raider' && !this.hostile) return 3.25
    return isRecruit(this.kind) || this.kind==='crawler' || this.kind==='forge' ? vehicles[this.kind].speed : 0
  }
  get fighter() { return !this.hostile && this.mobile && !!this.weapon }
  get combatVehicle() { return this.mobile && !this.infantry && !!this.weapon }
  rearExposure(cx:number,cy:number) {
    const dx = (cx-this.cx)*width, dy = (cy-this.cy)*height
    if (!this.combatVehicle || (!dx && !dy)) return 0
    return -(dx*Math.cos(this.angle)+dy*Math.sin(this.angle))/Math.hypot(dx,dy)
  }
  rearHit(cx:number,cy:number) { return this.rearExposure(cx,cy)>=Math.SQRT1_2-1e-9 }
  get weapon(): Weapon | undefined {
    if (this.kind==='engineer' || this.kind==='truck') return
    if (this.kind==='escortRig') return 'shield'
    if (this.kind==='wagon') return this.operational ? 'arc' : undefined
    if (this.kind==='sled') return 'bolt'
    if (this.kind==='raider' && !this.hostile) return 'burst'
    return isRecruit(this.kind) || this.kind==='turret' ? this.kind : undefined
  }
  get range() { return this.weapon ? vehicles[this.weapon].range : 0 }
  get attacker() { return this.hostile && this.mobile && !!this.weapon && this.sentryPost===undefined }
  get infantry() { return this.kind === 'rifle' || this.kind === 'rocket' || this.kind==='engineer' }
  get armor(): Armor {
    if (!this.mobile) return 'structure'
    if (this.infantry) return 'infantry'
    return this.armoredTransport || this.kind==='forge' || this.kind==='sled' || this.kind==='rover' || this.kind==='crawler' || this.kind==='carrier' || this.kind==='escortRig' ? 'heavy' : 'light'
  }
  get centerTile() { return this.grid.cell(Math.floor(this.cx),Math.floor(this.cy)) }
  get covered() { return this.infantry && !this.progress && this.grid.terrain(this.centerTile)==='rock' }
  get crushable() { return this.hostile && this.infantry && this.hp>0 && this.grid.terrain(this.centerTile)==='sand' }
  get canRally() { return !this.hostile && !this.packed && !this.transition && ['forge','refinery','barracks','light','heavy','yard','motorPool'].includes(this.kind) }
  covers(cx:number,cy:number) {
    const angle = Math.atan2((cy-this.cy)*height,(cx-this.cx)*width)
    return Math.cos(angle-this.facing)>=.5-1e-9
  }
  get harvestActivity() {
    if (this.kind !== 'crawler' || !this.work || this.next !== undefined) return
    // The return journey sets unloading too, but work only advances at the dock.
    if (this.unloading) return this.cargo ? 'unload' : undefined
    return 'drill'
  }
  get cells() { return this.grid.footprint(this.p, this.size) }
  get cx() { return this.grid.x(this.p) + this.size / 2 + (this.grid.x(this.next ?? this.p) - this.grid.x(this.p)) * this.progress }
  get cy() { return this.grid.y(this.p) + this.size / 2 + (this.grid.y(this.next ?? this.p) - this.grid.y(this.p)) * this.progress }
  get orders() { return this.order ? [this.order,...this.queue] : [] }
  setOrder(order?: Order) {
    if (order?.type==='hold' && this.fighter) this.stance = 'hold'
    else if (this.stance==='hold' && order) this.stance = 'defensive'
    if (this.order?.type==='repair') this.order.wreck.claim = undefined
    this.repairTicks = this.brace = 0
    if (this.charging) {
      this.next = undefined
      this.progress = 0
      this.charging = false
    }
    this.autoTarget = undefined
    this.pursuitOrigin = undefined
    this.order = order
    this.wait = this.work = 0
    this.unloading = false
    if (order?.type === 'harvest') {
      this.field = order.p
      this.manualField = true
    } else if (this.kind==='crawler' && order && order.type!=='return') {
      this.field = undefined
      this.manualField = false
    }
  }
  finish() { this.setOrder(this.queue.shift()) }
  face(cx: number, cy: number, rate: number, tolerance = .01) {
    const angle = Math.atan2((cy-this.cy)*height,(cx-this.cx)*width)
    const delta = Math.atan2(Math.sin(angle-this.angle),Math.cos(angle-this.angle))
    this.angle += Math.max(-rate*step,Math.min(rate*step,delta))
    return Math.abs(delta) <= rate*step+tolerance
  }
  gap(cx: number, cy: number) {
    const extent = (this.size-1)/2
    return Math.hypot(Math.max(0,Math.abs(cx-this.cx)-extent),Math.max(0,Math.abs(cy-this.cy)-extent))
  }
}
