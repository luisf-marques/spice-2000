import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({configFile:false,server:{middlewareMode:true,watch:null,hmr:false,ws:false}})
const { Mission } = await vite.ssrLoadModule('/src/sim/mission.ts')
const { longWithdrawal,nineKeys,commonMeasure } = await vite.ssrLoadModule('/src/data/actThree.ts')
await vite.close()

function run(s,seconds) {
  for (let i=0;i<seconds*20 && !s.result;i++) s.tick()
}

test('both columns can be intercepted by concentrating fire before deployment, ignoring the decoy',()=>{
  const s = new Mission(longWithdrawal,undefined,1)
  const posts = longWithdrawal.columns.map(c=>s.units.find(u=>u.p===c.start))
  for (const kind of ['rocket','rocket','rocket','rocket','rover','rover']) assert.equal(s.train(kind),'')
  assert.equal(s.retrofit(),'')
  for (let t=0;t<48 && !s.result;t++) {
    if (t===9) {
      s.train('lancer')
      s.train('lancer')
    }
    const target = posts[0].hp>0 && t<25 ? posts[0] : posts[1]
    for (const u of s.units.filter(u=>u.fighter && !u.order))
      s.command([u],target.p,target)
    run(s,1)
  }
  assert.equal(s.result,'won')
  assert.match(s.chapter.optional,/intercepted/)
})

test('powered reconnaissance distinguishes the decoy; escaped posts become separate siege targets',()=>{
  const s = new Mission(longWithdrawal,undefined,1)
  const f = s.operation.finale
  const decoy = s.units.find(u=>u.p===longWithdrawal.decoy)
  assert.equal(f.symbol(decoy),'?')
  assert.equal(s.build('hangar',longWithdrawal.grid.cell(7,25)),'')
  run(s,7)
  assert.equal(f.routes.length,2)
  assert.equal(f.symbol(decoy),'X')
  decoy.hp = 0
  run(s,65)
  const camps = s.units.filter(u=>u.kind==='camp')
  assert.equal(camps.length,2)
  assert.equal(s.result,undefined)
  const tiles = s.units.flatMap(u=>u.cells)
  assert.equal(new Set(tiles).size,tiles.length)
  for (const u of camps) u.hp = 0
  s.tick()
  assert.equal(s.result,'won')
  assert.match(s.chapter.optional,/missed/)
})

test('Meridian can reclaim an undefended valve and an Engineer can take it back',()=>{
  const s = new Mission(nineKeys,undefined,2)
  const [north,south] = s.units.filter(u=>u.kind==='valve')
  assert(s.operation.capture(north))
  run(s,40)
  assert.equal(north.captured,false)
  s.find('relay').hp = 0
  assert(s.operation.capture(south))
  s.tick()
  assert.equal(s.result,undefined)
  assert(s.operation.capture(north))
  s.tick()
  assert.equal(s.result,'won')
})

test('only one clan patrol may be active; losing two valve houses ends the mission',()=>{
  const s = new Mission(nineKeys)
  const f = s.operation.finale
  assert.equal(s.build('lodge',nineKeys.grid.cell(3,25)),'')
  run(s,8)
  const before = s.units.length
  assert.equal(f.callPatrol(),'')
  assert.match(f.callPatrol(),/active/)
  assert.equal(s.units.length,before+3)
  for (const v of s.units.filter(u=>u.kind==='valve').slice(0,2)) v.hp = 0
  s.tick()
  assert.equal(s.result,'lost')
})

test('Headwaters accounts for local production and power separately until a fighter restores the link',()=>{
  const s = new Mission(commonMeasure,undefined,1)
  const {eastHQ,link} = commonMeasure
  const west = s.credits
  assert.equal(s.train('rocket'),'')
  assert.equal(s.budget(eastHQ),commonMeasure.eastCredits-140)
  assert.equal(s.credits,west)
  s.find('wind').hp = 0
  s.tick()
  assert(!s.find('light').powered)
  assert(s.find('barracks').powered)
  assert(!s.operation.capture(s.find('works')))
  const lancer = s.units.find(u=>u.kind==='lancer' && u.cy>20)
  assert.equal(s.command([lancer],link,s.find('link')),'')
  run(s,14)
  assert(!s.split)
  assert.equal(s.credits,west+commonMeasure.eastCredits-140+s.delivered)
  assert(s.find('light').powered)
  assert.equal(s.budget(eastHQ),s.credits)
  assert(!s.operation.capture(s.find('works')))
})

test('either command can finish the handover, but simultaneous loss of both takes precedence',()=>{
  for (const loss of ['hq','eastHQ','both','works']) {
    const s = new Mission(commonMeasure)
    s.find('lancer').p = commonMeasure.grid.cell(27,26)
    s.find('bunker').hp = 0
    s.tick()
    const works = s.find('works')
    if (loss==='works') works.hp = 0
    else {
      assert(s.operation.capture(works))
      if (loss!=='eastHQ') s.hq.hp = 0
      if (loss!=='hq') s.find('eastHQ').hp = 0
    }
    s.tick()
    assert.equal(s.result,loss==='both' || loss==='works' ? 'lost' : 'won')
  }
})

test('a surviving command can rebuild lost infantry production and replace the Engineer after linking',()=>{
  for (const loss of ['hq','eastHQ']) {
    const s = new Mission(commonMeasure)
    for (const kind of [loss,'barracks','mast','engineer']) s.find(kind).hp = 0
    s.tick()
    assert(!s.result)
    assert.equal(s.activeHQ.kind,loss==='hq'?'eastHQ':'hq')
    s.find('lancer').p = commonMeasure.grid.cell(27,26)
    s.tick()
    const x = loss==='hq'?46:3
    assert.equal(s.build('barracks',commonMeasure.grid.cell(x,11)),'')
    run(s,6)
    assert.equal(s.build('mast',commonMeasure.grid.cell(x+2,11)),'')
    run(s,7)
    assert.equal(s.train('engineer'),'')
    run(s,7)
    assert(s.find('engineer'))
  }
})
