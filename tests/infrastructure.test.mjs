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
await vite.close()

function run(s,seconds) {
  for (let i=0;i<Math.round(seconds/step);i++) s.tick()
}
function build(s,kind,x,y) {
  assert.equal(s.build(kind,s.level.grid.cell(x,y)),'')
  run(s,durations[kind])
}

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
