import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3 } from 'three'
import { createServer } from 'vite'

const vite = await createServer({configFile:false,server:{middlewareMode:true,watch:null,hmr:false}})
const { model, animateModel } = await vite.ssrLoadModule('/src/three/models.ts')
const { faction } = await vite.ssrLoadModule('/src/three/livery.ts')
const { Entity, SiteJob } = await vite.ssrLoadModule('/src/sim/entity.ts')
const { vehicles } = await vite.ssrLoadModule('/src/data/rules.ts')
const { firstLight } = await vite.ssrLoadModule('/src/data/firstLight.ts')
const { korranLevels } = await vite.ssrLoadModule('/src/data/korran.ts')
await vite.close()
const grid = firstLight.grid

test('house paint follows the opponent and capture, not the unit kind',() => {
  const friendly = new Entity('raider',4,grid,false)
  const enemy = new Entity('raider',5,grid,true)
  const archive = new Entity('valve',8,grid,true)
  assert.equal(faction(firstLight,friendly),'veyra')
  assert.equal(faction(firstLight,enemy),'korran')
  for (const level of korranLevels) {
    assert.equal(faction(level,friendly),'korran')
    assert.equal(faction(level,enemy),level.tier<=3?'veyra':'meridian')
  }
  const receipts = korranLevels.find(level=>level.id==='twoReceipts')
  assert.equal(faction(receipts,archive),'meridian')
  archive.captured = true
  assert.equal(faction(receipts,archive),'korran')
  const hull = paint => model('raider',paint).children.find(node=>!node.name).geometry
  for (const other of ['veyra','korran']) {
    assert.notDeepEqual(hull('meridian').attributes.position.array,hull(other).attributes.position.array)
  }
})

test('convoy escort rolls on three axles and recoils with its short-range weapon',() => {
  const rig = model('escortRig','korran')
  const unit = new Entity('escortRig',10,grid)
  const wheels = rig.children.filter(part=>part.name==='fineAxle')
  assert.equal(wheels.length,3)
  animateModel(rig,unit,0)
  unit.next = 11
  unit.progress = .125
  unit.cooldown = vehicles.shield.cooldown
  animateModel(rig,unit,1)
  assert.ok(wheels.every(wheel=>wheel.rotation.z<0))
  assert.ok(rig.getObjectByName('gun').position.x<0)
  animateModel(rig,unit,1,true,true)
  assert.ok(wheels.every(wheel=>wheel.rotation.z===0))
  assert.ok(rig.getObjectByName('gun').position.x===0)
})

test('folding the Forge retracts its ramp and feet without changing another workshop',() => {
  const workshop = model('forge','korran'), other = model('forge','korran')
  const unit = new Entity('forge',10,grid)
  unit.job = new SiteJob('raider')
  animateModel(workshop,unit,0)
  const width = group => new Box3().setFromObject(group,true).max.z
  const foot = workshop.getObjectByName('outrigger')
  const open = Math.abs(foot.position.z)
  assert.ok(width(workshop)>.85 && width(workshop)<=1)
  assert.ok(workshop.getObjectByName('busy').visible)
  unit.transition = {toPacked:true,ticks:40,angle:0}
  animateModel(workshop,unit,2)
  const halfway = Math.abs(foot.position.z)
  assert.ok(halfway<open)
  assert.equal(workshop.getObjectByName('busy').visible,false)
  animateModel(workshop,unit,2,true,true)
  assert.equal(Math.abs(foot.position.z),open)
  unit.transition = undefined
  unit.packed = true
  unit.size = 1
  animateModel(workshop,unit,4)
  assert.ok(width(workshop)<.5 && width(other)>.85)
  assert.ok(Math.abs(foot.position.z)<halfway && workshop.getObjectByName('ramp').rotation.z>0)
  unit.next = 11
  unit.progress = .2
  animateModel(workshop,unit,5)
  assert.notEqual(workshop.getObjectByName('treads').position.x,0)
  animateModel(workshop,new Entity('forge',10,grid),6)
  assert.equal(width(workshop),width(other))
  assert.ok(workshop.getObjectByName('ramp').rotation.z<0)
})

