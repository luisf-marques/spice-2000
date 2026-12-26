import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  configFile:false, appType:'custom', server:{middlewareMode:true,watch:null,hmr:false}
})
const load = name => vite.ssrLoadModule(`/src/${name}.ts`)
const { Mission } = await load('sim/mission')
const { durations, cost, capacity, refineryStorage } = await load('data/rules')
const { step } = await load('sim/entity')
const { firstLight } = await load('data/firstLight')
const { brokenSignal } = await load('data/brokenSignal')
const { spiceWar } = await load('data/spiceWar')
const { korranLevels } = await load('data/korran')
const { commonMeasure } = await load('data/actThree')
const { skirmishLevel } = await load('data/skirmish')
await vite.close()

function run(s,seconds) {
  for (let i=0;i<Math.round(seconds/step);i++) s.tick()
}
function build(s,kind,x,y) {
  assert.equal(s.build(kind,s.level.grid.cell(x,y)),'')
  run(s,durations[kind])
}

test('only powered Korran mills credit hostile vehicle wrecks, once, separately from Spice',()=>{
  const s = new Mission(korranLevels[0])
  const start = s.credits
  const wreck = (kind,hostile) => {
    s.add(kind,s.level.grid.cell(44,6),hostile).hp = 0
    s.tick()
  }
  wreck('raider',false)
  wreck('rocket',true)
  wreck('turret',true)
  assert.equal(s.credits,start)
  wreck('raider',true)
  s.tick()
  assert.equal(s.credits,start+50)
  s.find('wind').hp = 0
  s.tick()
  wreck('guard',true)
  assert.equal(s.salvage,50)
  build(s,'wind',2,9)
  for (let i=0;i<15;i++) wreck('guard',true)
  assert.equal(s.salvage,600)
  assert.equal(s.credits,start+600-cost.wind)
  assert.equal(s.delivered,0)
  assert.equal(s.stored,0)
})

test('Korran replaces its screen from separate producers without unlocking Veyra units',()=>{
  const s = new Mission(korranLevels[2])
  for (const u of s.units) if (!u.hostile && u.fighter) u.hp = 0
  s.tick()
  assert.match(s.train('guard'),/Unavailable/)
  assert.match(s.train('engineer'),/Unavailable/)
  assert.equal(s.train('raider'),'')
  assert.equal(s.train('escortRig'),'')
  run(s,durations.escortRig)
  const raider = s.find('raider',false), rig = s.find('escortRig')
  assert(raider.fighter && rig.fighter && raider.speed>rig.speed)
  assert.equal(rig.armor,'heavy')
  assert.match(new Mission(spiceWar).train('raider'),/Unavailable/)
})

test('the same Forge crosses a pass and resumes its paid queue with no duplicate or refund',()=>{
  const s = new Mission(korranLevels[1])
  const forge = s.find('forge'), c = s.level.grid.cell
  const paid = s.credits-cost.raider
  assert.equal(s.train('raider'),'')
  run(s,1)
  const remaining = forge.job.ticks
  forge.hp -= 40
  forge.rally = c(15,14)
  assert.equal(s.pack(forge),'')
  run(s,4)
  assert(forge.mobile && !forge.canRally && !s.blocked.has(forge.p))
  assert.match(s.buildError('forge'),/Already/)
  assert.match(s.deploy(forge,c(20,18)),/rock/)
  assert.match(s.deploy(forge,s.hq.p),/occupied/)
  assert.equal(s.deploy(forge,c(15,14)),'')
  for(let i=0;i<500 && !forge.transition;i++) s.tick()
  assert(forge.transition)
  assert.equal(forge.p,c(15,14))
  assert(forge.cells.every(p=>s.blocked.has(p)))
  assert.equal(forge.job.ticks,remaining)
  assert.equal(s.funds,paid)
  run(s,8)
  assert.equal(forge.rally,undefined)
  assert.equal(forge.hp,forge.max-40)
  assert.equal(s.find('forge'),forge)
  assert.equal(forge.job,undefined)
  assert.equal(s.units.filter(u=>u.kind==='raider' && !u.hostile).length,3)
})

