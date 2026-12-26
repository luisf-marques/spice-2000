import { capacity, damage, type Level } from '../data/rules'
import type { Entity } from './entity'
import type { navigation } from './navigation'

type Nav = ReturnType<typeof navigation>
type Lane = 0 | 1
type Squad = {
  members: Entity[]
  lane: Lane
  committed: number
  regroupUntil: number
  reserve?: Entity
  release: number
  rerouted?: boolean
}
type Duty = { anchor: Entity, threat?: Entity }

const gap = (a: Entity,b: Entity) => b.gap(a.cx,a.cy)
const armed = (u: Entity) => !u.hostile && u.operational && !!u.weapon && u.powered

// Check the crossings between waypoints too: a gun can cover a pass without
// being in range of either end. Ignore the blind side of deployed wagons.
export function defendedRoute(route:number[], units:Entity[], nav:Nav, walls:Set<number>) {
  const guns = units.filter(u=>armed(u) && (u.kind==='turret' || u.kind==='wagon'))
  if (!guns.length) return 0
  const covered = new Set<Entity>()
  for (let i=1;i<route.length;i++) {
    const path = nav.route(route[i-1],route[i],walls)
    for (const p of [route[i-1],...path]) for (const gun of guns) {
      const {x,y} = gun.grid
      if (gun.gap(x(p)+.5,y(p)+.5)<=gun.range && (gun.kind!=='wagon' || gun.covers(x(p)+.5,y(p)+.5)))
        covered.add(gun)
    }
  }
  return covered.size
}

export class Strategy {
  private squads: Squad[] = []
  private duties = new Map<Entity,Duty>()
  private losses = [0,0]
  private stalled = new WeakMap<Entity,{p:number,since:number}>()
  private escort?: Entity
  private retry = 0
  private refugeUntil = 0
  private unsafeField?: number
  private unsafeUntil = 0

  constructor(private level: Level, private nav: Nav, private seed: number) {}

  private exposure(p: number, units: Entity[], armor: 'heavy' | 'light' = 'light') {
    const {distance} = this.level.grid
    let score = 0
    for (const t of units) {
      if (!armed(t) || !t.weapon) continue
      const d = distance(p,t.centerTile)
      if (d>t.range+3) continue
      score += (1+damage[t.weapon][armor]/30)*(d<=t.range ? 2 : 1)
    }
    return score
  }

  private objective(exit: number, units: Entity[]) {
    const {distance} = this.level.grid
    const value = (u: Entity) => (u.kind==='crawler' ? 9 : u.kind==='refinery' ? 7 : 5)
      - this.exposure(u.p,units) - distance(exit,u.p)*.25
    return units.filter(u => !u.hostile && u.hp>0 && (u.canRally || u.kind==='crawler') && value(u)>0)
      .sort((a,b) => value(b)-value(a))[0]
  }

  private lane(units: Entity[], start: number, walls: Set<number>): Lane {
    if (this.level.id==='firstLight') return 0
    const travel = this.nav.distances(start,walls)
    const costs = this.level.routes.map((route,i) => {
      const exit = route[route.length-1]
      const target = this.objective(exit,units)
      const reward = target ? Math.max(0,5-this.level.grid.distance(exit,target.p)*.45) : 0
      if (route.some(p => !travel.has(p))) return Infinity
      return this.losses[i]*2 + travel.get(exit)!*.08 - reward + defendedRoute(route,units,this.nav,walls)*5 +
        Math.max(...route.map(p => this.exposure(p,units)))
    })
    if (Math.abs(costs[0]-costs[1])>1.5) return costs[0]<costs[1] ? 0 : 1
    this.seed = (Math.imul(1664525,this.seed)+1013904223)>>>0
    return (this.seed & 0x10000) ? 1 : 0
  }

  private commit(squad: Squad, units: Entity[], walls: Set<number>, time: number, lane?: Lane) {
    if (this.level.id==='firstLight') return
    squad.reserve = undefined
    squad.committed = time
    squad.regroupUntil = time+6
    squad.lane = lane ?? this.lane(units,squad.members[0].p,walls)
    const route = this.level.routes[squad.lane]
    const exit = route[route.length-1]
    const target = this.objective(exit,units)
    const {x,y,cell} = this.level.grid
    const spread = units.some(u => u.kind==='rover' && !u.hostile)
    for (const [i,u] of squad.members.entries()) {
      const points = route.filter(p => x(p)<=x(u.p)+1)
      // Offset the last approach, not the pass itself: ridges constrain the crossing.
      const offset = (i%3-1)*(spread ? 3 : 1)
      const flank = cell(x(exit),y(exit)+offset)
      if (points.length && this.nav.passable(flank) && !walls.has(flank)) points[points.length-1] = flank
      if (target && (i>0 || squad.members.length===1)) points.push(target.centerTile)
      u.queue = points.map(p => ({type:'advance',p}))
      u.finish()
    }
  }

