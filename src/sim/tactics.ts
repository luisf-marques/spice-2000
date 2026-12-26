import type { Level } from '../data/rules'
import type { Entity } from './entity'
import type { navigation } from './navigation'

type Plan = {
  focus?: Entity
  retreat?: {support: Entity, until: number}
  withdrawn?: boolean
  flank?: Entity
  retry?: number
  responder?: boolean
  diversion?: { target: Entity, until: number }
  resumeUntil?: number
}

const gap = (a: Entity, b: Entity) => b.gap(a.cx,a.cy)

export class Tactics {
  private plans = new WeakMap<Entity,Plan>()

  constructor(private level: Level, private nav: ReturnType<typeof navigation>) {}

  enlist(u: Entity) { this.plans.set(u,{}) }

  evade(target: Entity, rover: Entity, walls: Set<number>, busy: Set<number>) {
    if (!this.plans.has(target) || target.next!==undefined || target.cooldown>0) return
    const {distance} = this.level.grid
    const post = target.sentryPost
    const options = this.nav.localSteps(target.p,walls,busy).filter(p =>
      distance(p,target.p)===1 && (post===undefined || distance(p,post)<=2))
    target.next = options.sort((a,b) => distance(b,rover.p)-distance(a,rover.p))[0]
  }

  update(units: Entity[], time: number) {
    const raiders = units.filter(u => this.plans.has(u) && u.hp>0)
    const fighters = units.filter(u => !u.hostile && (u.fighter || u.kind==='turret' || u.kind==='wagon') && u.operational)
    const economy = units.filter(u => !u.hostile && u.hp>0 &&
      (u.kind==='crawler' || u.kind==='forge' || u.canRally) && !fighters.some(f => gap(f,u)<=4))
    const sentries = raiders.filter(u => u.sentryPost !== undefined)
    const depot = units.find(u => u.kind==='depot' && u.hp>0)
    const available = new Set<Entity>()
    for (const u of raiders) {
      const plan = this.plans.get(u)!
      plan.flank = undefined
      plan.responder = u.sentryPost !== undefined && (u!==sentries.at(-1) || !depot)
      if (u.sentryPost===undefined) {
        const detour = plan.diversion
        if (detour && (time>=detour.until || !economy.includes(detour.target) || gap(u,detour.target)>8)) {
          plan.diversion = undefined
          plan.resumeUntil = time+6
        }
        if (!plan.diversion && time>=(plan.resumeUntil ?? 0)) {
          const target = economy.filter(t => gap(u,t)<=7)
            .sort((a,b) => Number(b.kind==='crawler')-Number(a.kind==='crawler') || gap(u,a)-gap(u,b))[0]
          if (target) plan.diversion = {target,until:time+8}
        }
      }
      const retreat = plan.retreat
      if (retreat && (time>=retreat.until || retreat.support.hp<=0 || gap(u,retreat.support)<=1.5))
        plan.retreat = undefined
      if (!plan.withdrawn && u.hp<u.max*.3 && fighters.some(t => gap(u,t)<=6)) {
        const support = raiders.filter(v => v.hp>=v.max*.3 && gap(u,v)>1.5 && gap(u,v)<=6)
          .sort((a,b) => gap(u,a)-gap(u,b))[0]
        if (support) {
          plan.retreat = {support,until:time+3}
          plan.withdrawn = true
        }
      }
      if (!plan.retreat) available.add(u)
    }

    const limit = this.level.id==='firstLight' ? 2 : 3
    for (const leader of available) {
      const squad = [leader]
      available.delete(leader)
      for (const ally of available) {
        if (squad.length===limit) break
        if (squad.every(u => gap(u,ally)<=5)) {
          squad.push(ally)
          available.delete(ally)
        }
      }
      const seen = fighters.filter(t => squad.some(u => gap(u,t)<=(this.plans.get(u)?.responder ? 8 : 6)))
      const coverage = (t: Entity) => squad.filter(u => gap(u,t)<=u.range).length
      const previous = this.plans.get(leader)!.focus
      if (squad.length===1 && leader.sentryPost===undefined) {
        this.plans.get(leader)!.focus = undefined
        continue
      }
      const isolated = (t: Entity) => !fighters.some(v => v!==t && gap(v,t)<=3)
      const focus = seen.sort((a,b) => coverage(b)-coverage(a) ||
        Number(isolated(b))-Number(isolated(a)) ||
        Number(b===previous)-Number(a===previous) || a.hp/a.max-b.hp/b.max || gap(leader,a)-gap(leader,b))[0]
      for (const u of squad) this.plans.get(u)!.focus = focus
      if (!focus || !coverage(focus)) continue
      const exposed = focus.combatVehicle && isolated(focus)
      const wing = squad.find(u => u.sentryPost===undefined && gap(u,focus)<=6 &&
        (!seen.some(t => gap(u,t)<=u.range) || (exposed && coverage(focus)>1 && u!==leader &&
          !focus.rearHit(u.cx,u.cy))) && time>=(this.plans.get(u)!.retry ?? 0))
      if (wing) this.plans.get(wing)!.flank = focus
    }
  }

