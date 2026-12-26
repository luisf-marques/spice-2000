import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({configFile:false,server:{middlewareMode:true,watch:null,hmr:false,ws:false}})
const { Mission } = await vite.ssrLoadModule('/src/sim/mission.ts')
const { navigation } = await vite.ssrLoadModule('/src/sim/navigation.ts')
const { korranLevels } = await vite.ssrLoadModule('/src/data/korran.ts')
await vite.close()

const start = (tier,seed=1) => new Mission(korranLevels[tier-1],undefined,seed)
const marked = (s,letter) => s.units.filter(u=>s.korran.symbol(u)===letter)
function run(s,seconds) {
  for (let i=0;i<seconds*20 && !s.result;i++) s.tick()
}
function won(s) {
  assert.equal(s.result,'won',JSON.stringify(s.chapter.goals))
  assert(s.chapter.goals.every(g=>g.done))
}
const fighters = s => s.units.filter(u=>u.fighter)
const train = (s,...kinds) => {
  for (const kind of kinds) assert.equal(s.train(kind),'')
}
const advance = (s,team,x,y) => assert.equal(s.command(team,s.level.grid.cell(x,y),undefined,'advance'),'')
const send = (s,team,target,append=false) => assert.equal(s.command(team,target.p,target,'context',append),'')
const seeds = [1,72]

test('all nine battlefields start powered, with reachable objectives, seams and approaches',()=>{
  for (const level of korranLevels) {
    const s = new Mission(level,undefined,3)
    const {reachable,passable,neighbors} = navigation(level.grid)
    const open = reachable(level.spring.p,s.blocked)
    const occupied = s.units.flatMap(u=>u.cells)
    assert(!s.units.some(u=>!u.hostile && ['light','heavy','turret','rover'].includes(u.kind)))
    assert.equal(occupied.length,new Set(occupied).size,level.id)
    assert(occupied.every(passable),level.id)
    assert([...level.fields,...level.routes.flat()].every(p=>open.has(p)),level.id)
    for (const u of s.units) {
      assert(u.powered)
      assert(u.mobile ? open.has(u.p) : u.cells.some(p=>neighbors[p].some(q=>open.has(q))),`${level.id} ${u.kind}`)
    }
    s.hq.hp = 0
    s.tick()
    assert.equal(s.result,'lost')
  }
})

test('every route has a usable forward Forge pad with an exit and open enemy approaches',()=>{
  const pads = [[14,16],[17,18],[26,20],[27,16],[24,15],[30,21],[28,23],[27,5],[43,15]]
  for (const level of korranLevels) {
    const s = start(level.tier)
    const c = level.grid.cell
    if (level.tier===1) {
      assert.equal(s.build('refinery',c(8,14)),'')
      run(s,7)
      assert.equal(s.build('forge',c(3,25)),'')
      run(s,8)
    }
    const forge = s.find('forge')
    assert.equal(s.pack(forge),'')
    run(s,4)
    const p = c(...pads[level.tier-1])
    assert.equal(s.deploy(forge,p),'',level.id)
    const after = new Set([...s.blocked,...level.grid.footprint(p,2)])
    const open = navigation(level.grid).reachable(level.spring.p,after)
    assert(level.routes.flat().every(q=>open.has(q)),level.id)
  }
})

test('Red Dust needs actual deliveries and both sweeps; losing the first crawler forfeits only the bonus',()=>{
  const s = start(1)
  const c = s.level.grid.cell
  assert.equal(s.build('refinery',c(8,14)),'')
  run(s,8)
  s.find('crawler').hp = 0
  assert.equal(s.build('vault',c(8,18)),'')
  run(s,22)
  assert.match(s.chapter.optional,/0%/)
  for (const u of s.units.filter(u=>u.attacker)) u.hp = 0
  run(s,42)
  assert(s.delivered>=700)
  assert.equal(s.result,undefined)
  assert.equal(s.chapter.goals[1].value,'1/2')
  for (const u of s.units.filter(u=>u.attacker)) u.hp = 0
  s.tick()
  won(s)
})