  dispatch(members: Entity[], units: Entity[], walls: Set<number>, time: number) {
    if (this.level.id==='firstLight') return
    const split = members.length>=4 && this.level.routes.every(route =>
      !route.some(p => walls.has(p)) && route.some(p => this.exposure(p,units)>=7))
    const groups = split ? [members.slice(0,2),members.slice(2)] : [members]
    for (const [i,group] of groups.entries()) {
      const squad: Squad = {members:group,lane:0,committed:time,regroupUntil:0,release:0}
      this.squads.push(squad)
      this.commit(squad,units,walls,time,split ? (i===0 ? 0 : 1) : undefined)
    }
  }

  lanes(time: number) {
    return new Set(this.squads.filter(s => !s.reserve && time-s.committed<8 &&
      s.members.some(u => u.hp>0)).map(s => s.lane))
  }

  firstLightRoute(lane: number, slot: number, units: Entity[], final: boolean) {
    const {cell} = this.level.grid
    const north = lane===4
    const route = [cell(20,north ? 6 : 13),cell(14,lane)]
    const crawler = units.find(u => u.kind==='crawler' && u.hp>0)
    if (!final && crawler && slot%2===0 && this.exposure(crawler.p,units)<5)
      route.push(crawler.p)
    const target = this.objective(route[1],units)
    const weakerNorth = this.exposure(cell(10,6),units)<this.exposure(cell(10,13),units)
    if (final && north!==weakerNorth && slot%2===0) route.push(cell(11,weakerNorth ? 7 : 12))
    else if (target && slot%2===0 && route.length===2) route.push(target.centerTile)
    return route
  }

  field(crawler: Entity, units: Entity[], stock: Map<number,number>, walls: Set<number>, time: number) {
    if (this.level.id!=='spiceWar' || time<this.refugeUntil) return
    const previous = new Map<number,number>()
    const travel = this.nav.distances(crawler.p,walls,previous)
    const cost = (p: number) => {
      let risk = 0
      for (let q = p; q!==crawler.p; q = previous.get(q)!)
        risk = Math.max(risk,this.exposure(q,units,'heavy'))
      return travel.get(p)!*2 + risk*6 + (p===this.unsafeField && time<this.unsafeUntil ? 40 : 0)
        - Math.min(capacity,stock.get(p) ?? 0)*.05
    }
    return this.level.enemyFields.filter(p => stock.get(p) && travel.has(p) && !walls.has(p))
      .sort((a,b) => cost(a)-cost(b))[0]
  }

  private protect(crawler: Entity, refinery: Entity, enemies: Entity[], guards: Entity[], time: number) {
    if (!this.escort || !guards.includes(this.escort))
      this.escort = guards.find(u => u.kind==='raider') ?? guards.find(u => u.kind==='rifle')
    if (this.escort) this.duties.set(this.escort,{anchor:crawler})
    const danger = enemies.some(u => gap(u,crawler)<=u.range+2)
    if (!danger || crawler.unloading || crawler.order?.type==='return' || time<this.retry) return
    this.unsafeField = crawler.field
    this.unsafeUntil = time+24
    this.retry = time+12
    this.refugeUntil = time+4
    crawler.field = undefined
    if (crawler.cargo || gap(crawler,refinery)>1.5) crawler.setOrder({type:'return'})
  }

