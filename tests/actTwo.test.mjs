import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({configFile:false,server:{middlewareMode:true,watch:null,hmr:false,ws:false}})
const { Mission } = await vite.ssrLoadModule('/src/sim/mission.ts')
const { dryCrossing,brassGauge,emptyFreight } = await vite.ssrLoadModule('/src/data/actTwo.ts')
await vite.close()

function run(s,seconds) {
  for (let i=0;i<seconds*20 && !s.result;i++) s.tick()
}

test('Reed Narrows sends one counterattack and requires a surviving shelter and combat vehicle',()=>{
  for (const save of [false,true]) {
    const s = new Mission(dryCrossing)
    const guns = s.units.filter(u=>u.kind==='turret')
    guns[0].hp = 0
    run(s,1)
    assert.equal(s.units.filter(u=>u.attacker).length,4)
    guns[1].hp = 0
    run(s,1)
    assert.equal(s.units.filter(u=>u.attacker).length,4)
    assert(!s.result)
    s.find('guard').p = dryCrossing.grid.cell(44,7)
    if (!save) s.find('shelter').hp = 0
    s.tick()
    assert.equal(s.result,save?'won':'lost')
  }
})

test('powered Repair Bay heals parked armor, unlocks Carriers and stops on blackout',()=>{
  const s = new Mission(dryCrossing), {cell} = dryCrossing.grid
  assert.equal(s.build('heavy',cell(7,18)),'')
  assert.equal(s.build('wind',cell(2,13)),'')
  run(s,12)
  assert.match(s.train('carrier'),/Repair Bay/)
  assert.equal(s.build('bay',cell(9,20)),'')
  run(s,8)
  assert.equal(s.train('carrier'),'')
  const u = s.find('carrier')
  u.hp = 100
  assert.equal(s.command([u],s.find('bay').p,s.find('bay')),'')
  run(s,7)
  assert(u.hp>100)
  s.find('wind').hp = 0
  run(s,1)
  const hp = u.hp
  run(s,2)
  assert.equal(u.hp,hp)
  assert(!s.find('bay').powered)
})

test('Glass Wells: intact capture releases one truck; reaching the gate or losing the crew ends play',()=>{
  for (const save of [true,false]) {
    const s = new Mission(brassGauge), {cell} = brassGauge.grid
    const pump = s.find('pump',true), engineer = s.find('engineer')
    assert.match(s.command([s.find('guard')],pump.p,pump),/Engineer/)
    engineer.p = cell(43,6)
    assert.equal(s.command([engineer],pump.p,pump),'')
    s.tick()
    const truck = s.find('truck')
    assert(truck && pump.captured && !s.result)
    assert.match(s.command([engineer],pump.p,pump),/secured/)
    if (save) truck.p = brassGauge.gate
    else truck.hp = 0
    s.tick()
    assert.equal(s.result,save?'won':'lost')
  }
  const s = new Mission(brassGauge)
  s.find('pump',true).hp = 0
  s.tick()
  assert.equal(s.result,'lost')
})

test('a replacement Engineer can take the optional manifest and provoke guards without freeing crews',()=>{
  const s = new Mission(brassGauge)
  s.find('engineer').hp = 0
  assert.equal(s.train('engineer'),'')
  run(s,7)
  const e = s.find('engineer'), manifest = s.find('manifest',true)
  e.p = brassGauge.grid.cell(28,27)
  assert.equal(s.command([e],manifest.p,manifest),'')
  s.tick()
  assert(manifest.captured)
  assert.equal(s.units.filter(u=>u.attacker).length,2)
  assert(!s.find('truck') && !s.result)
})

test('freight ambush changes lane; an in-transit delivery can fund one patrol after yard destruction',()=>{
  const s = new Mission(emptyFreight,undefined,1)
  run(s,35)
  const first = s.find('truck',true)
  assert.equal(first.order.p,emptyFreight.roads[0][0])
  first.hp = 0
  run(s,38)
  assert.equal(s.wave,0)
  assert.equal(s.find('truck',true).order.p,emptyFreight.roads[1][0])
  s.find('yard',true).hp = 0
  run(s,45)
  assert.equal(s.wave,1)
  assert(!s.find('truck',true) && !s.result)
  s.find('depot').hp = 0
  s.tick()
  assert.equal(s.result,'won')
})

test('capturing a yard grants exactly one discounted shipment and does not replace the depot objective',()=>{
  const s = new Mission(emptyFreight)
  const {cell} = emptyFreight.grid
  assert.equal(s.build('yard',cell(5,11)),'')
  assert.equal(s.train('engineer'),'')
  run(s,9)
  const e = s.find('engineer'), yard = s.find('yard',true)
  e.p = cell(32,6)
  assert.equal(s.command([e],yard.p,yard),'')
  s.tick()
  assert(yard.captured && !s.result)
  const start = s.credits
  assert.equal(s.train('truck'),'')
  assert.equal(s.credits,start-120)
  assert.equal(s.recruitPrice('truck'),240)
  run(s,13)
  assert(s.find('rocket'))
  assert(!s.find('truck'))
  s.find('depot').hp = 0
  s.tick()
  assert.equal(s.result,'won')
})
