import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  configFile:false, appType:'custom', server:{middlewareMode:true,watch:null,hmr:false,ws:false}
})
test.after(() => vite.close())
let attempt = 0
async function load(t,save) {
  t.after(() => { delete globalThis.localStorage })
  globalThis.localStorage = {
    getItem:key => save.get(key),
    setItem:(key,value) => save.set(key,value)
  }
  return vite.ssrLoadModule(`/src/campaign.ts?attempt=${++attempt}`)
}

test('Korran unlocks independently and Demo never changes either save', async t => {
  const save = new Map([['dune3000.completed.firstLight','true']])
  const {korran,veyra,campaignResult,missionLabel} = await load(t,save)
  assert.equal(korran.levels.length,9)
  assert.equal(korran.unlocked.size,1)
  assert.equal(missionLabel(korran.levels[0]),'Mission 01')
  for (const level of korran.levels) campaignResult(level,true,true)
  assert.equal(save.size,1)
  assert.equal(korran.unlocked.size,1)
  for (const [i,level] of korran.levels.entries()) {
    assert(korran.unlocked.has(level))
    assert.equal(campaignResult(level,false,false).after,i)
    assert.equal(campaignResult(level,true,false).after,i+1)
  }
  assert.equal(veyra.unlocked.size,2)
  const reload = await load(t,save)
  assert.equal(reload.korran.completed,9)
  assert.equal(reload.veyra.completed,1)
})

test('ownership follows first victories, not mission access, replays or losses', async t => {
  const save = new Map()
  const {levels,campaignResult,unlocked} = await load(t,save)
  assert.equal(levels.length,9)
  for (const [i,level] of levels.entries()) {
    assert(unlocked.has(level))
    assert.equal(unlocked.size,i+1)
    assert.equal(campaignResult(level,false,false).after,i)
    const win = campaignResult(level,true,false)
    assert.deepEqual([win.before,win.after],[i,i+1])
    assert.equal(campaignResult(level,true,false).before,i+1)
    assert.equal(campaignResult(level,false,false).after,i+1)
  }
  assert(!save.has('dune3000.complete'))
  const reload = await load(t,save)
  assert.equal(reload.campaignResult(reload.levels[0],false,false).after,9)
})

test('an Act II save unlocks only 07, then each Act III victory persists across reloads', async t => {
  const save = new Map(['firstLight','brokenSignal','spiceWar','dryCrossing','brassGauge','emptyFreight']
    .map(id => [`dune3000.completed.${id}`,'true']))
  let campaign = await load(t,save)
  for (const [i,id] of ['longWithdrawal','nineKeys','commonMeasure'].entries()) {
    const {levels,unlocked,campaignResult} = campaign
    assert.deepEqual([...unlocked],levels.slice(0,7+i))
    const level = levels[6+i]
    assert.equal(level.id,id)
    assert.equal(campaignResult(level,true,false).after,7+i)
    assert.equal(save.get(`dune3000.completed.${id}`),'true')
    campaign = await load(t,save)
  }
  assert.equal(campaign.campaignResult(campaign.levels[8],false,false).after,9)
})

test('legacy unlocks prove two conquests but not final completion', async t => {
  const save = new Map([['dune3000.brokenSignal','true'],['dune3000.spiceWar','true']])
  const {levels,campaignResult,unlocked} = await load(t,save)
  assert(!unlocked.has(levels[3]))
  assert.equal(campaignResult(levels[2],false,false).after,2)
  assert.equal(campaignResult(levels[2],true,false).after,3)
  assert(unlocked.has(levels[3]))
  assert.equal(save.get('dune3000.completed.spiceWar'),'true')
})

test('legacy completion unlocks only 04 and migrates without Demo writes', async t => {
  const legacy = new Map([['dune3000.brokenSignal','true'],['dune3000.spiceWar','true'],['dune3000.complete','true']])
  const save = new Map(legacy)
  const {levels,campaignResult,unlocked} = await load(t,save)
  assert.deepEqual([...unlocked],levels.slice(0,4))
  assert.equal(campaignResult(levels[5],true,true).after,6)
  assert.deepEqual(save,legacy)
  assert.equal(campaignResult(levels[3],false,false).after,3)
  for (const key of legacy.keys()) save.delete(key)
  const reload = await load(t,save)
  assert.equal(reload.unlocked.size,4)
  assert.equal(reload.campaignResult(reload.levels[3],true,false).after,4)
  assert.equal((await load(t,save)).unlocked.size,5)
})

test('out-of-order Demo results preview earlier regions without touching campaign state', async t => {
  const save = new Map()
  const {levels,campaignResult,unlocked} = await load(t,save)
  assert.equal(campaignResult(levels[8],true,true).after,9)
  assert.equal(campaignResult(levels[7],false,true).after,7)
  assert.equal(campaignResult(levels[1],false,true).after,1)
  assert.equal(campaignResult(levels[0],false,false).after,0)
  assert.equal(save.size,0)
  assert.equal(unlocked.size,1)
})

test('the atlas offers Headwaters after Nine Gates and awards full control only on victory', async t => {
  await load(t,new Map())
  const {levels,campaignResult} = await vite.ssrLoadModule('/src/campaign.ts')
  const {showTerritories} = await vite.ssrLoadModule('/src/ui/territoryMap.ts')
  globalThis.document = {querySelector:() => ({src:'crest'})}
  t.after(() => { delete globalThis.document })
  const action = {}
  const root = {querySelectorAll:() => [],querySelector:selector => selector==='button' ? action : {}}
  let selected
  function render(level,won) {
    showTerritories(root,campaignResult(level,won,true),target => { selected = target })
  }
  render(levels[7],true)
  assert.match(root.innerHTML,/9\/10 held/)
  assert.match(root.innerHTML,/Headwaters, Korran, Mission 09/)
  action.onclick()
  assert.equal(selected,levels[8])
  render(selected,false)
  assert.match(root.innerHTML,/Headwaters · No territory changed/)
  render(selected,true)
  assert.match(root.innerHTML,/10\/10 held/)
  assert.match(root.innerHTML,/Headwaters · Full control/)
  assert.equal(action.textContent,'Replay Mission 09')
})

test('unavailable storage keeps progress in this tab', async t => {
  t.mock.method(console,'warn',()=>{})
  const fail = () => { throw new Error('Storage disabled') }
  const campaign = await load(t,{get:fail,set:fail})
  for (const level of campaign.levels) campaign.campaignResult(level,true,false)
  assert.equal(campaign.campaignResult(campaign.levels[2],false,false).after,9)
  assert.match(campaign.storageNotice,/this tab/)
})

test('a failed write does not leave a gap when storage recovers', async t => {
  t.mock.method(console,'warn',()=>{})
  const save = new Map()
  const campaign = await load(t,save)
  const write = globalThis.localStorage.setItem
  globalThis.localStorage.setItem = () => { throw new Error('Full') }
  campaign.campaignResult(campaign.levels[0],true,false)
  assert.match(campaign.storageNotice,/this tab/)
  globalThis.localStorage.setItem = write
  campaign.campaignResult(campaign.levels[1],true,false)
  assert.equal(campaign.storageNotice,'')
  assert.equal((await load(t,save)).unlocked.size,3)
})