test('Needle Cut counterattacks the weaker side and an interruption resets continuous control',()=>{
  const s = start(2)
  const c = s.level.grid.cell
  const [guard,wing] = s.units.filter(u=>u.kind==='raider' && !u.hostile)
  const forge = s.find('forge')
  assert.equal(s.pack(forge),'')
  run(s,4)
  assert.equal(s.command([forge],c(27,17)),'')
  run(s,30)
  assert.equal(forge.p,c(27,17))
  guard.p = c(27,18)
  wing.p = c(32,5)
  for (const u of s.units.filter(u=>u.hostile)) u.hp = 0
  run(s,.1)
  const counter = s.units.filter(u=>u.attacker)
  assert(counter.length && counter.every(u=>s.level.grid.y(u.p)>18))
  for (const u of counter) u.hp = 0
  run(s,15)
  guard.p = c(15,12)
  s.tick()
  assert.equal(s.chapter.goals[1].value,'25s')
  guard.p = c(27,18)
  wing.hp = 0
  run(s,24)
  assert.equal(s.result,undefined)
  run(s,1)
  won(s)
  assert.match(s.chapter.optional,/missed/)
  const loss = start(2)
  marked(loss,'B')[0].hp = 0
  loss.tick()
  assert.equal(loss.result,'lost')
})

test('Red Dust: refining and two Raider screens clear both sweeps without field repairs',()=>{
  for (const seed of seeds) {
    const s = start(1,seed)
    const c = s.level.grid.cell
    assert.equal(s.build('refinery',c(8,14)),'')
    run(s,7)
    assert.equal(s.build('forge',c(3,25)),'')
    run(s,8)
    train(s,'raider','raider','raider','raider')
    run(s,20)
    advance(s,fighters(s),15,12)
    run(s,30)
    advance(s,fighters(s),15,22)
    run(s,55)
    won(s)
  }
})

test('Needle Cut: hunt both jammers and hold with infantry while the Forge moves',()=>{
  for (const seed of seeds) {
    const s = start(2,seed)
    const [north,south] = marked(s,'J')
    const forge = s.find('forge')
    train(s,'raider','raider','raider','raider')
    run(s,20)
    assert.equal(s.pack(forge),'')
    const raiders = fighters(s).filter(u=>u.kind==='raider')
    send(s,raiders.slice(0,3),north)
    send(s,raiders.slice(3),south)
    advance(s,fighters(s).filter(u=>u.infantry),27,17)
    run(s,4)
    assert.equal(s.deploy(forge,s.level.grid.cell(17,18)),'')
    run(s,11)
    advance(s,fighters(s),27,17)
    run(s,60)
    assert(forge.operational)
    won(s)
  }
})

test('convoy dispatch respects manual holds and identifies waiting trucks until redirected',()=>{
  for (const tier of [3,7]) {
    const s = start(tier)
    const [truck] = marked(s,'T')
    const exit = marked(s,'E')[0]
    assert.equal(s.command([truck],truck.p,undefined,'hold'),'')
    run(s,tier===3 ? 18 : 20)
    assert.equal(truck.order.type,'hold')
    assert.match(s.chapter.alert,/waiting/)
    assert.equal(s.korran.symbol(truck),'!')
    assert.match(s.chapter.goals[1].value,/1 waiting/)
    send(s,[truck],exit)
    assert.equal(s.korran.symbol(truck),'T')
    assert.doesNotMatch(s.chapter.goals[1].value,/waiting/)
  }
})

for (const tier of [3,7]) {
  test(`${korranLevels[tier-1].id}: a forward screen gets the convoy through; unattended ambushes can intercept it`,()=>{
    for (const seed of seeds) {
      const s = start(tier,seed)
      const c = s.level.grid.cell
      if (tier===3) train(s,'wagon')
      train(s,'raider','escortRig','rocket','raider','escortRig','rocket')
      const [rear,bend] = s.units.filter(u=>u.kind==='wagon')
      if (tier===7) {
        assert.equal(s.deploy(rear,c(14,21),-Math.PI/2),'')
        assert.equal(s.deploy(bend,c(29,23),0),'')
      }
      send(s,[s.find('escortRig')],marked(s,'T').at(-1))
      for (let i=0;i<115 && !s.result;i++) {
        if (tier===3 && i===7) assert.equal(s.deploy(s.find('wagon'),c(27,14),-Math.PI/4),'')
        if (i===25) assert.equal(s.units.filter(u=>u.kind==='wagon' && u.operational).length,tier===3 ? 1 : 2)
        if (tier===7 && i===60) assert.equal(s.pack(rear),'')
        if (tier===7 && i===64) assert.equal(s.deploy(rear,c(33,23),0),'')
        const team = s.units.filter(u=>u.fighter && !u.order)
        if (team.length && (tier===3 || !i || i===15)) {
          const point = tier===3 ? c(31,18) : i ? c(14,12) : c(31,24)
          assert.equal(s.command(team,point,undefined,'advance'),'')
        }
        run(s,1)
      }
      won(s)
      assert.equal(marked(s,'T').length,0)
      assert.match(s.chapter.optional,/0 lost/)
      const loss = start(tier,seed)
      run(loss,110)
      assert.equal(loss.result,'lost')
      assert.match(loss.chapter.optional,/2 lost/)
    }
  })
}