  update(units: Entity[], walls: Set<number>, time: number) {
    if (this.level.id==='firstLight') return
    this.duties.clear()
    const troops = units.filter(u => u.hostile && u.hp>0)
    const enemies = units.filter(armed)
    const depot = troops.find(u => u.kind==='depot' || u.kind==='bunker')
    const guards = troops.filter(u => u.sentryPost!==undefined)
    // The final post in each garrison is the depot's permanent guard.
    if (depot) guards.pop()
    const refinery = troops.find(u => u.kind==='refinery')
    const crawler = troops.find(u => u.kind==='crawler')
    if (crawler && refinery) this.protect(crawler,refinery,enemies,guards,time)
    const assets = troops.filter(u => !u.captured && (u===depot || u===refinery || u.kind==='relay' ||
      u.kind==='pump' || u.kind==='yard' || u.kind==='camp' || u.kind==='valve' || (u===crawler && refinery)))
    const alarms = assets.map(anchor => {
      const near = enemies.filter(t => gap(t,anchor)<=t.range+4)
      const priority = (t: Entity) => (t.kind==='rocket' || t.kind==='rover' ? 4 : 0)-gap(t,anchor)
      const threat = near.sort((a,b) => priority(b)-priority(a))[0]
      return {anchor,threat,strength:near.length}
    }).filter(a => a.threat).sort((a,b) => b.strength-a.strength)
    const alarm = alarms[0]
    const arrival = alarm && this.nav.distances(alarm.threat.p,walls)
    const distanceToThreat = (u: Entity) => arrival?.get(u.p) ?? Infinity
    if (alarm) {
      const responder = guards.filter(u => !this.duties.has(u) && distanceToThreat(u)<=17)
        .sort((a,b) => distanceToThreat(a)-distanceToThreat(b))[0]
      if (responder) this.duties.set(responder,alarm)
    }
    this.losses = this.losses.map(n => n*.99)
    this.squads = this.squads.filter(s => {
      const living = s.members.filter(u => u.hp>0)
      if (!s.reserve) this.losses[s.lane] += s.members.length-living.length
      s.members = living
      return living.length>0
    })
    const reserve = this.squads.find(s => s.reserve)
    if (alarm && (alarm.strength>=2 || gap(alarm.threat,alarm.anchor)<=alarm.threat.range)) {
      const distance = (s: Squad) => Math.min(...s.members.map(distanceToThreat))
      const squad = reserve ?? this.squads.filter(s => distance(s)<=16)
        .sort((a,b) => distance(a)-distance(b))[0]
      if (squad && distance(squad)<=16) {
        squad.reserve = alarm.anchor
        squad.release = time+3
      }
    }
    if (reserve?.reserve && (reserve.reserve.hp<=0 || time>=reserve.release))
      this.commit(reserve,units,walls,time)
    for (const squad of this.squads) {
      const route = this.level.routes[squad.lane]
      const other = squad.lane===0 ? 1 : 0
      const blocked = route.some(p => walls.has(p) && squad.members.some(u =>
        (u.order?.type==='advance' && u.order.p===p) || u.queue.some(o => o.type==='advance' && o.p===p)))
      if (!squad.reserve && !squad.rerouted && blocked && this.level.routes[other].every(p => !walls.has(p))) {
        squad.rerouted = true
        this.commit(squad,units,walls,time,other)
      }
      for (const u of squad.members) {
        if (squad.reserve) {
          this.duties.set(u,{anchor:squad.reserve,threat:alarm?.anchor===squad.reserve ? alarm.threat : undefined})
          this.stalled.delete(u)
          continue
        }
        const last = this.stalled.get(u)
        if (!last || last.p!==u.p || u.cooldown>0) this.stalled.set(u,{p:u.p,since:time})
        else if (time-last.since>5 && u.order?.type==='advance') {
          u.finish()
          this.stalled.delete(u)
        }
      }
    }
  }

  duty(u: Entity) { return this.duties.get(u) }

  regroup(u: Entity, time: number) {
    const squad = this.squads.find(s => s.members.includes(u))
    if (!squad || squad.reserve || time>squad.regroupUntil || squad.members.length<2) return false
    if (u.kind==='rocket') return squad.members.some(t => t!==u && t.cx>=u.cx)
    return squad.members.some(t => t.cx>u.cx+3)
  }

  step(u: Entity, duty: Duty, walls: Set<number>, busy: Set<number>) {
    const {anchor,threat} = duty
    const intercept = threat && threat.hp>0 && gap(threat,anchor)<=threat.range+4
    const goal = intercept ? threat : anchor
    const escort = anchor.kind==='crawler' && !intercept
    const dock = this.level.id==='spiceWar' ? this.level.refinery : undefined
    const clear = (p: number) => !escort || (p!==anchor.field &&
      (dock===undefined || this.level.grid.distance(p,dock)>2.5))
    if (gap(u,goal)<=(intercept ? u.range : 2.5) && clear(u.p)) return
    const goals = goal.cells.flatMap(p => this.nav.neighbors[p]).filter(clear)
    if (escort && !goals.length) goals.push(...this.nav.neighbors[anchor.p].flatMap(p => this.nav.neighbors[p]).filter(clear))
    return this.nav.nextStep(u.p,goals,walls,busy)
  }
}
