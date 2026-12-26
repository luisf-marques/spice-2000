import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { createServer } from 'vite'

const vite = await createServer({configFile:false,server:{middlewareMode:true,watch:null,hmr:false}})
const { MapCamera } = await vite.ssrLoadModule('/src/three/camera.ts')
const { grid,width,height } = await vite.ssrLoadModule('/src/data/rules.ts')
await vite.close()

const map = grid(48,30,() => 'sand')

test('wheel zoom anchors the pointed tile and fullscreen still fits the entire map',()=>{
  const camera = new MapCamera(map)
  camera.resize(1200,720)
  camera.centerOn(24*width,15*height)
  const anchor = camera.getWorldPoint(420,290)
  const base = camera.zoom
  camera.zoomAt(420,290,2)
  assert.equal(camera.zoom,base*2)
  assert.ok(camera.getWorldPoint(420,290).distanceTo(anchor)<1e-6)
  camera.resize(1200,720,true)
  camera.zoomAt(420,290,2)
  assert.ok(Math.abs(camera.worldView.width-map.cols*width)<1e-6)
  camera.resize(1200,720)
  assert.ok(camera.getWorldPoint(420,290).distanceTo(anchor)<1e-6)
  camera.zoomAt(420,290,.1)
  assert.equal(camera.zoom,base)
})

test('fullscreen fits all four map corners in the available HUD space without stretching',() => {
  const camera = new MapCamera(map)
  for (const [w,h] of [[704,346],[2334,1026],[448,282]]) {
    camera.resize(w,h,true)
    camera.centerOn(0,0)
    assert.ok(camera.width<=w+1e-6 && camera.height<=h+1e-6)
    assert.ok(Math.abs(camera.width-w)<1e-6 || Math.abs(camera.height-h)<1e-6)
    for (const x of [0,1]) for (const y of [0,1]) {
      const clip = new Vector3(x*map.cols,0,y*map.rows).project(camera.lens)
      assert.ok(Math.abs(clip.x*w/2-(x-.5)*camera.width)<1e-6)
      assert.ok(Math.abs(clip.y*h/2-(.5-y)*camera.height)<1e-6)
      const hit = camera.getWorldPoint(x*camera.width,y*camera.height)
      assert.ok(Math.abs(hit.x-x*map.cols*width)<1e-6)
      assert.ok(Math.abs(hit.y-y*map.rows*height)<1e-6)
    }
    camera.resize(w,h)
    assert.equal(camera.width,w)
    assert.equal(camera.height,h)
  }
})

test('leaving fullscreen restores the last map focus, including a mission started fullscreen',() => {
  const camera = new MapCamera(map)
  camera.resize(1280,800,true)
  camera.centerOn(10*width,15*height)
  camera.resize(1280,800)
  assert.ok(camera.worldView.contains(5*width,14*height))
  camera.centerOn(29*width,15*height)
  const before = camera.worldView
  camera.resize(1694,1026,true)
  camera.resize(1850,1026,true)
  camera.resize(1280,800)
  assert.equal(camera.worldView.centerX,before.centerX)
  assert.equal(camera.worldView.centerY,before.centerY)
})

test('panning reaches both opposite corners after a window resize',() => {
  const camera = new MapCamera(map)
  for (const [w,h] of [[1280,900],[2560,1080],[1920,1080],[1280,900]]) {
    camera.resize(w,h)
    camera.centerOn(0,0)
    const first = camera.getWorldPoint(0,0)
    camera.centerOn(map.cols*width,map.rows*height)
    const last = camera.getWorldPoint(w,h)
    assert.ok(first.length()<1e-6)
    assert.ok(Math.abs(last.x-map.cols*width)<1e-6 && Math.abs(last.y-map.rows*height)<1e-6)
  }
})

test('projected tile centers match the HUD at the widest borderless scale after pan and resize',() => {
  const camera = new MapCamera(map)
  for (const [w,h] of [[1610,1010],[812,480],[2800,1000],[900,700]]) {
    camera.resize(w,h)
    camera.centerOn(22*width,14*height)
    const view = camera.worldView
    assert.ok(Math.abs(view.width-map.cols*width)<1e-6 || Math.abs(view.height-map.rows*height)<1e-6)
    assert.ok(view.width<=map.cols*width+1e-6 && view.height<=map.rows*height+1e-6)
    for (const [x,z] of [[21.5,14.5],[23.5,12.5],[20.5,15.5]]) {
      const clip = new Vector3(x,0,z).project(camera.lens)
      const a = (clip.x+1)*w/2, b = (1-clip.y)*h/2
      assert.ok(Math.abs(a-(x*width-view.x)*camera.zoom)<1e-6)
      assert.ok(Math.abs(b-(z*height-view.y)*camera.zoom)<1e-6)
      const hit = camera.getWorldPoint(a,b)
      assert.equal(Math.floor(hit.x/width),Math.floor(x))
      assert.equal(Math.floor(hit.y/height),Math.floor(z))
    }
  }
})

test('camera corners stay inside the map at maximum zoom out and edge pan',() => {
  const camera = new MapCamera(map)
  camera.resize(1920,1080)
  for (const direction of [-1,1]) {
    camera.centerOn(direction*10000,direction*10000)
    const top = camera.getWorldPoint(0,0)
    const bottom = camera.getWorldPoint(camera.width,camera.height)
    assert.ok(top.x>=-1e-6 && top.y>=-1e-6)
    assert.ok(bottom.x<=map.cols*width+1e-6 && bottom.y<=map.rows*height+1e-6)
  }
})
