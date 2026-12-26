import { available, buildingNames, capacity, cost, crawlerLimit, demand, generation, isBuilding, isRecruit, limits, prerequisite, producer, productionLimit, refineryStorage, siteSize, vaultStorage, vehicles, type Attacker, type Building, type Level, type Recruit, type Weapon } from '../data/rules'
import { Entity, hostileByDefault, SiteJob, step, type Action, type Location, type Order, type Stance, type Wreck } from './entity'
import { navigation } from './navigation'
import { Tactics } from './tactics'
import { defendedRoute, Strategy } from './strategy'
import { chooseTarget, impact, shielding } from './combat'
import { Operation } from './operation'
import { Korran } from './korran'
import { ActOne } from './actOne'
import { Skirmish } from './skirmish'

export type MissionEvent = 'pack' | 'unfold' | 'repair' | 'sandworm' | 'breach' | 'foundation' | 'built' | 'training' | 'ready' | 'replacement' | 'loaded' | 'miss' |
  'empty' | 'delivery' | 'quota' | 'fire' | 'siege' | 'enemyFire' | 'impact' | 'wreck' |
  'collapse' | 'move' | 'escort' | 'attack' | 'harvest' | 'reject' | 'infantryOrder' | 'rifleFire' | 'rocketFire' | 'casualty' | 'charge' | 'crush'

export type Shot = {
  shooter: Entity
  weapon: Weapon
  hostile: boolean
  angle: number, barrel: number
  sx: number, sy: number, tx: number, ty: number
  duration: number, progress: number
}

function aim(shooter: Entity, target: Entity, weapon: Shot['weapon']) {
  const {cx,cy,next,kind} = target
  if (weapon === 'rover' || next === undefined || !target.progress ||
      (!isRecruit(kind) && kind !== 'crawler' && kind!=='forge'))
    return {tx:cx,ty:cy}
  const flight = Math.hypot(cx-shooter.cx,cy-shooter.cy)/vehicles[weapon].shotSpeed
  const dx = target.grid.x(next)+.5-cx, dy = target.grid.y(next)+.5-cy
  // Never predict past a waypoint: the target may stop or change course there.
  const lead = Math.min(1,.5*flight*target.speed/Math.hypot(dx,dy))
  return {tx:cx+dx*lead,ty:cy+dy*lead}
}

export const wormWarning = 8
const wormCooldown = Math.round(90/step)
type Encounter = { p: number, strike: number, victim?: Entity }

