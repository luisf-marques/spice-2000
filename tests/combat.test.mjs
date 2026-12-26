import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  configFile:false, appType:'custom', server:{middlewareMode:true,watch:null,hmr:false}
})
const load = name => vite.ssrLoadModule(`/src/${name}.ts`)
const { Mission } = await load('sim/mission')
const { Entity } = await load('sim/entity')
const { navigation } = await load('sim/navigation')
const { Strategy } = await load('sim/strategy')
const { grid: createGrid } = await load('data/rules')
const { chooseTarget, directDamage, impact } = await load('sim/combat')
const { firstLight } = await load('data/firstLight')
const { brokenSignal } = await load('data/brokenSignal')
const { spiceWar } = await load('data/spiceWar')
const { korranLevels } = await load('data/korran')
await vite.close()

const { grid } = spiceWar
const at = grid.cell
const unit = (kind,x,y,hostile=true) => new Entity(kind,at(x,y),grid,hostile)
function run(s,ticks) {
  for (let i=0;i<ticks;i++) s.tick()
}

test('rear damage uses the launch position and only affects armed mobile vehicles',()=>{
  for (const kind of ['guard','rifle','truck','crawler','turret']) {
    const target = unit(kind,10,10,false)
    const base = directDamage('guard',target,3)
    for (const [dx,dy] of [[3,0],[0,3],[-3,0]]) {
      const shooter = unit('guard',13,10)
      const hp = target.hp
      impact({shooter,weapon:'guard',hostile:true,sx:target.cx+dx,sy:target.cy+dy,
        tx:target.cx,ty:target.cy},[target],1)
      assert.equal(hp-target.hp,kind==='guard' && dx<0 ? Math.round(base*1.25) : base,kind)
      target.hp = target.max
    }
  }
})

test('Return fire remembers only the shooter for five seconds and respects explicit attacks',()=>{
  const s = new Mission(firstLight)
  const guard = s.find('guard')
  const attacker = s.add('raider',guard.p+3,true)
  const other = s.add('rifle',guard.p+2,true)
  s.setStance([guard],'retaliate')
  s.combat(guard)
  assert.equal(s.shots.length,0)
  impact({weapon:'raider',shooter:attacker,hostile:true,sx:attacker.cx,sy:attacker.cy,
    tx:guard.cx,ty:guard.cy},s.units,s.time)
  s.time += 4.95
  s.combat(guard)
  assert.equal(s.shots[0].tx,attacker.cx)
  assert.equal(s.shots[0].shooter,guard)
  guard.cooldown = 0
  s.time += .05
  s.combat(guard)
  assert.equal(s.shots.length,1)
  assert.equal(s.command([guard],other.p,other),'')
  s.combat(guard)
  assert.equal(s.shots[1].tx,other.cx)
})

test('Defensive stays put, Aggressive returns from pursuit and Hold cancels queued movement',()=>{
  const s = new Mission(firstLight)
  const guard = s.find('guard'), origin = guard.p
  const enemy = s.add('turret',firstLight.grid.cell(7,1),true)
  enemy.cooldown = 10
  run(s,20)
  assert.equal(guard.p,origin)
  s.setStance([guard],'aggressive')
  run(s,30)
  assert.notEqual(guard.p,origin)
  assert.ok(firstLight.grid.distance(guard.p,origin)<=3)
  enemy.hp = 0
  run(s,50)
  assert.equal(guard.p,origin)
  assert.equal(s.command([guard],origin+1),'')
  assert.equal(s.command([guard],origin+2,undefined,'context',true),'')
  assert.equal(guard.queue.length,1)
  assert.equal(s.command([guard],0,undefined,'hold',true),'')
  assert.equal(guard.queue.length,0)
  run(s,30)
  assert.equal(guard.stance,'hold')
  assert.equal(guard.p,origin)
  s.command([guard],origin+1)
  assert.equal(guard.stance,'defensive')
})