test('wagon keeps its base facing while tracking targets and stows its gun to travel',() => {
  const unit = new Entity('wagon',10,grid), wagon = model('wagon','korran')
  const mount = wagon.getObjectByName('mount')
  unit.facing = Math.PI/2
  unit.angle = Math.PI/3
  unit.cooldown = vehicles.arc.cooldown
  animateModel(wagon,unit,1)
  assert.equal(wagon.rotation.y,-Math.PI/2)
  assert.ok(mount.rotation.y>0 && wagon.getObjectByName('gun').position.x<0)
  const raised = mount.position.y
  unit.packed = true
  animateModel(wagon,unit,2)
  assert.ok(mount.position.y<raised && mount.rotation.y===0)
  assert.ok(wagon.getObjectByName('gun').position.x===0)
  assert.equal(wagon.getObjectByName('gun').visible,false)
  unit.packed = false
  animateModel(wagon,unit,3)
  assert.ok(wagon.getObjectByName('gun').visible)
})

test('Breach Sled lowers its spades while braced, then resets for the next move',() => {
  const unit = new Entity('sled',10,grid), sled = model('sled','korran')
  unit.brace = 1
  unit.cooldown = vehicles.bolt.cooldown
  animateModel(sled,unit,1)
  assert.ok(sled.getObjectByName('spade').rotation.z>0 && sled.getObjectByName('gun').position.x<0)
  unit.brace = 0
  animateModel(sled,unit,2,true,true)
  assert.equal(sled.getObjectByName('spade').rotation.z,0)
  assert.ok(sled.getObjectByName('gun').position.x===0)
})

test('Korran campaign models do not replace the original Veyra opponent templates',() => {
  for (const kind of ['raider','hq','barracks','refinery','vault','wind','mast','barrier','crawler']) {
    const geometry = industrial => model(kind,'korran',industrial).children.find(part=>!part.name).geometry
    const legacy = geometry(false)
    assert.notDeepEqual(geometry(true).attributes.position.array,legacy.attributes.position.array,kind)
    assert.equal(geometry(false),legacy,kind)
  }
})

test('mission structures occupy their two-tile footprint and idle without motion',() => {
  for (const [kind,part,axis] of [
    ['reclaimer','crusher','rotation'], ['motorPool','fineCooler','rotation'], ['gantry','hammer','position'],
    ['bay','hoist','position'], ['pump','beam','rotation'], ['manifest','scan','rotation'],
    ['shelter','fineCooler','rotation'], ['workshop','fineCooler','rotation'],
    ['hangar','kite','position'], ['lodge','fineCooler','rotation'], ['camp','scan','rotation'],
    ['valve','handwheel','rotation'], ['link','scan','rotation'], ['works','sluice','position'],
  ]) {
    const group = model(kind,['reclaimer','motorPool','gantry'].includes(kind) ? 'korran' : 'veyra')
    const site = new Entity(kind,4,grid)
    const joint = group.getObjectByName(part)
    animateModel(group,site,1)
    const bounds = new Box3().setFromObject(group)
    for (const dim of ['x','z']) {
      assert.ok(bounds.min[dim]>=-1 && bounds.min[dim]<-.8,kind)
      assert.ok(bounds.max[dim]<=1 && bounds.max[dim]>.8,kind)
    }
    const running = joint[axis].toArray()
    animateModel(group,site,2,true,true)
    const idle = joint[axis].toArray()
    assert.notDeepEqual(running,idle,kind)
    site.powered = false
    animateModel(group,site,3)
    assert.deepEqual(joint[axis].toArray(),idle,kind)
  }
})

test('clan radio and both commands retain their footprint and powered signals',() => {
  for (const kind of ['radio','eastHQ','bunker']) {
    const site = new Entity(kind,4,grid)
    const group = model(kind,site.hostile)
    animateModel(group,site,1)
    const bounds = new Box3().setFromObject(group)
    for (const dim of ['x','z']) {
      const r = site.size/2
      assert.ok(bounds.min[dim]>=-r && bounds.min[dim]<.1-r,kind)
      assert.ok(bounds.max[dim]<=r && bounds.max[dim]>r-.1,kind)
    }
    const signals = group.getObjectByName('lights')
    assert.ok(signals.visible,kind)
    site.powered = false
    animateModel(group,site,2)
    assert.equal(signals.visible,false,kind)
  }
})

