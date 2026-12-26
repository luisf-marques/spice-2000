import { coverReduction, damage, vehicles, type Weapon } from '../data/rules'
import type { Entity, Location } from './entity'
import type { Shot } from './mission'

export function directDamage(weapon: Weapon, target: Entity, range: number, origin?:Location) {
  const close = weapon==='rocket' && range<2 ? .3 : 1
  const rear = origin && target.rearHit(origin.cx,origin.cy) ? 1.25 : 1
  return Math.round(damage[weapon][target.armor]*close*(target.covered ? 1-coverReduction : 1)*rear)
}

function blastDamage(target: Entity, distance: number) {
  const {radius,splash} = vehicles.rover
  if (distance>=splash) return 0
  const falloff = Math.min(1,(splash-distance)/(splash-radius))
  return Math.round(damage.rover[target.armor]*.75*falloff)
}

export function shielding(rig:Entity, truck:Entity) {
  return rig.kind==='escortRig' && !rig.hostile && rig.hp>0 && truck.kind==='truck' && !truck.hostile &&
    rig.order?.type==='escort' && rig.order.target===truck && truck.gap(rig.cx,rig.cy)<=2
}

export function impact(shot: Shot, units: Entity[], time:number) {
  const {weapon,tx,ty} = shot
  const enemies = units.filter(t => t.hostile!==shot.hostile && t.hp>0 && !t.captured && t.kind!=='link')
  const distance = (t: Entity) => t.gap(tx,ty)
  const direct = enemies.filter(t => distance(t)<=vehicles[weapon].radius)
    .sort((a,b) => distance(a)-distance(b))[0]
  let hit = false
  for (const t of enemies) {
    let amount = t===direct ? directDamage(weapon,t,t.gap(shot.sx,shot.sy),{cx:shot.sx,cy:shot.sy}) :
      weapon==='rover' ? blastDamage(t,distance(t)) : 0
    if (!amount) continue
    if (shot.shooter && t.fighter) t.attackers.set(shot.shooter,time+5)
    if (t===direct && t.kind==='truck' && !t.hostile) {
      const guard = units.find(u=>shielding(u,t))
      if (guard) {
        const diverted = Math.min(guard.hp,25,Math.floor(amount*.4))
        guard.hp -= diverted
        if (shot.shooter && diverted) guard.attackers.set(shot.shooter,time+5)
        guard.hit = .14
        amount -= diverted
      }
    }
    t.hp -= amount
    t.hit = .14
    hit = true
  }
  return hit
}

export function chooseTarget(u: Entity, weapon: Weapon, nearby: Entity[], focus?: Entity) {
  let best: Entity | undefined
  let highest = -Infinity
  for (const t of nearby) {
    const distance = t.gap(u.cx,u.cy)
    if (weapon==='rover' && distance<vehicles.rover.minRange) continue
    if (weapon==='bolt' && distance<vehicles.bolt.minRange) continue
    const threat = t.weapon && t.operational && t.powered
    const effective = directDamage(weapon,t,distance,u)
    let score = effective/vehicles[weapon].cooldown + (threat ? 14 : 0)
    if (threat && distance<=t.range) score += 4
    if (!t.powered) score -= 50
    if (t===focus) score += 7
    if (t===u.autoTarget) score += 3
    if (weapon==='rover') {
      for (const other of nearby) if (other!==t)
        score += blastDamage(other,other.gap(t.cx,t.cy))/vehicles.rover.cooldown
    }
    score -= distance*.5
    if (score>highest) {
      best = t
      highest = score
    }
  }
  u.autoTarget = best
  return best
}