test('a wing moves toward an isolated vehicle rear while the leader covers it',()=>{
  const s = new Mission(firstLight)
  const guard = s.find('guard')
  const leader = s.add('raider',guard.p+2,true)
  const wing = s.add('raider',guard.p+firstLight.grid.cols*2,true)
  const squad = [guard,leader,wing]
  for (const u of [leader,wing]) s.tactics.enlist(u)
  s.tactics.update(squad,1)
  assert.ok(!s.tactics.maneuvering(leader))
  const step = s.tactics.maneuver(wing,squad,1,s.blocked,s.busy(wing))
  assert.ok(firstLight.grid.x(step)<firstLight.grid.x(wing.p))
})

test('a gun between waypoints shifts a patrol to the other pass only when powered',()=>{
  const map = createGrid(35,25,()=> 'sand')
  const c = map.cell
  const routes = [[c(32,3),c(2,3)],[c(32,21),c(2,21)]]
  const choose = units=>new Strategy({...brokenSignal,grid:map,routes},navigation(map),1)
    .lane(units,c(33,12),new Set())
  const preferred = choose([])
  const gun = new Entity('turret',c(17,preferred ? 19 : 5),map,false)
  assert.equal(choose([gun]),1-preferred)
  gun.powered = false
  assert.equal(choose([gun]),preferred)
})

test('ground moves keep flanks and queued squad pace follows only active members',()=>{
  const s = new Mission(firstLight)
  const c = firstLight.grid.cell
  const [north,south] = s.units.filter(u=>u.fighter)
  const rifle = s.add('rifle',c(7,9),false)
  const team = [south,rifle,north]
  const normal = north.speed
  assert.equal(s.command(team,c(11,9)),'')
  assert.equal(new Set(team.map(u=>u.order.p)).size,3)
  assert.ok(firstLight.grid.y(north.order.p)<firstLight.grid.y(south.order.p))
  s.keepTogether = true
  assert.equal(s.command(team,c(16,12),undefined,'advance',true),'')
  assert.equal(north.speed,normal)
  for (const u of team) u.finish()
  assert.ok(normal>rifle.speed)
  assert.equal(north.speed,rifle.speed)
  assert.equal(s.command([rifle],0,undefined,'stop'),'')
  assert.equal(north.speed,normal)
})

test('formation slots and route previews go around a ridge without cutting corners',()=>{
  const map = createGrid(9,7,(x,y)=>x===4 && y<5 ? 'ridge' : 'sand')
  const c = map.cell, nav = navigation(map)
  const walls = new Set([c(3,1)])
  const slots = nav.formation(c(3,2),6,walls,new Set([c(3,3)]))
  assert.equal(slots.length,6)
  assert.ok(slots.every(p=>map.x(p)<4 && !walls.has(p) && p!==c(3,3)))
  const path = nav.route(c(3,2),c(6,2),walls)
  assert.equal(path.at(-1),c(6,2))
  assert.ok([c(3,5),c(4,5),c(5,5)].every(p=>path.includes(p)))
})

test('a distant occupied choke allows a safe approach but reserves the blocked tile',()=>{
  const s = new Mission(firstLight)
  const c = firstLight.grid.cell
  const [leader,follower] = s.units.filter(u=>u.fighter)
  leader.p = c(11,5)
  follower.p = c(7,5)
  for (let y=0;y<firstLight.grid.rows;y++) if (y!==5) s.blocked.add(c(11,y))
  assert.equal(s.command([follower],c(16,5)),'')
  run(s,55)
  assert.equal(follower.p,c(10,5))
  assert.notEqual(follower.next,leader.p)
  assert.equal(s.command([leader],c(12,6)),'')
  run(s,100)
  assert.equal(follower.p,c(16,5))
})

test('an escort rig closes a three-tile gap to enter shielding range',()=>{
  const s = new Mission(korranLevels[0])
  const c = s.level.grid.cell
  const rig = s.add('escortRig',c(6,4),false)
  const truck = s.add('truck',c(9,4),false)
  assert.equal(s.command([rig],truck.p,truck),'')
  run(s,25)
  assert.ok(truck.gap(rig.cx,rig.cy)<=2)
  assert.notEqual(rig.p,truck.p)
})

