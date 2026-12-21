import { durations, height, width, isBuilding, isRecruit, siteSize, vehicles, type Armor, type Building, type Grid, type Recruit, type Weapon } from '../data/rules'

type Kind = Building | 'hq' | Recruit | 'crawler' | 'raider' | 'relay' | 'depot' | 'shelter' | 'workshop' | 'pump' | 'manifest'
  | 'eastHQ' | 'bunker' | 'camp' | 'radio' | 'valve' | 'link' | 'works'
const health = { bay:380, yard:550, carrier:315, engineer:75, truck:210, shelter:820, workshop:320, pump:480, manifest:220,
  hangar:360, lodge:380, eastHQ:950, bunker:1100, camp:680, radio:620, valve:380, link:550, works:560,
  wind:320, vault:230, mast:270, barrier:340, lancer:110, hq: 950, refinery: 450, barracks: 400, light:460, heavy:530, rifle:85, rocket:65, guard: 125, crawler: 240, raider: 105, rover:90, relay:450, depot:700, turret:240 }
export const step = .05
export class SiteJob {
  readonly total: number
  ticks: number
  constructor(readonly kind: keyof typeof durations, ready = false) {
    this.total = Math.round(durations[kind]/step)
    this.ticks = ready ? 0 : this.total
  }
  get construction() { return isBuilding(this.kind) }
  get progress() { return 1-this.ticks/this.total }
  get remaining() { return Math.ceil(this.ticks*step) }
}

export type Location = { cx: number, cy: number }

export type Order =
  | { type: 'move' | 'advance' | 'harvest', p: number }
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
  charging = false
  powered = true
  upgraded = false
  captured = false
  tooClose = false
  get operational() { return this.hp > 0 && !this.job?.construction }
  hp: number
  max: number
  size: number
  cooldown = 0
  barrel = 0
  cargo = 0
  work = 0
  unloading = false
  field?: number
  rally?: number
  order?: Order
  queue: Order[] = []
  next?: number
  progress = 0
  hit = 0
  angle = 0
  wait = 0
  constructor(public kind: Kind, public p: number, readonly grid: Grid, readonly hostile = hostileByDefault(kind)) {
    this.max = this.hp = health[kind]
    this.size = isBuilding(kind) ? siteSize(kind) : ['hq','depot','eastHQ','bunker'].includes(kind) ? 3 :
      ['relay','shelter','workshop','pump','manifest','camp','valve','link','works','radio'].includes(kind) ? 2 : 1
    if (this.hostile) this.angle = Math.PI
  }
  get mobile() { return this.size === 1 && !isBuilding(this.kind) }
  get fighter() { return !this.hostile && this.mobile && !!this.weapon }
  get weapon(): Weapon | undefined {
    if (this.kind==='engineer' || this.kind==='truck') return
    return isRecruit(this.kind) || this.kind==='raider' || this.kind==='turret' ? this.kind : undefined
  }
  get range() { return this.weapon ? vehicles[this.weapon].range : 0 }
  get attacker() { return this.hostile && this.mobile && !!this.weapon && this.sentryPost===undefined }
  get infantry() { return this.kind === 'rifle' || this.kind === 'rocket' || this.kind==='engineer' }
  get armor(): Armor {
    if (!this.mobile) return 'structure'
    if (this.infantry) return 'infantry'
    return this.kind==='rover' || this.kind==='crawler' || this.kind==='carrier' ? 'heavy' : 'light'
  }
  get centerTile() { return this.grid.cell(Math.floor(this.cx),Math.floor(this.cy)) }
  get covered() { return this.infantry && !this.progress && this.grid.terrain(this.centerTile)==='rock' }
  get crushable() { return this.hostile && this.infantry && this.hp>0 && this.grid.terrain(this.centerTile)==='sand' }
  get canRally() { return !this.hostile && ['refinery','barracks','light','heavy','yard'].includes(this.kind) }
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
    if (this.charging) {
      this.next = undefined
      this.progress = 0
      this.charging = false
    }
    this.autoTarget = undefined
    this.order = order
    this.wait = this.work = 0
    this.unloading = false
    if (order?.type === 'harvest') this.field = order.p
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