  target(u: Entity) {
    const plan = this.plans.get(u)
    const focus = plan?.focus
    if (focus && focus.hp>0 && gap(u,focus)<=u.range) return focus
    const target = plan?.diversion?.target
    if (target && target.hp>0 && gap(u,target)<=u.range) return target
  }

  maneuvering(u: Entity) {
    const plan = this.plans.get(u)
    return plan?.retreat || plan?.flank || plan?.diversion
  }

  // Only commit one legal edge. Tactical moves never replace patrol waypoints.
  maneuver(u: Entity, units: Entity[], time: number, walls: Set<number>, busy: Set<number>) {
    const plan = this.plans.get(u)
    if (!plan) return
    const {distance,x,y} = this.level.grid
    const post = u.sentryPost
    const leash = plan.responder ? 6 : 2
    const steps = this.nav.localSteps(u.p,walls,busy).filter(p =>
      post===undefined || distance(p,post)<=leash || distance(p,post)<distance(u.p,post))
    const defenders = units.filter(t => !t.hostile && (t.fighter || t.weapon==='arc' && t.powered) && t.hp>0 && gap(u,t)<=6)
    const exposure = (p: number) => defenders.reduce((sum,t) =>
      sum+(t.kind==='wagon' && !t.covers(x(p)+.5,y(p)+.5) ? 0 : Math.max(0,6-t.gap(x(p)+.5,y(p)+.5))),0)
    if (plan.retreat) {
      const {support,until} = plan.retreat
      if (support.hp>0 && time<until && gap(u,support)>1.5) {
        const escape = steps.filter(p => distance(p,support.p)<distance(u.p,support.p) &&
          exposure(p)<=exposure(u.p)).sort((a,b) => exposure(a)-exposure(b))[0]
        if (escape!==undefined) return escape
      }
      plan.retreat = undefined
    }
    const focus = plan.flank
    if (focus && focus.hp>0 && defenders.includes(focus)) {
      const exposed = focus.combatVehicle && !defenders.some(t=>t!==focus && gap(t,focus)<=3)
      plan.retry = time+(exposed ? 1 : 4)
      plan.flank = undefined
      const dx = focus.cx-u.cx, dy = focus.cy-u.cy
      const score = (p: number) => {
        const lateral = Math.abs(dx*(y(p)-y(u.p))-dy*(x(p)-x(u.p)))/gap(u,focus)
        const crowd = units.filter(v => v!==u && v.attacker && distance(p,v.p)<=1.5).length
        const rear = exposed ? focus.rearExposure(x(p)+.5,y(p)+.5) : 0
        return exposure(p)+crowd*.8-lateral+focus.gap(x(p)+.5,y(p)+.5)*.7-rear*5
      }
      const best = steps.filter(p => {
        const d = focus.gap(x(p)+.5,y(p)+.5)
        if (gap(u,focus)>u.range) return d<gap(u,focus)
        return exposed && d<=u.range && focus.rearExposure(x(p)+.5,y(p)+.5)>focus.rearExposure(u.cx,u.cy)+.08
      })
        .sort((a,b) => score(a)-score(b))[0]
      if (best!==undefined && score(best)<score(u.p)) return best
    }
    const target = plan.diversion?.target
    if (target && target.hp>0 && gap(u,target)>u.range && !defenders.some(t => gap(u,t)<=u.range)) {
      return steps.filter(p => target.gap(x(p)+.5,y(p)+.5)<gap(u,target))
        .sort((a,b) => distance(a,target.p)-distance(b,target.p))[0]
    }
  }

  sentryStep(u: Entity, walls: Set<number>, busy: Set<number>) {
    const post = u.sentryPost!
    const {distance} = this.level.grid
    const plan = this.plans.get(u)!
    const intruder = plan.focus
    if (plan.responder && intruder && intruder.hp>0 && distance(post,intruder.p)<=9) {
      const goals = this.nav.localSteps(u.p,walls,busy).filter(p =>
        distance(p,post)<=6 && distance(p,intruder.p)<distance(u.p,intruder.p))
      if (goals.length) return goals.sort((a,b) => distance(a,intruder.p)-distance(b,intruder.p))[0]
    }
    if (distance(u.p,post)>1)
      return this.nav.nextStep(u.p,[post,...this.nav.neighbors[post]],walls,busy)
  }
}
