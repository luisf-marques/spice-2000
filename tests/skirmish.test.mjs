import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({configFile:false,appType:'custom',server:{middlewareMode:true,watch:null,hmr:false}})
const { Mission } = await vite.ssrLoadModule('/src/sim/mission.ts')
const { skirmishLevel } = await vite.ssrLoadModule('/src/data/skirmish.ts')
await vite.close()

function battle(korran=false,survival=false,adaptive=true,arena='Narrows') {
  return new Mission(skirmishLevel(korran,arena,survival,adaptive),undefined,1)
}
function run(s,ticks) {
  for (let i=0;i<ticks && !s.result;i++) s.tick()
}

test('both houses can win on each map with production and attack-move alone',()=>{
  for (const arena of ['Narrows','Twin Basins']) for (const korran of [false,true]) {
    for (const survival of [false,true]) {
      const s = battle(korran,survival,true,arena)
      const destination = s.level.grid.cell(survival ? 14 : 40,16)
      for (let i=0;i<8500 && !s.result;i++) {
        if (i%100===0) {
          s.train(korran ? 'raider' : 'guard')
          s.train(i%200 ? 'rifle' : 'rocket')
        }
        if (i>=480 && i%240===0) {
          const team = s.units.filter(u=>u.fighter && (!u.order || u.cx<14))
          if (team.length) assert.equal(s.command(team,destination,undefined,'advance'),'')
        }
        s.tick()
      }
      assert.equal(s.result,'won',s.skirmish.title)
      if (survival) {
        assert.equal(s.wave,6)
        assert.ok(!s.approaching)
      } else assert.ok(!s.find('depot'))
    }
  }
})

test('losing HQ takes priority even if the depot falls on the same tick',()=>{
  const s = battle()
  s.hq.hp = s.find('depot').hp = 0
  s.tick()
  assert.equal(s.result,'lost')
})

test('adaptive waves change timing and counter armor without adding attackers',()=>{
  for (const adaptive of [true,false]) {
    const s = battle(false,true,adaptive)
    for (let i=0;i<5;i++) s.add('guard',s.level.grid.cell(6+i,6),false)
    run(s,800)
    const squad = s.units.filter(u=>u.attacker)
    assert.equal(squad.length,4)
    assert.equal(squad.filter(u=>u.kind==='rocket').length,adaptive ? 2 : 1)
    assert.equal(s.skirmish.nextWave,adaptive ? 70 : 78)
  }
  const s = battle(false,true)
  s.hq.hp = 200
  run(s,800)
  assert.equal(s.skirmish.nextWave,90)
})

test('Mast repairs consume parts only while powered and deliveries restock them',()=>{
  const s = battle()
  const guard = s.find('guard')
  guard.hp -= 30
  s.find('mast').powered = false
  run(s,20)
  assert.equal(guard.hp,guard.max-30)
  s.find('mast').powered = true
  run(s,20)
  assert.equal(guard.hp,guard.max-22)
  assert.equal(s.skirmish.parts,52)
  run(s,400)
  assert.ok(s.delivered>=100)
  assert.equal(s.skirmish.parts,30+20*Math.floor(s.delivered/100))
})

test('Forge mechanics need a deployed station and only powered salvage adds parts',()=>{
  const s = battle(true)
  const car = s.find('raider',false)
  car.p = s.level.grid.cell(10,18)
  car.hp -= 40
  run(s,20)
  assert.equal(car.hp,car.max-24)
  assert.equal(s.pack(s.find('forge')),'')
  run(s,100)
  assert.equal(car.hp,car.max-24)
  const mill = s.find('reclaimer')
  for (const powered of [false,true]) {
    mill.powered = powered
    s.add('raider',s.level.grid.cell(20,12),true).hp = 0
    s.tick()
    assert.equal(s.skirmish.parts,powered ? 84 : 44)
  }
})

test('storm crosses sand, spares rock and slows both armies',()=>{
  const s = battle()
  const c = s.level.grid.cell
  const guard = s.find('guard')
  const enemy = s.add('raider',c(19,12),true)
  s.time = 67
  guard.p = c(17,8)
  assert.ok(!s.skirmish.exposed(guard))
  guard.p = c(17,12)
  for (const u of [guard,enemy]) {
    u.next = u.p+1
    u.angle = 0
    s.act(u)
    assert.ok(Math.abs(u.progress-u.speed*.05*.6)<1e-8)
  }
  s.time = 80
  assert.ok(!s.skirmish.exposed(guard))
})