test('unfold cancellation and destruction release reservations; packing works without power',()=>{
  const s = new Mission(korranLevels[1])
  const forge = s.find('forge'), footprint = forge.cells
  s.find('wind').hp = 0
  s.tick()
  assert(!forge.powered)
  assert.equal(s.pack(forge),'')
  run(s,4)
  assert.equal(s.deploy(forge,forge.p),'')
  s.cancelTransition(forge)
  assert(forge.mobile && footprint.every(q=>!s.blocked.has(q)))
  assert.equal(s.deploy(forge,forge.p),'')
  forge.hp=0
  s.tick()
  assert(footprint.every(q=>!s.blocked.has(q)))
  assert.equal(s.build('forge',forge.p),'')
})

test('two-wagon limit counts queue, travel and deployed forms; guns need grid power and facing',()=>{
  const s = new Mission(korranLevels[2])
  assert.equal(s.train('wagon'),'')
  assert.equal(s.train('wagon'),'')
  assert.match(s.train('wagon'),/Limit/)
  run(s,14)
  const wagon = s.find('wagon')
  assert(wagon.packed && wagon.mobile && !wagon.weapon)
  assert.equal(s.deploy(wagon,wagon.p,0),'')
  run(s,4)
  assert.equal(wagon.weapon,'arc')
  assert.equal(s.load,145)
  assert.match(s.train('wagon'),/Limit/)
  const rear = s.add('rifle',wagon.p-1,true)
  const front = s.add('rifle',wagon.p+2,true)
  s.tick()
  assert(s.shots.some(shot=>shot.weapon==='arc' && shot.tx===front.cx))
  assert(!wagon.covers(rear.cx,rear.cy))
  assert(wagon.covers(wagon.cx+1,wagon.cy+Math.sqrt(3)*56/40))
  s.find('wind').hp = 0
  s.tick()
  assert(!wagon.powered)
})

test('losing the Gantry pauses an active Sled until tooling returns',()=>{
  const s = new Mission(korranLevels[8])
  const forge = s.find('forge'), gantry = s.find('gantry')
  assert.equal(s.train('sled'),'')
  gantry.hp = 0
  run(s,3)
  assert.equal(forge.job.ticks,durations.sled/step)
  build(s,'gantry',3,28)
  run(s,durations.sled)
  assert(s.find('sled'))
})

test('wrecks work without a Mill, reject competing claims, interrupt and expire without healing twice',()=>{
  const s = new Mission(korranLevels[0])
  const [a,b] = s.units.filter(u=>u.kind==='raider')
  a.hp = b.hp = 40
  s.find('reclaimer').hp = 0
  const p = a.p+1
  s.add('raider',p,true).hp=0
  s.tick()
  assert.equal(s.salvage,0)
  assert.equal(s.command([a],p),'')
  assert.match(s.command([b],p),/claimed/)
  run(s,2)
  a.hit = .14
  run(s,.2)
  assert.equal(a.hp,40)
  assert(!s.wrecks[0].claim)
  assert.equal(s.command([a],p),'')
  run(s,4)
  assert.equal(a.hp,66)
  assert.equal(s.wrecks.length,0)
  s.add('raider',p,true).hp=0
  s.tick()
  run(s,45)
  assert.equal(s.wrecks.length,0)
  assert.equal(a.hp,66)
})

test('First Light rewards surviving Scouts without requiring them or banked credits',()=>{
  for (const lost of [false,true]) {
    const s = new Mission(firstLight)
    if (lost) s.find('guard').hp = 0
    s.wave = firstLight.waves.length
    s.delivered = firstLight.quota
    s.tick()
    assert.equal(s.result,'won')
    assert.match(s.chapter.optional,lost ? /missed/ : /earned/)
  }
})