test('the scouting kite banks only after construction and lands when motion is reduced',() => {
  const group = model('hangar',false)
  const kite = group.getObjectByName('kite')
  const site = new Entity('hangar',4,grid)
  site.job = new SiteJob('hangar')
  animateModel(group,site,1)
  const docked = kite.position.clone()
  site.job = undefined
  animateModel(group,site,2,false)
  assert.ok(kite.position.y>docked.y && kite.rotation.z!==0)
  animateModel(group,site,3,true,true)
  assert.deepEqual(kite.position,docked)
  assert.equal(kite.rotation.z,0)
})

test('freight yard opens its shutter during dispatch and closes on blackout',() => {
  const group = model('yard',true)
  const yard = new Entity('yard',4,grid,true)
  const door = group.getObjectByName('shutter')
  yard.job = new SiteJob('truck',true)
  animateModel(group,yard,1)
  assert.ok(door.scale.y<.1)
  yard.powered = false
  animateModel(group,yard,2)
  assert.equal(door.scale.y,1)
})

test('the carrier recoils; support units walk or roll without weapons',() => {
  const carrier = model('carrier',false)
  const unit = new Entity('carrier',10,grid)
  unit.cooldown = vehicles.carrier.cooldown
  animateModel(carrier,unit,1)
  assert.ok(carrier.getObjectByName('gun').position.x<0)
  for (const [kind,joint] of [['truck','fineAxle'],['engineer','stepA']]) {
    const group = model(kind,false)
    const support = new Entity(kind,10,grid)
    assert.equal(group.getObjectByName('gun'),undefined)
    animateModel(group,support,0)
    support.next = 11
    support.progress = .125
    animateModel(group,support,1)
    assert.ok(group.getObjectByName(joint).rotation.z!==0)
  }
})

test('wheel travel follows displacement, not turning or the previous occupant of a pooled model',() => {
  const car = model('guard',false)
  const axle = car.getObjectByName('fineAxle')
  const scout = new Entity('guard',10,grid)
  animateModel(car,scout,0)
  scout.next = 11
  scout.angle = .4
  animateModel(car,scout,1)
  assert.ok(axle.rotation.z===0)
  scout.progress = .25
  animateModel(car,scout,2)
  assert.ok(axle.rotation.z<0)
  animateModel(car,new Entity('guard',21,grid),3)
  assert.ok(axle.rotation.z===0)
})

test('squad members stagger their steps and settle when motion is reduced',() => {
  const squad = model('rifle',false)
  const unit = new Entity('rifle',10,grid)
  animateModel(squad,unit,0)
  unit.next = 11
  unit.progress = .125
  animateModel(squad,unit,1)
  const legs = squad.children.filter(part=>part.name==='stepA')
  assert.ok(new Set(legs.map(part=>part.rotation.z)).size>1)
  assert.ok(squad.getObjectByName('torso').position.y>0)
  animateModel(squad,unit,2,true,true)
  assert.ok(legs.every(part=>part.rotation.z===0))
  assert.equal(squad.getObjectByName('torso').position.y,0)
})

test('cooling machinery respects construction, blackout, detail level and recovery',() => {
  const factory = model('light',false)
  const fan = factory.getObjectByName('fineCooler')
  const site = new Entity('light',4,grid)
  site.job = new SiteJob('light')
  animateModel(factory,site,1)
  assert.equal(fan.rotation.y,0)
  site.job = undefined
  site.powered = false
  animateModel(factory,site,2)
  assert.equal(fan.rotation.y,0)
  site.powered = true
  animateModel(factory,site,3,false)
  assert.equal(fan.visible,false)
  animateModel(factory,site,4)
  assert.ok(fan.visible && fan.rotation.y!==0)
})