test('Korran Raiders fire a pair then reload; hostile Raiders keep the original gun',()=>{
  const shots = []
  const s = new Mission(korranLevels[0],(event,u,site,shot)=>{
    if (event==='fire') shots.push(shot.weapon)
  })
  const raider = s.find('raider',false)
  const enemy = s.add('raider',raider.p+3,true)
  assert.equal(enemy.weapon,'raider')
  run(s,20)
  assert.deepEqual(shots,['burst','burst'])
})

test('a Breach Sled must brace again after moving and never splashes the next target',()=>{
  const s = new Mission(korranLevels[0])
  const c = s.level.grid.cell
  const sled = s.add('sled',c(6,4),false)
  const target = s.add('turret',c(11,4),true)
  const neighbor = s.add('turret',c(11,5),true)
  target.powered = neighbor.powered = false
  assert.equal(s.command([sled],target.p,target),'')
  run(s,15)
  assert(sled.brace>0 && !s.shots.some(shot=>shot.weapon==='bolt'))
  assert.equal(s.command([sled],c(7,4)),'')
  assert.equal(sled.brace,0)
  run(s,20)
  assert(!s.shots.some(shot=>shot.weapon==='bolt'))
  run(s,30)
  assert.equal(target.hp,target.max-110)
  assert.equal(neighbor.hp,neighbor.max)
})

test('one nearby escort takes part of direct truck damage but never splash',()=>{
  const truck = unit('truck',8,8,false)
  const guards = [unit('escortRig',8,6,false),unit('escortRig',8,10,false)]
  for (const guard of guards) guard.setOrder({type:'escort',target:truck})
  const shot = {weapon:'rocket',hostile:true,sx:12,sy:8,tx:truck.cx,ty:truck.cy}
  impact(shot,[truck,...guards])
  assert.equal(truck.max-truck.hp,26)
  assert.deepEqual(guards.map(u=>u.max-u.hp),[17,0])
  impact({...shot,weapon:'rover',tx:truck.cx+1},[truck,...guards])
  assert(truck.max-truck.hp>26)
  assert.deepEqual(guards.map(u=>u.max-u.hp),[17,0])
})

test('stationary rock cover modifies direct hits, not movement or vehicle armor', () => {
  const rifle = unit('rifle',8,13)
  assert.equal(directDamage('turret',rifle,3),24)
  rifle.next = at(9,13)
  rifle.progress = .25
  assert.equal(directDamage('turret',rifle,3),32)
  const tank = unit('rover',9,13)
  assert(directDamage('rocket',tank,3)>directDamage('rocket',rifle,3))
  assert(directDamage('rocket',tank,1)<directDamage('rocket',tank,3))
  assert(directDamage('guard',tank,3)<directDamage('guard',rifle,3))
})

test('siege hits once per enemy, splashes on misses and spares allies', () => {
  const depot = unit('depot',12,12), rifle = unit('rifle',11,13)
  const ally = unit('guard',11,12,false), far = unit('rocket',10,13)
  const shot = {weapon:'rover',hostile:false,sx:7.5,sy:13.5,tx:12.5,ty:13.5}
  impact(shot,[depot,rifle,ally,far])
  assert.equal(depot.hp,depot.max-85)
  assert(rifle.hp<rifle.max)
  assert.equal(ally.hp,ally.max)
  assert.equal(far.hp,far.max)
  const hp = rifle.hp
  assert(impact(shot,[rifle,ally]))
  assert(rifle.hp<hp)
  assert(!impact({...shot,weapon:'guard'},[rifle,ally]))
})

test('automatic fire considers counters and manual attacks override it', () => {
  const scout = unit('guard',13,12,false), rifle = unit('rifle',16,12)
  const raider = unit('raider',15,12), rocket = unit('rocket',13,13,false)
  assert.equal(chooseTarget(scout,'guard',[raider,rifle]),rifle)
  assert.equal(chooseTarget(rocket,'rocket',[rifle,raider]),raider)
  const s = new Mission(spiceWar)
  s.units.push(scout,rifle,raider)
  assert.equal(s.command([scout],raider.p,raider),'')
  s.tick()
  assert(s.shots.some(shot => shot.weapon==='guard' && shot.tx===raider.cx))
})