test('Water Road needs continuous radar between targets for the commendation, not victory',()=>{
  for (const first of ['relay','depot']) for (const outage of ['none','between','last']) {
    const s = new Mission(brokenSignal)
    build(s,'wind',1,7)
    build(s,'barracks',3,7)
    build(s,'mast',5,7)
    s.find(first).hp = 0
    s.tick()
    assert.match(s.chapter.optional,/linked/)
    if (outage!=='none') s.find('wind').hp = 0
    if (outage==='between') {
      s.tick()
      build(s,'wind',1,7)
      assert(s.radarOnline)
    }
    s.find(first==='relay'?'depot':'relay').hp = 0
    s.tick()
    assert.equal(s.result,'won')
    assert.match(s.chapter.optional,outage==='none' ? /earned/ : /missed/)
  }
})

test('a Scout can recover the dispatch before depot loss; missing it still reveals Meridian',()=>{
  for (const recover of [true,false]) {
    const s = new Mission(spiceWar,undefined,1)
    assert.equal(s.dispatchMarker,spiceWar.dispatch)
    if (recover) {
      s.command([s.find('guard')],s.dispatchMarker)
      run(s,15)
      assert.match(s.chapter.optional,/Meridian/)
      assert(!s.result)
    }
    s.find('depot').hp = 0
    s.tick()
    assert.equal(s.dispatchMarker,undefined)
    s.find('refinery',true).hp = 0
    s.tick()
    assert.equal(s.result,'won')
    assert.match(s.chapter.optional,recover ? /recovered/ : /missed/)
    assert.match(s.chapter.victory,recover ? /confirm/ : /Meridian/)
  }
})

test('opening supports two squads, free power recovery, and no early radar',()=>{
  const s = new Mission(firstLight)
  assert.match(s.buildError('refinery'),/Wind Array/)
  assert.match(s.buildError('barracks'),/Wind Array/)
  assert.equal(s.build('wind',firstLight.grid.cell(1,4)),'')
  assert.match(s.buildError('refinery'),/Wind Array/)
  run(s,durations.wind)
  build(s,'barracks',3,4)
  build(s,'refinery',7,5)
  assert.equal(s.credits,2*cost.rifle)
  assert.equal(s.train(),'')
  assert.equal(s.train(),'')
  run(s,5)
  s.find('wind').hp = 0
  s.tick()
  const ticks = s.find('barracks').job.ticks
  run(s,1)
  assert.equal(s.find('barracks').job.ticks,ticks)
  assert.equal(s.find('refinery').powered,false)
  assert.equal(s.price('wind'),0)
  build(s,'wind',1,4)
  run(s,5)
  assert.equal(s.units.filter(u=>u.kind==='rifle').length,2)
  assert.equal(s.radarOnline,false)
  assert.match(s.buildError('mast'),/Unavailable/)
})

test('fleet cap includes the first Crawler, reserves the production slot and charges local funds once',()=>{
  for (const [level,limit] of [[korranLevels[2],2],[korranLevels[3],3],[korranLevels[5],3],
    [korranLevels[6],4],[commonMeasure,4],[skirmishLevel(false,'Narrows',true,false),4]]) {
    const s = new Mission(level)
    const east = s.split && s.budget(level.eastHQ)
    for (let i=1;i<limit;i++) {
      const before = s.credits
      assert.equal(s.buildCrawler(),'')
      assert.match(s.buildCrawler(),/busy/)
      assert.equal(s.credits,before-150)
      run(s,8)
      assert.equal(s.crawlers.length,i+1)
    }
    if (s.split) assert.equal(s.budget(level.eastHQ),east)
    assert.match(s.buildCrawler(),/limit/)
  }
})

