import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({configFile:false,server:{middlewareMode:true,watch:null,hmr:false}})
const { combatReport, renderReport, synth } = await vite.ssrLoadModule('/src/audio/sounds.ts')
const { MenuScore, Score } = await vite.ssrLoadModule('/src/audio/score.ts')
const { longWithdrawal } = await vite.ssrLoadModule('/src/data/actThree.ts')
await vite.close()

function scoreHarness(t) {
  const starts = [], gains = []
  const context = {
    currentTime: 0,
    async decodeAudioData(data) {
      assert.equal(Buffer.from(data).toString('ascii',0,4),'OggS')
      return {numberOfChannels:2,length:480000,duration:10}
    },
    createGain() {
      const gain = {cancelScheduledValues(){},setTargetAtTime(value){ this.value = value }}
      gains.push(gain)
      return {gain,connect(){}}
    },
    createBufferSource() {
      return {connect(node){ return node },start(...args){ starts.push(args) },stop(){}}
    }
  }
  t.mock.method(globalThis,'fetch',async url => new Response(await readFile(`public${url}`)))
  const previous = globalThis.document
  globalThis.document = {hidden:false}
  t.after(() => { globalThis.document = previous })
  return {score:new Score(context,{}),context,starts,gains}
}

test('menu variations crossfade on one clock and resume in phase after the intro', async t => {
  const {context,starts,gains} = scoreHarness(t)
  const menu = new MenuScore(context,{})
  await menu.enter()
  assert.equal(starts.length,3)
  assert.ok(starts.every(([when,offset])=>when===starts[0][0] && offset===0))
  assert.ok(gains[0].value>0 && !gains[1].value && !gains[2].value)
  context.currentTime = starts[0][0]+12
  await menu.enter('Korran')
  assert.ok(!gains[1].value && gains[2].value>0)
  await menu.enter()
  assert.equal(starts.length,3)
  menu.stop(true)
  context.currentTime += 5
  await menu.enter('Veyra')
  assert.ok(gains[4].value>0 && !gains[5].value)
  assert.equal(starts.length,6)
  assert.ok(starts.slice(3).every(([,offset])=>Math.abs(offset-2)<1e-6))
  menu.stop(false)
  await menu.enter('Korran')
  assert.equal(starts.at(-1)[1],0)
})

test('a late menu download cannot restart music after deployment', async t => {
  const {context,starts} = scoreHarness(t)
  const menu = new MenuScore(context,{})
  const pending = menu.enter()
  menu.stop(false)
  await pending
  assert.equal(starts.length,0)
  await menu.enter('Veyra')
  assert.equal(starts.length,3)
})

test('mission progress survives combat and pause without drifting or restarting the stems', async t => {
  const {score,context,starts,gains} = scoreHarness(t)
  const turret = {kind:'turret',hostile:true,hp:1}
  const yard = {kind:'yard',hostile:true,hp:1}
  const truck = {kind:'truck',hostile:true,hp:1}
  const mix = () => gains.slice(-3).map(g => g.value)
  await score.load('firstLight')
  score.start()
  score.update('explore',[],0)
  assert.equal(mix()[1],0)
  score.update('explore',[],.1)
  const answer = mix()[1]
  score.update('explore',[],1)
  assert.ok(answer>0 && mix()[1]>answer)
  score.stop(false)
  await score.load('brokenSignal')
  score.start()
  score.update('combat',[{kind:'relay',hp:1}])
  assert.ok(mix()[1]>0 && mix()[2]===0)
  score.update('combat',[{kind:'depot',hp:1}])
  assert.ok(mix()[1]===0 && mix()[2]>0)
  score.stop(false)
  await score.load('spiceWar')
  score.start()
  const supply = ['crawler','refinery'].map(kind=>({kind,hostile:true,hp:1}))
  score.update('explore',supply,0)
  const pulse = mix()[1]
  score.update('explore',supply,.8)
  assert.ok(mix()[1]>pulse)
  score.update('warning',supply.slice(1))
  assert.ok(mix()[1]===0 && mix()[2]>0)
  score.stop(false)
  for (const [id,initial,progress] of [
    ['dryCrossing',[turret,turret],[turret]],
    ['brassGauge',[{kind:'pump'}],[{kind:'pump',captured:true}]],
    ['emptyFreight',[yard],[truck]]
  ]) {
    starts.length = 0
    await score.load(id)
    score.start()
    score.update('explore',initial)
    assert.equal(mix()[1],0)
    score.update('explore',progress)
    const objective = mix()
    assert.ok(objective[1]>0)
    score.update('combat',progress)
    assert.ok(mix()[2]>0)
    score.update('explore',progress)
    assert.deepEqual(mix(),objective)
    assert.equal(starts.length,3)
    context.currentTime += 3.04
    score.stop(true)
    score.start()
    assert.deepEqual(mix(),objective)
    assert.equal(starts.length,6)
    for (const [time,offset] of starts.slice(3)) {
      assert.equal(time,context.currentTime+.04)
      assert.ok(Math.abs(offset-3)<1e-6)
    }
    if (id==='emptyFreight') {
      score.update('explore',[])
      assert.equal(mix()[1],0)
      assert.ok(mix()[0]<objective[0])
    }
    score.stop(false)
  }
})

test('a deployed post sustains siege strings alongside any surviving chase', async t => {
  const {score,starts,gains} = scoreHarness(t)
  const truck = {kind:'truck',hostile:true,hp:1}
  const decoy = {...truck,p:longWithdrawal.decoy}
  const camp = {kind:'camp',hp:1}
  await score.load('longWithdrawal')
  score.start()
  const [,chase,siege] = gains
  score.update('explore',[truck,truck,decoy])
  assert.ok(chase.value>0 && siege.value===0)
  decoy.p++
  score.update('combat',[truck,camp,decoy])
  assert.ok(chase.value>0 && siege.value>0)
  score.update('warning',[{...truck,hp:0},{...truck,hostile:false},camp,decoy])
  assert.ok(chase.value===0 && siege.value>0)
  assert.equal(starts.length,3)
})

