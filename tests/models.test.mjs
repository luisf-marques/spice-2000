import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3 } from 'three'
import { createServer } from 'vite'

const vite = await createServer({configFile:false,server:{middlewareMode:true,watch:null,hmr:false}})
const { model, animateModel } = await vite.ssrLoadModule('/src/three/models.ts')
const { Entity, SiteJob } = await vite.ssrLoadModule('/src/sim/entity.ts')
const { vehicles } = await vite.ssrLoadModule('/src/data/rules.ts')
const { firstLight } = await vite.ssrLoadModule('/src/data/firstLight.ts')
await vite.close()
const grid = firstLight.grid

test('mission structures occupy their two-tile footprint and idle without motion',() => {
  for (const [kind,part,axis] of [
    ['bay','hoist','position'], ['pump','beam','rotation'], ['manifest','scan','rotation'],
    ['shelter','fineCooler','rotation'], ['workshop','fineCooler','rotation'],
    ['hangar','kite','position'], ['lodge','fineCooler','rotation'], ['camp','scan','rotation'],
    ['valve','handwheel','rotation'], ['link','scan','rotation'], ['works','sluice','position'],
  ]) {
    const group = model(kind,false)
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

test('only the carrier recoils; support units walk or roll without weapons',() => {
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