function charge() {
  const s = new Mission(spiceWar)
  const rover = unit('rover',12,12,false), infantry = unit('rifle',13,12)
  s.units.push(rover,infantry)
  assert.equal(s.command([rover],infantry.p,infantry,'overrun'),'')
  s.tick()
  assert(rover.charging)
  return {s,rover,infantry}
}

test('overrun reserves one Rover and continues queued orders after contact', () => {
  const {s,rover,infantry} = charge()
  const second = unit('rover',14,12,false)
  s.units.push(second)
  assert(s.command([second],infantry.p,infantry,'overrun'))
  assert.equal(s.command([rover],at(14,13),undefined,'context',true),'')
  run(s,15)
  assert(!s.units.includes(infantry))
  assert.equal(rover.p,infantry.p)
  assert.equal(rover.order.type,'move')
})

test('escape, stop and rock immunity prevent accidental crushing', () => {
  for (const stop of [true,false]) {
    const {s,rover,infantry} = charge()
    const origin = rover.p
    if (stop) s.command([rover],origin,undefined,'stop')
    else {
      infantry.p = at(14,12)
      s.units.push(unit('rifle',13,12))
    }
    run(s,16)
    assert.equal(rover.p,origin)
    assert(!rover.charging && infantry.hp>0)
    assert(s.units.some(u => u.p===at(13,12) && u.hp>0))
    infantry.p = at(8,13)
    assert(s.command([rover],infantry.p,infantry,'overrun'))
  }
})

test('hostile infantry count toward raid completion but not army selection', () => {
  const s = new Mission(firstLight)
  s.wave = firstLight.waves.length
  s.delivered = firstLight.quota
  const enemy = new Entity('rifle',firstLight.grid.cell(25,5),firstLight.grid,true)
  s.units.push(enemy)
  s.tick()
  assert(!enemy.fighter && s.underAttack && !s.result)
  assert(s.command([enemy],enemy.p))
  enemy.hp = 0
  s.tick()
  assert.equal(s.result,'won')
})

test('a ready sentry can evade a charge, a reloading sentry cannot', () => {
  for (const reloading of [false,true]) {
    const s = new Mission(spiceWar)
    const target = s.find('rifle',true)
    target.cooldown = reloading ? .6 : 0
    target.angle = 0
    const rover = unit('rover',35,22,false)
    s.units.push(rover)
    assert(!s.command([rover],target.p,target,'overrun'))
    run(s,16)
    assert.equal(target.hp<=0,reloading)
  }
})

test('blocked approach, crawler command and loss of the charging Rover spare infantry', () => {
  const {s,rover,infantry} = charge()
  rover.hp = 0
  s.tick()
  const crawler = unit('crawler',12,12,false)
  const other = unit('rover',10,12,false)
  s.units.push(crawler,other,unit('guard',14,12,false),unit('guard',13,11,false),unit('guard',13,13,false))
  assert(s.command([crawler],infantry.p,infantry,'overrun'))
  assert(!s.command([other],infantry.p,infantry,'overrun'))
  s.tick()
  assert(!other.order && !other.charging)
  assert.match(s.feedback,/blocked/)
  assert(infantry.hp>0)
})

test('patrols mix infantry while paid raids stay three vehicles', () => {
  const patrol = new Mission(brokenSignal)
  run(patrol,brokenSignal.patrol.first*20)
  assert.deepEqual(patrol.units.filter(u => u.attacker).map(u => u.kind),brokenSignal.patrol.roster)
  const war = new Mission(spiceWar)
  war.enemyReserve = 300
  war.tick()
  assert.deepEqual(war.units.filter(u => u.attacker).map(u => u.kind),['raider','raider','raider'])
  assert.equal(war.enemyReserve,0)
})