test('Bone Market: independent ten-second holds reset on contest and latch even if a freed shop falls',()=>{
  const s = start(4)
  const c = s.level.grid.cell
  const [north,south] = marked(s,'W')
  s.find('reclaimer').hp = 0
  const [a,b] = fighters(s)
  a.p = c(19,10)
  b.p = c(19,24)
  run(s,9)
  const enemy = s.add('rifle',c(22,24),true)
  run(s,1)
  enemy.hp = north.hp = marked(s,'D')[0].hp = 0
  run(s,9.95)
  assert.equal(s.result,undefined)
  assert.equal(s.korran.music,.5)
  assert.match(s.chapter.goals[0].text,/N free, S 1s/)
  s.tick()
  won(s)
  assert.match(s.chapter.optional,/1\/2/)
  assert.equal(s.salvage,0)
  assert.equal(s.korran.music,1)
  assert.match(s.chapter.victory,/freedom/)
  assert(south.hp>0)
})

test('Bone Market keeps repossession vehicles coming after a premature depot kill and power loss',()=>{
  const s = start(4)
  for (const u of s.units) if (u.kind==='wind') u.hp = 0
  marked(s,'W')[0].hp = 0
  s.tick()
  assert.match(s.chapter.goals[0].text,/must earn/)
  for (const u of s.units) if (u.hostile) u.hp = 0
  run(s,18)
  for (const u of s.units.filter(u=>u.attacker)) u.hp = 0
  s.tick()
  assert.equal(s.salvage,0)
  assert.equal(s.build('wind',s.level.grid.cell(2,9)),'')
  assert.equal(s.build('wind',s.level.grid.cell(2,12)),'')
  for (let i=0;i<2;i++) {
    run(s,32)
    for (const u of s.units.filter(u=>u.attacker)) u.hp = 0
    s.tick()
    assert.equal(s.salvage,(i+1)*150)
  }
  won(s)
  assert.match(s.chapter.victory,/Mill/)
})

test('Bone Market: defend both workshops and send Sleds past the northern gun',()=>{
  for (const seed of seeds) {
    const s = start(4,seed)
    const [north,south] = marked(s,'W')
    const team = fighters(s)
    send(s,[team[0],team[2],team[3]],north)
    send(s,[team[1],team[4]],south)
    assert.equal(s.build('gantry',s.level.grid.cell(3,28)),'')
    train(s,'rocket','rocket','rocket')
    run(s,11)
    train(s,'sled','sled')
    run(s,23)
    assert.equal(s.chapter.goals[0].done,true)
    const siege = fighters(s).filter(u=>!u.order)
    advance(s,siege,39,10)
    send(s,siege,marked(s,'D')[0],true)
    run(s,100)
    won(s)
    assert.match(s.chapter.victory,/freedom/)
  }
})

for (const tier of [5,8]) {
  test(`${korranLevels[tier-1].id}: split screens protect Engineer captures and the broadcast`,()=>{
    for (const seed of seeds) {
      const s = start(tier,seed)
      const sites = marked(s,tier===5 ? 'A' : 'V')
      if (tier===5) train(s,'engineer')
      train(s,'rocket','rocket','raider','raider','raider','escortRig','escortRig')
      run(s,18)
      const units = fighters(s)
      const engineers = s.units.filter(u=>!u.hostile && u.kind==='engineer')
      for (const [i,site] of [sites[0],sites.at(-1)].entries()) {
        advance(s,units.filter((_,j)=>j%2===i),s.level.grid.x(site.p)+2,s.level.grid.y(site.p)-1)
      }
      run(s,10)
      send(s,[engineers[0]],sites[0])
      send(s,[engineers[1]],sites.at(-1))
      run(s,100)
      won(s)
    }
  })
}

test('Default: brace against both batteries before sending a Rig to the shelter',()=>{
  for (const seed of seeds) {
    const s = start(6,seed)
    const [a,b] = marked(s,'X')
    assert.equal(s.build('gantry',s.level.grid.cell(3,28)),'')
    train(s,'escortRig','rocket','rocket')
    run(s,11)
    train(s,'sled','sled')
    run(s,22)
    const team = fighters(s)
    advance(s,team,22,18)
    send(s,team,a,true)
    send(s,team,b,true)
    run(s,24)
    advance(s,fighters(s),46,10)
    run(s,60)
    won(s)
  }
})