export class Mission {
  readonly operation?: Operation
  readonly korran?: Korran
  readonly skirmish?: Skirmish
  readonly chapter: ActOne | Operation | Korran | Skirmish
  get industrial() { return 'korran' in this.level }
  get goals() { return this.skirmish?.goals ?? this.objectives?.goals }
  salvage = 0
  wrecks: Wreck[] = []
  get objectives() { return this.korran ?? this.operation }
  get dispatchMarker() { return this.chapter instanceof ActOne ? this.chapter.dispatch : undefined }
  readonly hq: Entity
  units: Entity[] = []
  deposits: Map<number,number>
  private funds: number
  private eastern = 0
  eastSupply = 0
  eastLoad = 0
  get split() { return this.level.id==='commonMeasure' && !this.operation?.finale?.linked }
  private east(p:number) { return this.split && this.level.grid.x(p)>=this.level.grid.cols/2 }
  budget(p:number) { return this.east(p) ? this.eastern+(this.easternStorage ? this.stored : 0) : this.credits }
  get activeHQ() { return this.hq.hp>0 ? this.hq : this.find('eastHQ') ?? this.hq }
  private uniteCommands() {
    this.funds += this.eastern
    this.eastern = 0
    this.updateGrid()
  }
  stored = 0
  storageLoss = 0
  private get easternStorage() {
    return this.split && this.east(this.find('refinery')?.p ?? this.hq.p)
  }
  get credits() { return this.funds+(this.easternStorage ? 0 : this.stored) }
  get storage() {
    return (this.find('refinery')?.operational ? refineryStorage : 0) +
      (this.find('vault')?.operational ? vaultStorage : 0)
  }
  private spend(amount: number, p:number) {
    const spice = this.east(p)===this.easternStorage ? Math.min(amount,this.stored) : 0
    this.stored -= spice
    if (this.east(p)) this.eastern -= amount-spice
    else this.funds -= amount-spice
  }
  supply = 0
  load = 0
  get radarOnline() {
    const mast = this.find('mast')
    return !!mast?.operational && mast.powered
  }
  private updateGrid() {
    const sites = this.units.filter(u => !u.hostile && u.operational && (isBuilding(u.kind) || u.kind==='wagon'))
    const grid = (local:Entity[])=>{
      const supply = local.filter(u=>u.kind==='wind').length*generation
      let remaining = supply, load = 0
      for (const kind of ['refinery','barracks','light','forge','mast','reclaimer','motorPool','turret','wagon','heavy','gantry','bay','yard','hangar','lodge'] as const) {
        for (const site of local) if (site.kind===kind) {
          load += demand[kind]
          site.powered = remaining>=demand[kind]
          if (site.powered) remaining -= demand[kind]
        }
      }
      return {supply,load}
    }
    const west = grid(sites.filter(u=>!this.east(u.p)))
    const east = grid(sites.filter(u=>this.east(u.p)))
    this.supply = west.supply
    this.load = west.load
    this.eastSupply = east.supply
    this.eastLoad = east.load
    const overflow = Math.max(0,this.stored-this.storage)
    this.stored -= overflow
    this.storageLoss += overflow
  }
  private nav: ReturnType<typeof navigation>
  keepTogether = false
  route(start:number,end:number) {
    return this.nav.route(start,end,this.blocked)
  }
  routeDefenses(route:number[]) {
    return defendedRoute(route,this.units,this.nav,this.blocked)
  }
  private tactics: Tactics
  private strategy: Strategy
  private ticks = 0
  private nextWorm = wormCooldown
  private wormTurn = 0
  private encounter?: Encounter
  get worm() { return this.result ? undefined : this.encounter }
  lastTarget?: Entity
  delivered = 0
  enemyReserve = 0
  get enemyIncome() {
    const {level} = this
    if (level.id!=='spiceWar' || !this.find('refinery',true)) return false
    const crawler = this.find('crawler',true)
    return !!crawler && (crawler.cargo>0 || level.enemyFields.some(p=>this.deposits.get(p)))
  }
  get raidLanes() {
    if (this.result) return new Set<number>()
    if (this.level.id!=='firstLight') return this.strategy.lanes(this.time)
    const wave = this.level.waves[this.wave-1]
    return new Set(wave && this.time-wave.at<8 && this.approaching ? wave.lanes.map(y => y<10 ? 0 : 1) : [])
  }
  get raidWarning() {
    const lanes = this.raidLanes
    return lanes.size===2 ? 'Both passes' : lanes.has(0) ? 'North pass' : lanes.has(1) ? 'South pass' : ''
  }
  time = 0
  wave = 0
  feedback = ''
  result: 'won' | 'lost' | undefined
  shots: Shot[] = []
  blocked = new Set<number>()
  private incoming: {kind:Attacker, p:number, route:number[]}[] = []
  private lastShot = -Infinity
  get recentFire() { return this.time-this.lastShot < 5 }
  get approaching() {
    return this.incoming.length > 0 || this.units.some(u => u.attacker)
  }
  constructor(readonly level: Level, private emit: (event: MissionEvent, source?: Location, producer?: Entity, shot?: Shot) => void = () => {}, seed = Math.floor(Math.random()*2**32)) {
    this.nav = navigation(level.grid)
    this.tactics = new Tactics(level,this.nav)
    this.strategy = new Strategy(level,this.nav,seed)
    this.deposits = new Map(level.stock)
    this.funds = level.credits
    if (level.id==='commonMeasure') this.eastern = level.eastCredits
    this.hq = this.add('hq',level.hq)
    for (const p of level.guards) this.add('guard',p)
    if (level.id==='skirmish') {
      this.chapter = this.skirmish = new Skirmish(level,this)
      for (const [kind,p] of level.start) this.add(kind,p,false)
      this.updateGrid()
    } else if ('operation' in level || 'korran' in level) {
      const exits = (site:Entity) => {
        const busy = this.busy()
        return [...new Set(this.exits(site))].filter(p => !busy.has(p))
      }
      const spawn = this.add.bind(this)
      if ('korran' in level) this.chapter = this.korran = new Korran(level,this,spawn,exits)
      else this.chapter = this.operation = new Operation(level,this,spawn,exits)
      this.updateGrid()
    } else this.chapter = new ActOne(level,this)
    if (level.id!=='firstLight' && (level.id==='skirmish' ? !level.survival : !('korran' in level))) {
      if (level.id === 'brokenSignal') this.add('relay',level.relay)
      else if (level.id==='spiceWar') {
        this.add('refinery',level.refinery,true)
        this.add('crawler',level.crawler,true)
      }
      this.add(level.id==='commonMeasure'?'bunker':'depot',level.depot)
      for (const p of level.turrets) this.add('turret',p)
      for (const [kind,p] of level.sentries) {
        const sentry = this.add(kind,p,true)
        sentry.sentryPost = p
        this.tactics.enlist(sentry)
      }
    }
  }
  private add(kind: Entity['kind'],p: number,hostile = hostileByDefault(kind)) {
    const unit = new Entity(kind,p,this.level.grid,hostile,kind==='truck' && this.level.id==='lastTrain' && !hostile)
    if (kind==='wagon') unit.packed = true
    if ('korran' in this.level && unit.attacker) this.tactics.enlist(unit)
    this.units.push(unit)
    if (!unit.mobile) for (const q of unit.cells) this.blocked.add(q)
    return unit
  }
  find(kind: Entity['kind'],hostile = hostileByDefault(kind)) {
    return this.units.find(u => u.kind === kind && u.hostile === hostile && u.hp > 0)
  }
  get underAttack() {
    if (this.level.id !== 'firstLight') return !!this.shots.length || this.units.some(u => u.cooldown > 0)
    return this.approaching || this.shots.some(s => s.hostile)
  }
  private busy(except?: Entity, victim?: Entity) {
    const occupied = new Set<number>()
    for (const u of this.units) if (u !== except && u.mobile) {
      if (u!==victim) occupied.add(u.p)
      if (u.next !== undefined) {
        occupied.add(u.next)
        for (const p of this.nav.corners(u.p,u.next)) occupied.add(p)
      }
    }
    return occupied
  }
  private exits(u: Entity) {
    return u.cells.flatMap(p => this.nav.neighbors[p]).filter(q => !this.blocked.has(q))
  }
  canDeploy(p:number,truck:Entity) {
    const busy = this.busy(truck)
    return this.level.grid.footprint(p,2).every(q=>this.nav.passable(q) && !this.blocked.has(q) && !busy.has(q))
  }
  pack(u:Entity) {
    if (!this.industrial || !u.convertible || u.hostile || !u.operational || !this.units.includes(u)) return 'Select a deployed Forge or wagon'
    u.transition = {toPacked:true,ticks:80,angle:u.angle}
    u.powered = false
    this.updateGrid()
    this.emit('pack',u)
    return ''
  }
  deploymentExit(u:Entity,p:number) {
    const {footprint,y} = this.level.grid
    const area = footprint(p,u.kind==='forge' ? 2 : 1)
    const busy = this.busy(u)
    return area.flatMap(q=>this.nav.neighbors[q]).sort((a,b)=>y(b)-y(a))
      .find(q=>!area.includes(q) && !this.blocked.has(q) && !busy.has(q))
  }
  deploymentError(u:Entity,p:number) {
    if (!this.industrial || !u.convertible || !u.packed || u.transition || u.hostile || !this.units.includes(u)) return 'Select a packed Forge or wagon'
    const {grid,fields} = this.level
    const size = u.kind==='forge' ? 2 : 1
    const area = grid.footprint(p,size)
    if (grid.x(p)+size>grid.cols || area.some(q=>!this.nav.passable(q) || grid.terrain(q)!=='rock' || this.deposits.has(q)))
      return 'Deploy on clear rock'
    const busy = this.busy(u)
    if (area.some(q=>this.blocked.has(q) || busy.has(q))) return 'Site occupied'
    const open = this.nav.reachable(fields[0],new Set([...this.blocked,...area]))
    const exit = this.deploymentExit(u,p)
    if (exit===undefined || !open.has(exit)) return 'Leave a clear exit'
    if (fields.some(q=>!open.has(q)) || this.units.some(v=>v!==u && (v.mobile && !v.transition ?
      !open.has(v.p) : !this.exits(v).some(q=>open.has(q))))) return 'Leave an access route'
    return ''
  }
  deploy(u:Entity,p:number,angle=0) {
    const error = this.deploymentError(u,p)
    if (error) return error
    u.queue = []
    u.setOrder({type:'deploy',p,angle})
    if (!u.progress) u.next = undefined
    if (u.p===p && !u.progress) this.unfold(u,angle)
    return ''
  }
  private unfold(u:Entity,angle:number) {
    u.setOrder()
    u.transition = {toPacked:false,ticks:80,angle}
    u.size = u.kind==='forge' ? 2 : 1
    for (const p of u.cells) this.blocked.add(p)
    this.emit('unfold',u)
  }
  cancelTransition(u:Entity) {
    if (!u.transition) return
    if (!u.transition.toPacked) {
      for (const p of u.cells) this.blocked.delete(p)
      u.size = 1
    }
    u.transition = undefined
    this.updateGrid()
  }
  private transform(u:Entity) {
    const change = u.transition!
    if (--change.ticks) return
    if (change.toPacked) {
      for (const p of u.cells) this.blocked.delete(p)
      u.size = 1
    } else {
      u.facing = u.angle = change.angle
      for (const site of this.units) if (site.rally!==undefined && this.blocked.has(site.rally)) site.rally = undefined
    }
    u.packed = change.toPacked
    u.transition = undefined
    this.updateGrid()
  }
  replenishes(p: number) {
    return this.level.id !== 'firstLight' && this.level.spring.p === p
  }
  price(kind: Building, p=this.activeHQ.p) {
    const emergency = kind==='refinery' || (kind==='wind' && !this.units.some(u=>u.kind==='wind' && this.east(u.p)===this.east(p)))
    return emergency && this.budget(p) < cost[kind] ? 0 : cost[kind]
  }
  buildError(kind: Building, p?:number) {
    if (!available(this.level,kind)) return 'Unavailable in this mission'
    const site = this.find(kind,false)
    const limit = limits[kind]
    if (limit) {
      if (this.units.filter(u => u.kind===kind && !u.hostile && u.hp>0).length>=limit)
        return `Limit: ${limit}`
    } else if (site) return site.job?.construction ? 'Under construction' : 'Already built'
    const needs = prerequisite[kind]
    if ((kind==='yard' || kind==='hangar') && !this.find('mast')?.operational) return 'Requires Signal Mast'
    if (kind==='lodge' && !this.find('radio')) return 'Requires clan radio'
    if (needs && !this.find(needs,false)?.operational) return `Requires ${buildingNames[needs]}`
    if (p===undefined && this.level.id==='commonMeasure')
      return [this.hq,this.find('eastHQ')].some(u=>u && u.hp>0 && this.budget(u.p)>=this.price(kind,u.p)) ? '' : 'Insufficient credits'
    const tile = p ?? this.hq.p
    return this.budget(tile) < this.price(kind,tile) ? (this.split ? 'Insufficient local credits' : 'Insufficient credits') : ''
  }
  buildable(p: number) {
    const {terrain,x,cols} = this.level.grid
    if (this.level.id==='commonMeasure') return terrain(p)==='rock' &&
      (!this.split || (x(p)<cols/2 ? this.hq.hp>0 : !!this.find('eastHQ')))
    return terrain(p)==='rock' && (this.level.id==='firstLight' || this.level.id==='brokenSignal' || x(p)<cols/2) &&
      !(this.level.id==='brassGauge' && this.level.grid.distance(this.level.gate,p)<=1.5)
  }
  invalid(kind: Building, p: number) {
    const {footprint,x,cols} = this.level.grid
    const {passable,reachable,neighbors} = this.nav
    const error = this.buildError(kind,p)
    if (error) return error
    if (x(p)+siteSize(kind)>cols) return 'Outside map'
    const area = footprint(p,siteSize(kind)), busy = this.busy()
    if (area.some(q => !passable(q) || !this.buildable(q)))
      return this.level.id==='commonMeasure' ? 'Build on an active command’s rock shelf' : 'Build on the western rock shelf'
    if (this.split && kind==='wind' && this.units.some(u=>u.kind==='wind' && this.east(u.p)===this.east(p)))
      return 'One Wind Array per command until linked'
    if (area.some(q => this.blocked.has(q) || busy.has(q))) return 'Site occupied'
    const open = reachable(this.level.fields[0],new Set([...this.blocked,...area]))
    if (!area.some(a => neighbors[a].some(b => open.has(b))) ||
        this.units.some(u => !u.mobile || u.transition ? !this.exits(u).some(b => open.has(b)) : !open.has(u.p)))
      return 'Leave an access route'
    return ''
  }
  build(kind: Building, p: number) {
    const reason = this.invalid(kind,p)
    if (reason) return reason
    this.spend(this.price(kind,p),p)
    const site = this.add(kind,p,false)
    site.job = new SiteJob(kind)
    for (const u of this.units) if (u.rally !== undefined && this.blocked.has(u.rally)) u.rally = undefined
    this.emit('foundation',site)
    return ''
  }
  get crawlers() { return this.units.filter(u=>u.kind==='crawler' && !u.hostile && u.hp>0) }
  crawlerError() {
    const site = this.find('refinery')
    if (!site?.operational) return 'Requires completed Refinery'
    if (!site.powered) return 'No power'
    if (site.job) return site.job.ticks ? 'Refinery busy' : 'Exit blocked'
    const count = this.crawlers.length
    if (!count) return 'Free replacement pending'
    if (count>=crawlerLimit(this.level)) return 'Fleet limit reached'
    return this.budget(site.p)<cost.crawler ? 'Insufficient credits' : ''
  }
  buildCrawler() {
    const error = this.crawlerError()
    if (error) return error
    const site = this.find('refinery')!
    this.spend(cost.crawler,site.p)
    site.job = new SiteJob('crawler',false,true)
    this.emit('foundation',site)
    return ''
  }
  private spawn(site: Entity, kind: Recruit | 'crawler') {
    const {x,y} = this.level.grid
    const busy = this.busy()
    const p = this.exits(site).sort((a,b) => y(b)-y(a)).find(q => !busy.has(q))
    if (p === undefined) return false
    const u = this.add(kind,p,false)
    u.angle = Math.atan2(y(p)+.5-site.cy,x(p)+.5-site.cx)
    const rally = site.rally
    if (rally !== undefined && !this.blocked.has(rally)) {
      if (kind === 'crawler' && (this.deposits.get(rally) || this.replenishes(rally))) u.setOrder({type:'harvest',p:rally})
      else if (!this.deposits.has(rally) || isRecruit(kind)) u.setOrder({type:'move',p:rally})
    }
    this.emit(kind==='crawler' && !site.job?.paidCrawler ? 'replacement' : 'ready',u,site)
    return true
  }
  private progressSite(site: Entity) {
    const job = site.job
    if (site.packed || site.transition || (job?.kind==='sled' && this.recruitLock('sled'))) return
    if (!site.powered && !job?.construction) return
    if (job && job.ticks > 0) job.ticks--
    if (job && !job.ticks) {
      if (isBuilding(job.kind)) {
        site.job = undefined
        this.emit('built',site)
        if (job.kind === 'refinery' && !this.find('crawler') && !this.spawn(site,'crawler'))
          site.job = new SiteJob('crawler',true)
      } else if (job.kind==='retrofit') {
        site.upgraded = true
        site.job = undefined
        this.emit('built',site)
      } else if (this.spawn(site,job.kind)) site.job = undefined
    }
    if (site.kind === 'refinery' && !site.job && !this.find('crawler'))
      site.job = new SiteJob('crawler')
    if (site.waiting.length) this.startNext(site)
  }
  recruitPrice(kind: Recruit) {
    return kind==='truck' && this.operation?.discount ? cost.truck/2 : cost[kind]
  }
  recruitLock(kind: Recruit) {
    if (kind==='sled') {
      const gantry = this.find('gantry')
      if (!gantry?.operational || !gantry.powered) return 'Requires powered Rivet Gantry'
    }
    if (kind==='lancer' && !this.find('light')?.upgraded) return 'Retrofit Light Factory first'
    if (kind==='carrier' && !this.find('bay')?.operational) return 'Requires Repair Bay'
    if (kind==='engineer' && !this.find('mast')?.operational) return 'Requires Signal Mast'
    return ''
  }
  wagonLimit() {
    const queued = this.find('forge')?.production.filter(k=>k==='wagon').length ?? 0
    return queued+this.units.filter(u=>u.kind==='wagon' && u.hp>0 && !u.hostile).length>=2
  }
  private startNext(site: Entity) {
    const kind = site.waiting[0]
    if (!site.powered || site.job || !kind || this.recruitLock(kind) || this.budget(site.p) < this.recruitPrice(kind)) return
    site.waiting.shift()
    this.spend(this.recruitPrice(kind),site.p)
    if (kind==='truck' && this.operation) this.operation.discount = false
    site.job = new SiteJob(kind)
    this.emit(site.kind==='barracks' ? 'training' : 'foundation',site)
  }
  retrofitError() {
    const site = this.find('light')
    if (!available(this.level,'lancer') || !site?.operational) return 'Requires Light Factory'
    if (site.upgraded) return 'Already upgraded'
    if (!site.powered) return 'Needs power'
    if (site.job || site.waiting.length) return 'Factory busy'
    return this.budget(site.p)<cost.retrofit ? 'Insufficient credits' : ''
  }
  retrofit() {
    const error = this.retrofitError()
    if (error) return error
    const site = this.find('light')!
    this.spend(cost.retrofit,site.p)
    site.job = new SiteJob('retrofit')
    this.emit('foundation',site)
    return ''
  }
  train(kind: Recruit = 'rifle') {
    if (!available(this.level,kind)) return 'Unavailable in this mission'
    const site = this.find(producer[kind])
    const name = buildingNames[producer[kind]]
    if (!site) return `Build ${name} first`
    if (site.packed || site.transition) return 'Deploy Rolling Forge first'
    if (kind==='wagon' && this.wagonLimit()) return 'Limit: 2 Spur Wagons'
    if (!site.operational) return `${name} under construction`
    const lock = this.recruitLock(kind)
    if (lock) return lock
    if (site.production.length >= productionLimit) return `Queue full (${productionLimit})`
    site.waiting.push(kind)
    this.startNext(site)
    return ''
  }
  cancel(kind: Recruit) {
    const site = this.find(producer[kind])
    const index = site?.waiting.lastIndexOf(kind) ?? -1
    if (!site || index < 0) return `No waiting ${kind} to cancel`
    site.waiting.splice(index,1)
    this.startNext(site)
    return ''
  }
  setStance(group:Entity[], stance:Stance) {
    for (const u of group) {
      if (!u.fighter || u.hp<=0) continue
      u.stance = stance
      u.autoTarget = undefined
      u.pursuitOrigin = undefined
      if (stance==='hold') {
        u.queue = []
        u.setOrder({type:'hold'})
      } else if (u.order?.type==='hold' || u.order?.type==='stop') u.setOrder()
      if (!u.order || stance==='hold') {
        if (!u.progress) u.next = undefined
        u.wait = 0
      }
    }
  }
  command(group: Entity[], p: number, target?: Entity, action: Action = 'context', append = false) {
    this.feedback = ''
    const site = group[0]
    const {distance} = this.level.grid
    if (action === 'context' && group.length === 1 && site.canRally) {
      if (!this.nav.reachable(this.level.fields[0],this.blocked).has(p)) return 'Choose a reachable rally point'
      site.rally = p
      this.emit('move')
      return ''
    }
    const mobile = group.filter(u => u.mobile && !u.transition && !u.hostile && u.hp > 0)
    if (!mobile.length) return 'Select a mobile unit'
    const wreck = action==='context' && !target && this.wrecks.find(w=>w.p===p)
    const vehicle = wreck && mobile.find(u=>!u.infantry && u.hp<u.max)
    if (wreck && vehicle) {
      if (wreck.claim && wreck.claim!==vehicle) return 'Wreck already claimed'
      vehicle.queue = []
      vehicle.setOrder({type:'repair',p,wreck})
      if (!vehicle.progress) vehicle.next = undefined
      wreck.claim = vehicle
      this.emit('move',vehicle)
      return ''
    }
    if (action === 'escort' && (!target || target.hostile)) return 'Choose a friendly unit or structure'
    const orders = new Map<Entity,Order>()
    if (action==='overrun') {
      if (!target?.crushable || !this.units.includes(target)) return 'Choose enemy infantry on sand'
      const tile = target.centerTile
      const rover = mobile.filter(u => u.kind==='rover')
        .sort((a,b) => distance(a.p,tile)-distance(b.p,tile))[0]
      if (!rover) return 'Select a Siege Rover'
      if (this.units.some(u => u!==rover && u.orders.some(o => o.type==='overrun' && o.p===tile)))
        return 'Another Rover has this target'
      orders.set(rover,{type:'overrun',target,p:tile})
    }
    const moving: Entity[] = []
    for (const u of mobile) {
      if (action === 'stop' || action === 'hold') orders.set(u,{type:action})
      else if (action === 'return' || (action === 'context' && u.kind === 'crawler' && target?.kind === 'refinery' && !target.hostile)) {
        const refinery = this.find('refinery')
        if (u.kind === 'crawler' && refinery?.operational && refinery.powered) orders.set(u,{type:'return'})
      } else if (action==='context' && target?.hostile && target.captured) {
        return 'Already secured'
      } else if (action==='context' && target?.hostile && this.objectives?.canCapture(target) &&
          mobile.some(unit => unit.kind==='engineer')) {
        if (u.kind==='engineer') orders.set(u,{type:'capture',target})
      } else if (action === 'context' && target?.hostile) {
        if (target.kind==='link') {
          if (u.fighter) moving.push(u)
          continue
        }
        if (target.kind==='works' && !this.operation?.canCapture(target)) return 'Restore the link and destroy the bunker first'
        if (['pump','manifest','valve','works'].includes(target.kind)) return 'Use a Field Engineer to capture this site intact'
        if (u.fighter) orders.set(u,{type:'attack',target})
      } else if (action==='context' && this.korran && u.kind==='truck' &&
          (target?.kind==='shelter' || target?.kind==='radio')) {
        orders.set(u,{type:'move',p:target.p})
      } else if (action==='context' && target?.kind==='bay' && !u.infantry) {
        orders.set(u,{type:'move',p:target.p})
      } else if (target && (action === 'escort' || (action === 'context' && !target.hostile && (target.kind === 'crawler' || target.kind==='truck' || target.size > 1)))) {
        if (u.fighter && target !== u) orders.set(u,{type:'escort',target})
      } else if (action === 'context' && u.kind === 'crawler' && (this.deposits.get(p) || this.replenishes(p))) {
        orders.set(u,{type:'harvest',p})
      } else if (action === 'context' || (action === 'advance' && u.fighter)) {
        moving.push(u)
      }
    }
    if (moving.length) {
      const link = action==='context' && target?.kind==='link'
      if (!link && (!this.nav.passable(p) || this.blocked.has(p))) return 'Route blocked'
      const busy = this.busy()
      for (const u of moving) busy.delete(u.p)
      const squad = this.keepTogether && moving.length>1 ? moving : undefined
      // Independent attack-move keeps the existing center-first combat deployment.
      const independent = action==='advance' && !squad
      const open = this.nav.reachable(this.level.fields[0],this.blocked)
      if (!link && !open.has(p)) return 'Route blocked'
      const {x,y} = this.level.grid
      const origins = moving.map(u=>{
        const last = append ? u.orders.at(-1) : undefined
        return last && 'p' in last ? last.p : u.next ?? u.p
      })
      const dx = x(p)-origins.reduce((sum,q)=>sum+x(q),0)/moving.length
      const dy = y(p)-origins.reduce((sum,q)=>sum+y(q),0)/moving.length
      const slots = independent ? [...open].filter(q=>!busy.has(q)).sort((a,b)=>distance(a,p)-distance(b,p)).slice(0,moving.length)
        : this.nav.formation(p,moving.length,this.blocked,busy,dx,dy)
      if (!slots.length) return 'Route blocked'
      // Match translated positions to compact slots so units don't swap flanks.
      for (const [i,u] of moving.entries()) {
        if (!slots.length) break
        const error = (q:number) => (x(q)-x(origins[i])-dx)**2+(y(q)-y(origins[i])-dy)**2
        const best = independent ? slots[0] : slots.reduce((a,b)=>error(a)<=error(b) ? a : b)
        slots.splice(slots.indexOf(best),1)
        orders.set(u,{type:action==='advance' ? 'advance' : 'move',p:best,squad})
      }
    }
    if (!orders.size) return action === 'return' ? 'Select a crawler with a working refinery' : 'Select a combat unit'
    const queue = append && action !== 'stop' && action !== 'hold'
    if (queue && [...orders.keys()].some(u => u.queue.length >= 16)) return 'Queue full: 16 pending orders'
    for (const [u,order] of orders) {
      if (queue && u.order && !['stop','hold'].includes(u.order.type)) u.queue.push(order)
      else {
        u.queue = []
        u.setOrder(order)
        if (!u.progress) u.next = undefined
      }
    }
    const types = [...orders.values()].map(o => o.type)
    const cue = types.includes('attack') || types.includes('advance') || types.includes('overrun') ? 'attack' :
      types.includes('harvest') || types.includes('return') ? 'harvest' : types.includes('escort') ? 'escort' : 'move'
    const leader = action === 'stop' || action === 'hold' ? undefined : orders.keys().next().value
    this.emit(leader?.infantry ? 'infantryOrder' : cue,leader)
    if (orders.size < mobile.length) this.feedback = action==='overrun' ? 'Nearest Rover assigned' : 'Only compatible units accepted this order'
    return ''
  }
  private walk(u: Entity, goals: number[]) {
    if (u.wait > 0) return
    u.next = this.nav.nextStep(u.p,goals,this.blocked,this.busy(u))
    if (u.next === undefined) u.wait = .25
  }
  private travel(u: Entity, p: number) {
    const {distance} = this.level.grid
    if (u.p === p) return u.finish()
    if (u.wait > 0) return
    const busy = this.busy(u)
    if (this.blocked.has(p) || busy.has(p)) {
      const accessible = this.nav.reachable(u.p,new Set([...this.blocked,...busy]))
      let closest = u.p
      for (const q of accessible) if (distance(q,p) < distance(closest,p)) closest = q
      if (closest === u.p) {
        if (distance(u.p,p) <= 2 || this.blocked.has(p)) u.finish()
        else u.wait = .25
        return
      }
      this.walk(u,[closest])
    } else {
      u.next = this.nav.nextStep(u.p,[p],this.blocked,busy)
      // A reserved choke further down the route shouldn't freeze the entire column.
      if (u.next===undefined && !u.hostile) {
        const step = this.nav.nextStep(u.p,[p],this.blocked,new Set())
        if (step!==undefined && this.nav.localSteps(u.p,this.blocked,busy).includes(step)) u.next = step
      }
      if (u.next===undefined) u.wait = .25
    }
  }
  private crawlerWarningUntil = 0
  get crawlerWarning() {
    return this.time<this.crawlerWarningUntil ? 'Crawler route in enemy range · Send an escort or choose another field' : ''
  }
  private assignField(u:Entity) {
    const {fields,grid:{distance,x,y}} = this.level
    const home = this.level.id==='firstLight' ? undefined : this.level.spring.p
    const stocked = (p:number)=>!!this.deposits.get(p)
    if (u.unloading || u.order?.type==='return' || u.wait>0) return
    if (u.field!==undefined && u.manualField && (stocked(u.field) || u.field===home)) return
    u.manualField = false
    const fleet = this.crawlers
    if (home!==undefined && fleet[0]===u && !u.cargo) {
      u.field = home
      return
    }
    if (u.field!==undefined && (stocked(u.field) || u.field===home && fleet[0]===u)) return
    const candidates = fields.filter(stocked)
    if (fleet.length===1) {
      u.field = home ?? candidates.sort((a,b)=>distance(a,u.p)-distance(b,u.p))[0]
      return
    }
    const claims = new Set(fleet.filter(v=>v!==u).map(v=>v.field))
    const distances = this.nav.distances(u.p,this.blocked)
    const reachable = candidates.filter(p=>distances.has(p))
    reachable.sort((a,b)=>Number(claims.has(a))-Number(claims.has(b)) || distances.get(a)!-distances.get(b)!)
    u.field = reachable[0]
    if (u.field===undefined) {
      u.wait = 1
      return
    }
    const threats = this.units.filter(t=>t.hostile && t.operational && t.powered && t.weapon && !t.captured)
    if ([u.p,...this.route(u.p,u.field)].some(p=>threats.some(t=>t.gap(x(p)+.5,y(p)+.5)<=t.range)))
      this.crawlerWarningUntil = this.time+8
  }
  private harvest(u: Entity) {
    const {neighbors} = this.nav
    const site = this.find('refinery',u.hostile)
    if (!site?.operational || !site.powered) {
      u.work = 0
      if (!site?.operational && u.order?.type === 'return') u.finish()
      return
    }
    if (this.level.id === 'spiceWar' && u.hostile) {
      if (!u.unloading && u.order?.type!=='return' && (u.field === undefined || !this.deposits.get(u.field))) {
        if (u.wait>0) return
        u.field = this.strategy.field(u,this.units,this.deposits,new Set([...this.blocked,...this.busy(u)]),this.time)
        if (u.field === undefined && !u.cargo) {
          u.wait = 1
          return
        }
      }
    } else this.assignField(u)
    if (u.order?.type === 'return' || u.cargo === capacity || u.unloading || (u.field === undefined && u.cargo)) {
      const exits = this.exits(site)
      if (!exits.includes(u.p)) return this.walk(u,exits)
      u.unloading = true
      if (!u.hostile && u.cargo && this.stored>=this.storage) {
        u.work = 0
        return
      }
      u.work += step
      if (u.work >= 1) {
        if (u.hostile) this.enemyReserve += u.cargo
        else {
          const accepted = Math.min(u.cargo,this.storage-this.stored)
          const crossing = this.level.id === 'firstLight' && this.delivered < this.level.quota && this.delivered+accepted >= this.level.quota
          this.stored += accepted
          if (this.skirmish && !this.industrial)
            this.skirmish.supply(20*(Math.floor((this.delivered+accepted)/100)-Math.floor(this.delivered/100)))
          this.delivered += accepted
          if (accepted) this.emit(crossing ? 'quota' : 'delivery')
          u.cargo -= accepted
          u.work = 0
          if (u.cargo) return
        }
        u.cargo = 0
        u.finish()
        if (u.hostile) u.field = undefined
      }
      return
    }
    if (u.field === undefined) {
      if (u.order) u.finish()
      return
    }
    if (!this.deposits.get(u.field)) {
      if (u.order?.type === 'harvest' && u.order.p !== u.field) u.finish()
      return
    }
    if (u.p !== u.field) {
      const occupied = this.busy(u).has(u.field)
      if (!occupied || !neighbors[u.field].includes(u.p)) {
        this.walk(u,occupied ? neighbors[u.field] : [u.field])
        if (u.hostile && u.next === undefined) u.field = undefined
        return
      }
    }
    u.work += step
    if (Math.round(u.work/step)%3 !== 0) return
    const stock = this.deposits.get(u.field)!
    const amount = Math.min(5,capacity-u.cargo,stock)
    this.deposits.set(u.field,stock-amount)
    u.cargo += amount
    if (stock === amount || u.cargo === capacity) {
      u.work = 0
      u.unloading = true
      if (!u.hostile) {
        this.emit('loaded',u)
        if (stock === amount) this.emit('empty')
      }
    }
  }
  private combat(u: Entity) {
    const weaponKind = u.weapon
    if (!weaponKind) return
    const {x,y} = this.level.grid
    const min = weaponKind==='bolt' ? vehicles.bolt.minRange : u.kind === 'rover' ? vehicles.rover.minRange : 0
    const weapon = vehicles[weaponKind], order = u.order
    const anchor = order?.type === 'escort' ? order.target : undefined
    if (anchor && (u.kind==='escortRig' && anchor.kind==='truck' ? !shielding(u,anchor) : anchor.gap(u.cx,u.cy)>3)) {
      this.walk(u,this.exits(anchor))
      return
    }
    const gap = (t: Entity) => t.gap(u.cx,u.cy)
    const explicit = order?.type === 'attack' && !order.target.captured ? order.target : undefined
    const nearby = this.units.filter(t => t.hostile !== u.hostile && t.hp > 0 && !t.captured &&
      (u.stance!=='retaliate' || (u.attackers.get(t) ?? 0)>this.time) &&
      (weaponKind!=='arc' || u.covers(t.cx,t.cy)) &&
      !['pump','manifest','link','works','valve'].includes(t.kind) && gap(t) <= weapon.range &&
      !(t.kind==='yard' && t.hostile && this.units.some(v=>v.order?.type==='capture' && v.order.target===t)))
    const duty = this.strategy.duty(u)
    if (!duty && u.wait<=0 && this.tactics.maneuvering(u)) {
      u.next = this.tactics.maneuver(u,this.units,this.time,this.blocked,this.busy(u))
      if (u.next!==undefined) return
    }
    const target = explicit ?? chooseTarget(u,weaponKind,nearby,duty?.threat ?? this.tactics.target(u))
    if (weaponKind==='bolt' && (!target || gap(target)<min || gap(target)>weapon.range)) u.brace = 0
    if (min && (target ? gap(target)<min : nearby.length && order?.type !== 'advance')) {
      u.tooClose = true
      return
    }
    if (target && gap(target) <= weapon.range) {
      const {tx,ty} = aim(u,target,weaponKind)
      if (weaponKind==='bolt' && u.brace<1) {
        u.brace += step
        return
      }
      if (u.face(tx,ty,weapon.turn,weapon.tolerance) && u.cooldown <= 0) {
        u.cooldown = (weaponKind==='burst' && !u.barrel ? .15 : weapon.cooldown)*(this.skirmish?.exposed(u) ? 2 : 1)
        this.lastShot = this.time
        const shot: Shot = {shooter:u,weapon:weaponKind,hostile:u.hostile,sx:u.cx,sy:u.cy,tx,ty,progress:0,
          angle:u.angle,barrel:u.barrel,duration:Math.hypot(tx-u.cx,ty-u.cy)/weapon.shotSpeed}
        if (u.kind === 'raider' || u.kind === 'turret' || u.kind==='lancer') u.barrel = 1-u.barrel
        this.shots.push(shot)
        this.emit(u.hostile ? 'enemyFire' : u.kind==='rifle' ? 'rifleFire' :
          u.kind==='rocket' ? 'rocketFire' : min ? 'siege' : 'fire',u,undefined,shot)
      }
    } else if (!u.mobile) return
    else if (duty) {
      if (u.wait<=0) {
        u.next = this.strategy.step(u,duty,this.blocked,this.busy(u))
        if (u.next===undefined) u.wait = .25
      }
    } else if (u.attacker && this.strategy.regroup(u,this.time)) return
    else if (u.sentryPost !== undefined) {
      if (u.wait<=0) {
        u.next = this.tactics.sentryStep(u,this.blocked,this.busy(u))
        if (u.next===undefined) u.wait = .25
      }
    } else if (order?.type === 'advance') this.travel(u,order.p)
    else if (explicit || (u.hostile && !anchor)) {
      if (u.wait > 0) return
      const objective = explicit ?? this.activeHQ
      if (!explicit || this.level.id === 'firstLight') this.walk(u,this.exits(objective))
      if (u.next === undefined) {
        const firingPositions = [...this.nav.reachable(u.p,this.blocked)].filter(p => {
          const d = objective.gap(x(p)+.5,y(p)+.5)
          return d >= min && d <= weapon.range
        })
        u.wait = 0
        this.walk(u,firingPositions)
      }
    } else if (anchor && anchor.gap(u.cx,u.cy) > 1.5) this.walk(u,this.exits(anchor))
    else if (!order && u.stance==='aggressive' && u.wait<=0) {
      const origin = u.pursuitOrigin ?? u.p
      const {distance} = this.level.grid
      const prey = this.units.filter(t=>t.hostile && t.hp>0 && t.weapon && !t.captured &&
        gap(t)>weapon.range && t.gap(x(origin)+.5,y(origin)+.5)<=weapon.range+3)
        .sort((a,b)=>gap(a)-gap(b))[0]
      if (prey) {
        const range = (p:number)=>prey.gap(x(p)+.5,y(p)+.5)
        u.next = this.nav.localSteps(u.p,this.blocked,this.busy(u))
          .filter(p=>distance(p,origin)<=3 && range(p)<gap(prey) && range(p)>=min)
          .sort((a,b)=>range(a)-range(b))[0]
        if (u.next!==undefined) u.pursuitOrigin = origin
      } else if (origin!==u.p) this.walk(u,[origin])
      else u.pursuitOrigin = undefined
      if (u.next===undefined) u.wait = .25
    }
  }
  private abortOverrun(u: Entity) {
    u.finish()
    this.feedback = 'Overrun canceled: target moved or route blocked'
    this.emit('reject',u)
  }
  private overrun(u: Entity, order: Extract<Order,{type:'overrun'}>) {
    const {target,p} = order
    if (!target.crushable || target.centerTile!==p) return this.abortOverrun(u)
    const adjacent = this.nav.neighbors[p]
    if (!adjacent.includes(u.p)) {
      this.walk(u,adjacent)
      if (u.next===undefined) this.abortOverrun(u)
      return
    }
    // Only the final cardinal step may enter the original victim's occupied tile.
    if (target.p!==p || this.busy(u,target).has(p) || this.blocked.has(p)) return this.abortOverrun(u)
    u.charging = true
    u.next = p
    this.emit('charge',u)
    this.tactics.evade(target,u,this.blocked,this.busy(target))
  }
  private act(u: Entity) {
    if (u.transition) return this.transform(u)
    if (u.kind === 'turret' || (u.kind==='wagon' && !u.packed)) {
      u.cooldown -= step
      if (u.powered && u.operational) this.combat(u)
      return
    }
    if (u.kind !== 'crawler' && !isRecruit(u.kind) && !(u.kind==='forge' && u.packed)) return
    const {x,y,distance} = this.level.grid
    u.tooClose = false
    u.wait -= step
    u.cooldown -= step
    if (u.next !== undefined) {
      u.brace = 0
      const stats = vehicles[u.kind]
      if (!u.progress && !u.face(x(u.next)+.5,y(u.next)+.5,stats.turn)) return
      u.progress += step*u.speed*(this.skirmish?.exposed(u) ? .6 : 1)/distance(u.p,u.next)
      if (u.progress < 1) return
      if (u.charging) {
        const order = u.order
        if (order?.type!=='overrun' || !order.target.crushable ||
            order.target.p!==u.next || order.target.centerTile!==u.next ||
            this.busy(u,order.target).has(u.next) || this.blocked.has(u.next)) return this.abortOverrun(u)
        order.target.hp = 0
        this.emit('crush',order.target)
        u.charging = false
      }
      u.p = u.next
      u.next = undefined
      u.progress = 0
    }
    while (u.order && 'target' in u.order && (u.order.target.hp <= 0 || u.order.target.captured)) u.finish()
    if (u.order?.type==='deploy') {
      const {p,angle} = u.order
      if (this.blocked.has(p) || this.busy(u).has(p) || u.p===p) {
        const error = this.deploymentError(u,p)
        if (!error && u.p===p) return this.unfold(u,angle)
        u.finish()
        this.feedback = error
        this.emit('reject',u)
        return
      }
      return this.walk(u,[p])
    }
    if (u.order?.type==='repair') {
      const {wreck,p} = u.order
      if (wreck.expires<=this.time || wreck.claim!==u || u.hit>0) return u.finish()
      if (distance(u.p,p)>1.5) return this.walk(u,this.nav.neighbors[p])
      u.repairTicks++
      return
    }
    if (u.order?.type==='capture') {
      const target = u.order.target
      if (!this.objectives?.canCapture(target)) return u.finish()
      if (target.gap(u.cx,u.cy)>1.5) return this.walk(u,this.exits(target))
      if (this.objectives.capture(target)) u.finish()
      return
    }
    if (u.order?.type==='overrun') return this.overrun(u,u.order)
    if (u.order?.type === 'move') return this.travel(u,u.order.p)
    if (u.kind !== 'crawler') return this.combat(u)
    if (u.order?.type !== 'stop' && u.order?.type !== 'hold') this.harvest(u)
  }
  private impacts() {
    this.shots = this.shots.filter(s => {
      s.progress += step/s.duration
      if (s.progress < 1) return true
      this.emit(impact(s,this.units,this.time) ? 'impact' : 'miss',{cx:s.tx,cy:s.ty},undefined,s)
      return false
    })
  }
  private raids() {
    if (this.level.id !== 'firstLight') return
    const {waves,grid:{cell,cols}} = this.level
    const wave = waves[this.wave]
    if (wave && this.time >= wave.at) {
      for (const [i,kind] of wave.roster.entries()) {
        const lane = wave.lanes[Math.floor(i*wave.lanes.length/wave.roster.length)]
        const route = this.wave===0 ? [] : this.strategy.firstLightRoute(lane,i,this.units,wave.lanes.length>1)
        this.incoming.push({kind,p:cell(cols-1,lane+i%5-2),route})
      }
      this.wave++
    }
    this.incoming = this.incoming.filter(({kind,p,route}) => {
      if (this.busy().has(p)) return true
      const raider = this.add(kind,p,true)
      if (route.length) {
        this.tactics.enlist(raider)
        raider.queue = route.map(p => ({type:'advance',p}))
        raider.finish()
      }
      return false
    })
  }
  private dispatch() {
    const level = this.level, depot = this.find(level.id==='commonMeasure'?'bunker':'depot')
    if (level.id === 'firstLight' || (!depot && !(level.id==='skirmish' && level.survival))) return
    if (level.id==='longWithdrawal' && this.wave>=level.reserves) return
    if (this.skirmish) {
      if (!this.skirmish.ready) return
    } else if (level.id==='emptyFreight') {
      if (!this.operation?.deliveries) return
    } else if ('patrol' in level) {
      if (this.time < level.patrol.first+this.wave*level.patrol.interval) return
    } else if (this.enemyReserve < level.raid.cost) return
    const patrol = 'patrol' in level ? level.patrol : level.raid
    const active = this.units.filter(u => u.attacker).length
    const busy = this.busy()
    const entry = depot ? this.exits(depot) : Array.from({length:level.grid.rows},(_,i)=>
      level.grid.cell(level.grid.cols-1,(i+14)%level.grid.rows))
    const exits = entry.filter(p => !busy.has(p) && !this.blocked.has(p) &&
      ('patrol' in level || level.grid.x(p)<level.grid.x(level.depot)))
      .sort((a,b) => level.grid.x(a)-level.grid.x(b))
    const size = 'patrol' in level ? level.patrol.roster.length : level.raid.count
    const count = Math.min(exits.length,size,patrol.limit-active)
    if ((level.id==='emptyFreight' || this.skirmish) && count<size) return
    if (level.id === 'spiceWar') {
      // Keep the full payment banked until the whole squad can leave together.
      if (count < size) return
      this.enemyReserve -= level.raid.cost
    }
    if (!count) return
    if (level.id==='emptyFreight' && this.operation) this.operation.deliveries--
    const roster = this.skirmish?.dispatch() ?? ('patrol' in level ? level.patrol.roster : undefined)
    this.wave++
    const members: Entity[] = []
    for (let i=0;i<count;i++) {
      const unit = this.add(roster ? roster[i] : 'raider',exits[i],true)
      this.tactics.enlist(unit)
      members.push(unit)
    }
    if (level.id==='commonMeasure') {
      this.operation?.finale?.warnRaid()
      const east = this.find('eastHQ')
      for (const [i,u] of members.entries()) {
        const target = i%2 && east ? east : this.activeHQ
        u.setOrder({type:'advance',p:level.grid.cell(target===east?38:17,8)})
        u.queue.push({type:'attack',target})
      }
      return
    }
    this.strategy.dispatch(members,this.units,this.blocked,this.time)
    this.strategy.update(this.units,this.blocked,this.time)
  }
  private sandworm() {
    const active = this.encounter
    if (!active && this.ticks < this.nextWorm) return
    const {terrain} = this.level.grid
    if (active) {
      if (this.time >= active.strike+4) this.encounter = undefined
      if (this.time !== active.strike) return
      const victim = this.units.find(u => u.mobile && u.hp>0 && u.centerTile===active.p)
      if (victim) victim.hp = 0
      active.victim = victim
      this.nextWorm = this.ticks+wormCooldown
      this.emit('breach')
      return victim
    }
    const candidates = this.units.filter(u => u.hp>0 && u.mobile &&
      (u.progress>0 || (u.kind==='crawler' && u.work>0 && !u.unloading &&
        u.field!==undefined && this.deposits.get(u.field))) && terrain(u.centerTile)==='sand')
    if (!candidates.length) return
    const p = candidates[this.wormTurn++ % candidates.length].centerTile
    this.encounter = {p,strike:(this.ticks+Math.round(wormWarning/step))*step}
    this.emit('sandworm')
  }
  tick() {
    if (this.result) return
    const {level} = this
    this.time = ++this.ticks*step
    if (level.id === 'firstLight') {
      this.raids()
    } else {
      const {p,interval,amount} = level.spring
      if (this.ticks % Math.round(interval/step) === 0)
        this.deposits.set(p,Math.min(level.stock.get(p)!,this.deposits.get(p)!+amount))
    }
    if (this.ticks%20===0) this.strategy.update(this.units,this.blocked,this.time)
    if (this.ticks%5===0) this.tactics.update(this.units,this.time)
    for (const u of this.units) {
      u.hit -= step
      if (u.hp > 0) this.act(u)
    }
    this.impacts()
    const swallowed = this.sandworm()
    this.wrecks = this.wrecks.filter(wreck=>{
      const u = wreck.claim
      if (u && (u.hp<=0 || u.hit>0 || wreck.expires<=this.time)) u.finish()
      else if (u && u.repairTicks>=80) {
        u.hp = Math.min(u.max,u.hp+Math.floor(u.max/4))
        u.finish()
        this.emit('repair',u)
        return false
      }
      return wreck.expires>this.time
    })
    let gridChanged = false
    const mill = this.industrial ? this.find('reclaimer') : undefined
    for (const u of this.units) if (u.hp <= 0) {
      if (this.industrial && u.hostile && u.mobile && !u.infantry && u!==swallowed) {
        this.wrecks.push({p:u.centerTile,expires:this.time+45})
        if (mill?.operational && mill.powered) this.skirmish?.supply(40)
        if (mill?.operational && mill.powered && this.salvage<600) {
          this.salvage += 50
          this.funds += 50
        }
      }
      if (!u.hostile && (isBuilding(u.kind) || u.kind==='wagon')) gridChanged = true
      u.job = undefined
      u.waiting = []
      if (u !== swallowed) this.emit(!u.mobile ? 'collapse' : u.infantry ? 'casualty' : 'wreck',u)
      if (!u.mobile || u.transition) for (const p of u.cells) this.blocked.delete(p)
      if (u.kind === 'relay' || u.kind === 'depot' || u.kind==='bunker' || (u.hostile && u.kind === 'refinery')) this.lastTarget = u
      if (u.kind === 'relay' && !this.korran) for (const gun of this.units) if (gun.kind === 'turret' && gun.hostile) gun.powered = false
      const salvage = level.fields[1]
      if (u.cargo) this.deposits.set(salvage,this.deposits.get(salvage)!+u.cargo)
    }
    this.units = this.units.filter(u => u.hp > 0)
    if (gridChanged) this.updateGrid()
    if (this.chapter instanceof ActOne) this.chapter.update()
    if ((this.operation || this.skirmish) && this.ticks%20===0) {
      const bay = this.find('bay')
      if (bay?.operational && bay.powered) for (const u of this.units) {
        if (!u.hostile && u.mobile && !u.infantry && !u.progress && bay.gap(u.cx,u.cy)<=2)
          u.hp = Math.min(u.max,u.hp+12)
      }
    }
    if (level.id !== 'firstLight') {
      if (this.hq.hp <= 0 && level.id!=='commonMeasure') this.result = 'lost'
      else if (this.skirmish) {
        if (this.skirmish.won) this.result = 'won'
        else if (this.ticks%20===0) this.skirmish.repair()
      } else if (this.korran) this.result = this.korran.update(this.ticks)
      else if (this.operation) {
        const split = this.split
        this.result = this.operation.update(this.ticks)
        if (split && !this.split) this.uniteCommands()
      }
      else if (!this.find(level.id === 'brokenSignal' ? 'relay' : 'refinery',true) && !this.find('depot')) this.result = 'won'
      if (this.result) return
      if (!this.korran) this.dispatch()
    }
    let completed = false
    for (const site of this.units) if (!site.hostile && isBuilding(site.kind)) {
      if (site.job?.construction && site.job.ticks===1) completed = true
      this.progressSite(site)
    }
    if (completed) this.updateGrid()
    if (this.activeHQ.hp <= 0) this.result = 'lost'
    else if (level.id === 'firstLight' && this.wave === level.waves.length && !this.underAttack && this.delivered >= level.quota) this.result = 'won'
  }
}