test('patrol warnings match committed routes and only near ties vary by seed', () => {
  function patrol(seed,fortified) {
    const s = new Mission(brokenSignal,undefined,seed)
    const guards = s.units.filter(u => u.fighter)
    if (fortified===undefined) s.units = s.units.filter(u => !u.fighter)
    else guards.forEach((u,i) => u.p = brokenSignal.routes[fortified][1]+i)
    run(s,brokenSignal.patrol.first*20)
    const lane = brokenSignal.routes.findIndex(route => route[0]===s.units.find(u => u.attacker).order.p)
    assert.equal(s.raidWarning,['North pass','South pass'][lane])
    run(s,160)
    assert.equal(s.raidWarning,'')
    return lane
  }
  assert.equal(patrol(1),patrol(1))
  assert.notEqual(patrol(1),patrol(2))
  for (const seed of [1,2]) {
    assert.equal(patrol(seed,0),1)
    assert.equal(patrol(seed,1),0)
  }
})

test('a blocked patrol crossing changes both the route and the warning', () => {
  const s = new Mission(brokenSignal,undefined,1)
  run(s,brokenSignal.patrol.first*20)
  const [lane] = s.raidLanes
  s.blocked.add(brokenSignal.routes[lane][1])
  run(s,20)
  assert.deepEqual([...s.raidLanes],[1-lane])
  for (const u of s.units.filter(u => u.attacker))
    assert.equal(u.order.p,brokenSignal.routes[1-lane][0])
})

test('a sustained incursion holds one paid squad, keeps a depot guard and releases after danger', () => {
  const s = new Mission(spiceWar,undefined,1)
  const guards = s.units.filter(u => u.fighter)
  guards.forEach((u,i) => u.p = at(36+i,15))
  s.enemyReserve = 900
  s.tick()
  assert.equal(s.enemyReserve,600)
  assert.equal(s.raidWarning,'')
  s.tick()
  assert.equal(s.enemyReserve,600)
  s.units.filter(u => u.attacker).forEach((u,i) => {
    u.p = at(38,18+i)
    u.next = undefined
    u.progress = 0
  })
  s.tick()
  const attackers = s.units.filter(u => u.attacker)
  assert.equal(attackers.length,6)
  assert.equal(s.enemyReserve,300)
  const recalled = attackers.filter(u => s.strategy.duty(u))
  assert.equal(recalled.length,3)
  const post = s.units.filter(u => u.sentryPost!==undefined).at(-1)
  assert(!s.strategy.duty(post))
  for (let time=1;time<=10;time++) {
    s.strategy.update(s.units,s.blocked,time)
    assert(recalled.every(u => s.strategy.duty(u)))
  }
  assert.equal(s.strategy.lanes(10).size,0)
  guards.forEach((u,i) => u.p = spiceWar.guards[i])
  for (let time=11;time<=14;time++) s.strategy.update(s.units,s.blocked,time)
  assert(recalled.every(u => !s.strategy.duty(u) && u.order.type==='advance'))
  assert.equal(s.strategy.lanes(14).size,1)
  for (const u of recalled) u.hp = 0
  assert.equal(s.strategy.lanes(14).size,0)
})

test('crawler retreats with actual cargo, switches fields and resumes deliveries', () => {
  for (const loaded of [false,true]) {
    const s = new Mission(spiceWar,undefined,1)
    const crawler = s.find('crawler',true), guard = s.find('guard')
    run(s,loaded ? 98 : 75)
    const field = crawler.field
    guard.p = at(29,7)
    run(s,20)
    const cargo = crawler.cargo
    assert.equal(cargo>0,loaded)
    assert(cargo<100)
    assert.equal(crawler.order?.type,'return')
    assert.equal(s.enemyReserve,0)
    guard.p = spiceWar.guards[0]
    run(s,180)
    assert.equal(s.enemyReserve,cargo)
    assert(spiceWar.enemyFields.includes(crawler.field))
    assert.notEqual(crawler.field,field)
    run(s,600)
    assert.equal(s.enemyReserve,cargo+100)
  }
})

test('a blocked field cannot pay out and is retried when access returns', () => {
  const s = new Mission(spiceWar,undefined,1)
  for (const p of spiceWar.enemyFields) s.blocked.add(p)
  run(s,100)
  assert.equal(s.find('crawler',true).field,undefined)
  assert.equal(s.enemyReserve,0)
  s.blocked.delete(spiceWar.enemyFields[0])
  run(s,400)
  assert.equal(s.enemyReserve,100)
})