test('Charter Gate: breach the hub, escort the ledger and defend the vote',()=>{
  for (const seed of seeds) {
    const s = start(9,seed)
    train(s,'sled','sled','rocket','rocket','rocket','escortRig','escortRig','escortRig')
    run(s,28)
    const team = fighters(s)
    advance(s,team,24,11)
    send(s,team,marked(s,'H')[0],true)
    for (let i=0;i<6;i++) train(s,'raider','rifle')
    run(s,38)
    advance(s,fighters(s).filter(u=>u.kind!=='rifle'),47,10)
    advance(s,fighters(s).filter(u=>u.kind==='rifle'),47,21)
    run(s,15)
    const truck = marked(s,'L')
    assert.equal(s.command(truck,s.level.grid.cell(30,10)),'')
    send(s,truck,marked(s,'T')[0],true)
    run(s,100)
    won(s)
  }
})

test('Ledger Steps needs intact archives: a replacement Engineer can capture and saboteurs pause copying',()=>{
  const s = start(5)
  for (const u of s.units) if (u.weapon && u.hostile || u.kind==='engineer') u.hp = 0
  assert.equal(s.train('engineer'),'')
  run(s,7)
  const engineer = s.find('engineer')
  const [a,b] = marked(s,'A')
  for (const site of [a,b]) {
    assert.equal(s.command([engineer],site.p,site),'')
    for (let t=0;t<25 && !site.captured;t++) run(s,1)
    assert(site.captured)
  }
  const saboteur = s.add('rifle',b.p-1,true)
  saboteur.sentryPost = saboteur.p
  const before = s.chapter.goals[1].value
  run(s,2)
  assert(b.hp<b.max)
  assert.equal(s.chapter.goals[1].value,before)
  saboteur.hp = 0
  for (let t=0;t<30 && !s.result;t++) {
    for (const u of s.units.filter(u=>u.attacker)) u.hp = 0
    run(s,1)
  }
  won(s)
  assert.match(s.chapter.optional,/0%/)
  const loss = start(5)
  marked(loss,'A')[0].hp = 0
  loss.tick()
  assert.equal(loss.result,'lost')
})

test('Default launches reserves on the first breach, accepts replacement rigs, and shelter loss wins ties',()=>{
  for (const lose of [false,true]) {
    const s = start(6)
    s.find('escortRig').hp = 0
    assert.equal(s.train('escortRig'),'')
    run(s,10)
    const rig = s.find('escortRig')
    const [a,b] = marked(s,'X')
    const [shelter] = marked(s,'S')
    rig.p = shelter.p-1
    a.hp = 0
    s.tick()
    assert.equal(s.result,undefined)
    assert(s.units.some(u=>u.attacker))
    b.hp = 0
    if (lose) shelter.hp = 0
    s.tick()
    if (lose) assert.equal(s.result,'lost')
    else won(s)
  }
})

test('Witness Stones: reclaiming one of two breaks the signal; an intact relay can be retaken',()=>{
  const s = start(8)
  const [north,,south] = marked(s,'V')
  assert(s.korran.capture(north))
  assert(s.korran.capture(south))
  run(s,32)
  assert(!north.captured)
  assert.equal(s.chapter.goals[1].value,'45s')
  assert(s.korran.capture(north))
  for (let i=0;i<45;i++) {
    for (const u of s.units.filter(u=>u.attacker || u.kind==='engineer' && u.hostile)) u.hp = 0
    run(s,1)
  }
  won(s)
  const loss = start(8)
  const [a,b] = marked(loss,'V')
  a.hp = 0
  loss.tick()
  assert.equal(loss.result,undefined)
  b.hp = 0
  loss.tick()
  assert.equal(loss.result,'lost')
})

test('Charter Gate replaces the ledger, gates delivery on the hub and telegraphs the final assault',()=>{
  for (const lose of [false,true]) {
    const s = start(9)
    const [tribunal] = marked(s,'T')
    marked(s,'L')[0].hp = 0
    run(s,16)
    const [truck] = marked(s,'L')
    truck.p = tribunal.p-1
    s.tick()
    assert.equal(s.chapter.goals[1].label,'Ledger')
    marked(s,'H')[0].hp = 0
    s.tick()
    assert.match(s.chapter.alert,/10s/)
    run(s,10)
    const attackers = s.units.filter(u=>u.order?.target===tribunal)
    assert.equal(attackers.length,8)
    for (const u of attackers) u.hp = 0
    truck.hp = 0
    run(s,29)
    assert.equal(s.result,undefined)
    if (lose) tribunal.hp = 0
    run(s,1)
    if (lose) assert.equal(s.result,'lost')
    else won(s)
  }
})