test('a paid Crawler pauses for power and blocked exits, and replaces a total loss without duplication',()=>{
  const s = new Mission(brokenSignal)
  build(s,'wind',1,7)
  build(s,'refinery',7,9)
  const site = s.find('refinery')
  assert.equal(s.buildCrawler(),'')
  s.crawlers[0].hp = 0
  site.powered = false
  run(s,2)
  assert.equal(site.job.remaining,8)
  assert.match(s.buildCrawler(),/power/)
  site.powered = true
  const blockers = [...new Set(s.exits(site))].map(p=>s.add('rifle',p,false))
  run(s,9)
  assert.equal(s.crawlers.length,0)
  assert.match(s.buildCrawler(),/blocked/)
  blockers[0].hp = 0
  run(s,.1)
  assert.equal(s.crawlers.length,1)
  assert.equal(site.job,undefined)
  assert.equal(s.buildCrawler(),'')
  run(s,8)
  s.crawlers[1].hp = 0
  s.tick()
  assert.equal(site.job,undefined)
  s.crawlers[0].hp = 0
  s.tick()
  const credits = s.credits
  run(s,8)
  assert.equal(s.crawlers.length,1)
  assert.equal(s.credits,credits)
})

test('rebuilding a Refinery with a surviving Crawler does not provide another free unit',()=>{
  const s = new Mission(firstLight)
  build(s,'wind',1,4)
  build(s,'refinery',7,5)
  const original = s.find('crawler')
  s.command([original],0,undefined,'stop')
  assert.equal(s.buildCrawler(),'')
  s.find('refinery').hp = 0
  s.tick()
  build(s,'refinery',7,5)
  assert.deepEqual(s.crawlers,[original])
  build(s,'vault',3,4)
  assert.match(s.buildCrawler(),/credits/)
})

test('extra Crawlers choose distinct fields, warn on exposure, and respect manual orders',()=>{
  const s = new Mission(skirmishLevel(false,'Narrows',true,false))
  const [home,south,north] = s.level.fields
  const gun = s.add('turret',south+1,true)
  gun.cooldown = 100
  assert.equal(s.buildCrawler(),'')
  run(s,8.1)
  const [first,second] = s.crawlers
  assert.equal(first.field,home)
  assert.equal(second.field,south)
  assert.match(s.crawlerWarning,/enemy range/)
  assert.equal(s.buildCrawler(),'')
  run(s,8.1)
  const third = s.crawlers[2]
  assert.equal(third.field,north)
  assert.equal(s.crawlerWarning,'')
  assert.equal(s.command([second],north),'')
  run(s,1)
  assert.equal(second.field,north)
  assert.equal(s.command([second],0,undefined,'stop'),'')
  s.deposits.set(north,0)
  run(s,1)
  assert.equal(third.field,south)
  assert.equal(second.field,undefined)
  assert.equal(second.order.type,'stop')
})

test('two simultaneous unloads respect the last storage slots and only grant parts for accepted cargo',()=>{
  const s = new Mission(skirmishLevel(false,'Narrows',true,false))
  const [first] = s.crawlers
  const second = s.add('crawler',first.p-s.level.grid.cols,false)
  first.cargo = second.cargo = capacity
  s.stored = refineryStorage-125
  const parts = s.skirmish.parts
  run(s,2)
  assert.equal(s.delivered,125)
  assert.equal(s.stored,refineryStorage)
  assert.equal(first.cargo+second.cargo,75)
  assert.equal(s.skirmish.parts,parts+20)
  assert.equal(s.buildCrawler(),'')
  run(s,2)
  assert.equal(s.delivered,200)
  assert.equal(s.skirmish.parts,parts+40)
})

test('Broken Signal: a second Crawler pays for itself while a southern push clears both targets',()=>{
  const c = brokenSignal.grid.cell
  function opening(seed,extra) {
    const s = new Mission(brokenSignal,undefined,seed)
    build(s,'wind',1,7)
    build(s,'refinery',7,9)
    if (extra) assert.equal(s.buildCrawler(),'')
    run(s,1)
    build(s,'barracks',3,7)
    run(s,1)
    const barracks = s.find('barracks')
    assert.equal(s.command([barracks],c(10,20)),'')
    run(s,2)
    const army = ()=>s.units.filter(u=>u.fighter)
    assert.equal(s.command(army(),c(12,20),undefined,'advance'),'')
    let recruited = 0, income
    for (let t=20;t<150 && !s.result;t+=5) {
      if (!barracks.waiting.length) assert.equal(s.train(++recruited%3 ? 'rocket' : 'rifle'),'')
      if (t===90) {
        income = s.delivered-(extra ? cost.crawler : 0)
        assert.equal(s.crawlers.length,extra ? 2 : 1)
      }
      if (t>=50 && t%10===0)
        assert.equal(s.command(army(),s.find('depot') ? c(37,22) : c(39,8),undefined,'advance'),'')
      run(s,5)
    }
    assert.equal(s.result,'won')
    return income
  }
  for (const seed of [1,2,72]) assert.ok(opening(seed,true)>opening(seed,false))
})