test('Korran objective parts adapt independently of battle without restarting', async t => {
  const {score,gains,starts} = scoreHarness(t)
  for (const id of ['redDust','tollOfIron','lastTrain','boneMarket','twoReceipts','defaultDebt','rearGuard','charterGate']) {
    starts.length = 0
    await score.load(id)
    score.start()
    const [base,part,battle] = gains.slice(-3)
    const opening = part.value
    const initialBase = base.value
    score.update('warning',[],.5)
    const half = part.value
    const warning = battle.value
    assert.ok(warning>0)
    score.update('combat',[],1)
    assert.ok(battle.value>warning)
    const full = part.value
    assert.ok(id==='lastTrain' ? opening>half && half>full : opening<half && half<full, id)
    if (id==='rearGuard' || id==='tollOfIron') assert.ok(base.value<initialBase)
    score.update('explore',[],1)
    assert.equal(battle.value,0)
    assert.equal(part.value,full)
    assert.equal(starts.length,3)
    score.stop(false)
  }
})

for (const id of ['nineKeys','witnessStones']) test(`${id} valves have independent voices across recapture, destruction and pause`, async t => {
  const {score,context,starts,gains} = scoreHarness(t)
  const valves = [1,2,3].map(cx=>({kind:'valve',cx,hp:1,captured:false}))
  const layers = id==='nineKeys' ? 4 : 5
  const voices = () => gains.slice(-layers).slice(1,4).map(g=>g.value>0)
  const loading = score.load(id)
  score.start()
  score.update('explore',valves)
  await loading
  assert.deepEqual(voices(),[false,false,false])
  valves[0].captured = valves[2].captured = true
  score.update('explore',valves)
  assert.deepEqual(voices(),[true,false,true])
  valves[0].captured = false
  score.update('combat',valves)
  assert.deepEqual(voices(),[false,false,true])
  if (id==='witnessStones') assert.ok(gains.at(-1).value>0)
  valves[0].hp = 0
  valves[1].captured = true
  score.update('explore',valves.slice(1))
  assert.deepEqual(voices(),[false,true,true])
  context.currentTime = 2.04
  score.stop(true)
  score.start()
  assert.deepEqual(voices(),[false,true,true])
  assert.equal(starts.length,2*layers)
  assert.ok(starts.slice(layers).every(([,offset])=>offset===2))
})

test('the link unifies the meters but only handover plays the coda', async t => {
  const {score,gains,starts} = scoreHarness(t)
  const link = {kind:'link',captured:false}
  const works = {kind:'works',hp:1,captured:false}
  await score.load('commonMeasure')
  score.start()
  score.update('explore',[link,works])
  const [split,united,battle] = gains
  assert.ok(split.value>0 && united.value===0)
  link.captured = true
  score.update('combat',[link,works])
  assert.ok(split.value===0 && united.value>0 && battle.value>0)
  score.stop(false)
  assert.equal(starts.length,3)
  await score.load('commonMeasure')
  score.start()
  score.update('explore',[link,works])
  works.captured = true
  score.stop(false)
  assert.equal(starts.length,7)
  score.stop(false)
  assert.equal(starts.length,7)
})

const ctx = {
  sampleRate:48000,
  createBuffer(_,length) {
    const data = new Float32Array(length)
    return { getChannelData:() => data }
  }
}

test('weapon rather than faction determines gunfire; hit and miss remain distinct',() => {
  for (const [weapon,cue] of [['rifle','rifleFire'],['rocket','rocketFire'],['turret','fire']]) {
    assert.equal(combatReport('enemyFire',weapon),combatReport(cue,weapon))
  }
  assert.notEqual(combatReport('fire','lancer'),combatReport('fire','guard'))
  assert.equal(combatReport('siege','bolt'),'bolt')
  assert.equal(combatReport('siege'),'rover')
  assert.notEqual(combatReport('impact','guard'),combatReport('miss','guard'))
  assert.equal(combatReport('move'),undefined)
})

test('combat variations have a clean envelope and headroom, with softer sand misses',() => {
  const energy = samples => samples.reduce((sum,x)=>sum+x*x,0)/samples.length
  const powers = {}
  for (const name of ['rifle','rocket','turret','guard','raider','lancer','rover','burst','shield','bolt','arc','impact','miss']) {
    const data = renderReport(ctx,name).getChannelData(0)
    assert.equal(Math.abs(data[0]),0)
    assert.equal(Math.abs(data.at(-1)),0)
    assert.ok(data.every(x=>Math.abs(x)<.9))
    assert.notDeepEqual(data,renderReport(ctx,name).getChannelData(0))
    powers[name] = energy(data)
    assert.ok(energy(data.slice(0,2400))>energy(data.slice(-2400))*10)
  }
  assert.ok(powers.miss<powers.impact)
})

test('Forge locks, folding guns and field repairs remain distinct without noise',t => {
  const random = Math.random
  Math.random = () => .5
  t.after(() => { Math.random = random })
  const clips = []
  for (const cue of ['deploy','pack','unfold','foldGun','unfoldGun','repair']) {
    const samples = synth(ctx,cue).getChannelData(0)
    assert.equal(Math.abs(samples[0]),0)
    assert.equal(Math.abs(samples.at(-1)),0)
    assert.ok(samples.some(x=>Math.abs(x)>.1))
    for (const other of clips) assert.ok(samples.length!==other.length || samples.some((x,i)=>x!==other[i]))
    clips.push(samples)
  }
})