test('partial delivery holds excess, spending restores space and preserves quota progress',()=>{
  const s = new Mission(firstLight)
  build(s,'wind',1,4)
  build(s,'refinery',7,5)
  const u = s.find('crawler')
  const initial = s.credits
  s.stored = refineryStorage-25
  u.cargo = capacity
  run(s,3)
  assert.equal(s.delivered,25)
  assert.equal(s.credits,initial+refineryStorage)
  assert.equal(u.cargo,capacity-25)
  assert.equal(u.harvestActivity,undefined)
  build(s,'vault',3,4)
  assert.equal(s.delivered,capacity)
  assert.equal(s.stored,refineryStorage-cost.vault+capacity-25)
  assert(s.storage>=firstLight.quota)
  assert.equal(s.find('vault').mobile,false)
  s.stored = refineryStorage+50
  s.find('vault').hp = 0
  s.tick()
  assert.equal(s.storageLoss,50)
  assert.equal(s.credits,initial+refineryStorage)
  assert.equal(s.delivered,capacity)
})

test('only a completed powered mast enables radar, including after a blackout',()=>{
  const s = new Mission(brokenSignal)
  build(s,'wind',1,7)
  assert.match(s.buildError('mast'),/Barracks/)
  build(s,'barracks',3,7)
  assert.equal(s.build('mast',brokenSignal.grid.cell(5,7)),'')
  assert(!s.radarOnline)
  run(s,durations.mast)
  assert(s.radarOnline)
  s.find('wind').hp = 0
  s.tick()
  assert(!s.radarOnline)
  build(s,'wind',1,7)
  assert(s.radarOnline)
  s.find('mast').hp = 0
  s.tick()
  assert(!s.radarOnline)
})

test('advanced production pauses before income; retrofit unlocks Lancers only at its own factory',()=>{
  const s = new Mission({...spiceWar,credits:5000})
  build(s,'wind',1,9)
  build(s,'refinery',7,9)
  build(s,'light',3,9)
  assert.match(s.train('lancer'),/Retrofit/)
  assert.equal(s.retrofit(),'')
  assert.match(s.retrofit(),/busy/)
  run(s,durations.retrofit)
  assert.equal(s.train('lancer'),'')
  run(s,durations.lancer)
  assert(s.find('lancer')?.fighter)
  build(s,'barracks',5,9)
  build(s,'heavy',1,12)
  assert(!s.find('heavy').powered)
  assert(s.find('refinery').powered)
  assert.equal(s.train('rover'),'')
  build(s,'wind',1,15)
  assert(s.find('heavy').powered)
  const balance = s.credits
  s.tick()
  assert.equal(s.find('heavy').job.kind,'rover')
  assert.equal(s.credits,balance-cost.rover)
  s.find('light').hp = 0
  s.tick()
  build(s,'light',3,9)
  assert.match(s.train('lancer'),/Retrofit/)
})

test('barricades respect occupancy, block navigation, and release their tile when destroyed',()=>{
  const s = new Mission({...spiceWar,credits:5000})
  build(s,'wind',1,9)
  build(s,'barracks',3,9)
  assert.match(s.invalid('barrier',s.hq.p),/occupied/)
  build(s,'barrier',5,9)
  const wall = s.find('barrier')
  assert(!wall.mobile && !wall.canRally && s.blocked.has(wall.p))
  wall.hp = 0
  s.tick()
  assert(!s.blocked.has(wall.p))
  for (let x=1;x<=6;x++) build(s,'barrier',x,11)
  assert.match(s.buildError('barrier'),/Limit/)
})
