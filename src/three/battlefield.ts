import * as T from 'three'
import { height as H, width as W, siteSize, type Building, type Level } from '../data/rules'
import type { Entity } from '../sim/entity'
import type { Mission } from '../sim/mission'
import { MapCamera } from './camera'
import { faction } from './livery'
import { model, animateModel, extension, heading } from './models'
import { TacticalOverlay } from './overlay'
import { exposure, Terrain } from './terrain'

export class BattlefieldView {
  readonly scene = new T.Scene()
  readonly camera: MapCamera
  readonly overlay = new TacticalOverlay()
  private terrain: Terrain
  private actors = new Map<Entity,T.Group>()
  private owners = new Map<T.Object3D,Entity>()
  private spare = new Map<string,T.Group[]>()
  private labels = new Map<Entity,number>()
  private previews = new Map<Building|'wagon',T.Group>()
  private sun = new T.DirectionalLight(0xffe6bd,2.35)
  private density = 1
  private pressure = 0
  private motion = matchMedia('(prefers-reduced-motion: reduce)')
  quality = 1

  constructor(private renderer:T.WebGLRenderer,private host:HTMLElement,private level:Level) {
    const {cols,rows} = level.grid
    this.camera = new MapCamera(level.grid)
    this.terrain = new Terrain(level,renderer.capabilities.maxTextureSize)
    const light = this.sun, sky = exposure(level)
    if (sky) light.color.setHex(sky.sun)
    if (level.id==='emptyFreight') light.color.setHex(0xfff7ee)
    if (level.id==='brassGauge') light.color.setHex(0xe0eeff)
    if (level.id==='longWithdrawal') light.color.setHex(0xffcca0)
    if (level.id==='nineKeys') light.color.setHex(0xfff6dc)
    if (level.id==='commonMeasure') light.color.setHex(0xdaf4ff)
    light.target.position.set(cols/2,0,rows/2)
    const offset = sky ? new T.Vector3(...sky.offset) : level.id==='longWithdrawal' ? new T.Vector3(-32,23,-12) :
      level.id==='nineKeys' ? new T.Vector3(-12,38,-9) : new T.Vector3(-18,32,-14)
    light.position.copy(light.target.position).add(offset)
    light.castShadow = true
    light.shadow.mapSize.setScalar(Math.min(2048,renderer.capabilities.maxTextureSize))
    const span = Math.hypot(cols,rows)*.54
    Object.assign(light.shadow.camera,{left:-span,right:span,bottom:-span,top:span,near:1,far:90})
    light.shadow.camera.updateProjectionMatrix()
    light.shadow.normalBias = .017
    light.shadow.bias = -.0002
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = T.PCFShadowMap
    this.scene.background = new T.Color(0xa46740)
    this.scene.add(this.terrain,light,light.target,new T.HemisphereLight(0xe2edff,0xe4ac89,1.68))
    renderer.domElement.style.pointerEvents = 'none'
    host.prepend(renderer.domElement,this.overlay.canvas)
    this.resize()
  }

  resize() {
    const {clientWidth,clientHeight} = this.host
    if (!clientWidth || !clientHeight) return
    const fullscreen = !!document.fullscreenElement
    this.camera.resize(clientWidth,clientHeight,fullscreen)
    const {width:w,height:h} = this.camera
    this.overlay.canvas.style.width = fullscreen ? `${w}px` : ''
    this.overlay.canvas.style.height = fullscreen ? `${h}px` : ''
    this.terrain.extend((clientWidth-w)/(2*W*this.camera.zoom),(clientHeight-h)/(2*H*this.camera.zoom))
    this.density = window.devicePixelRatio
    const ratio = Math.min(this.density,2,this.renderer.capabilities.maxTextureSize/Math.max(clientWidth,clientHeight),
      Math.sqrt(8388608/(clientWidth*clientHeight)))
    const backing = this.quality===0 ? Math.min(1,ratio) : ratio
    this.renderer.setSize(Math.round(clientWidth*backing),Math.round(clientHeight*backing),false)
    this.overlay.canvas.width = Math.round(w*ratio)
    this.overlay.canvas.height = Math.round(h*ratio)
  }

  adapt(delta:number) {
    if (this.density!==window.devicePixelRatio) this.resize()
    if (document.hidden || delta<=0) return
    this.pressure += delta>35 ? Math.min(100,delta) : delta<22 ? -delta : 0
    this.pressure = T.MathUtils.clamp(this.pressure,-12000,3000)
    if ((this.pressure===3000 && this.quality>0) || (this.pressure===-12000 && this.quality<1)) {
      this.quality += this.pressure>0 ? -.5 : .5
      this.pressure = 0
      this.sun.castShadow = this.quality===1
      this.resize()
    }
  }

  private key(u:Entity) {
    return u.kind+faction(this.level,u)+(u.packed ? ':packed' : '')
  }

  private actor(u:Entity) {
    const paint = faction(this.level,u)
    const key = this.key(u)
    const group = this.spare.get(key)?.pop() ?? model(u.kind,paint,'korran' in this.level)
    group.name = key
    group.scale.setScalar(1)
    group.rotation.set(0,0,0)
    this.actors.set(u,group)
    this.owners.set(group,u)
    this.scene.add(group)
    if (u.convertible) animateModel(group,u,0,true,true)
    const bounds = new T.Box3().setFromObject(group)
    const rise = Math.sqrt(W*W-H*H)
    this.labels.set(u,Math.max(u.size*H/2,bounds.max.y*rise+(group.position.z-bounds.min.z)*H)+12)
    return group
  }

  labelHeight(u:Entity) {
    return this.labels.get(u) ?? H
  }

  pick():Entity|undefined {
    const hits = this.camera.picker.intersectObjects([...this.actors.values()])
    for (const hit of hits) {
      let node:T.Object3D|null = hit.object
      while (node?.visible) {
        const owner = this.owners.get(node)
        if (owner) return owner
        node = node.parent
      }
    }
  }

  private preview(kind:Building|'wagon',p:number,angle=0,invalid=false) {
    let ghost = this.previews.get(kind)
    if (!ghost) {
      ghost = model(kind,faction(this.level),'korran' in this.level)
      const material = new T.MeshBasicMaterial({color:0xd6faff,transparent:true,opacity:.25,depthWrite:false})
      ghost.userData.material = material
      ghost.traverse(part => {
        if (part instanceof T.Mesh) {
          part.material = material
          part.castShadow = false
        }
      })
      this.previews.set(kind,ghost)
      this.scene.add(ghost)
    }
    const {x,y} = this.level.grid
    const r = kind==='wagon' ? .5 : siteSize(kind)/2
    ghost.userData.material.color.setHex(invalid ? 0xff5747 : 0xd6faff)
    ghost.rotation.y = kind==='wagon' ? -heading(angle) : 0
    ghost.position.set(x(p)+r,0,y(p)+r)
    ghost.visible = true
  }

  draw(sim:Mission,building:Building|undefined,hover:number,deploying?:Entity,angle=0) {
    this.terrain.update(sim)
    for (const [u,group] of this.actors) {
      if (sim.units.includes(u) && group.name===this.key(u)) continue
      this.actors.delete(u)
      this.labels.delete(u)
      this.owners.delete(group)
      group.removeFromParent()
      const key = group.name
      const pool = this.spare.get(key) ?? []
      pool.push(group)
      this.spare.set(key,pool)
    }
    const pixelsPerTile = this.camera.zoom*W
    for (const u of sim.units) {
      const body = this.actors.get(u) ?? this.actor(u)
      const shift = u.kind==='forge' && u.transition ? (1-extension(u,this.motion.matches))/2 : 0
      body.position.set(u.cx-shift,0,u.cy-shift)
      const fine = this.quality>0 && pixelsPerTile*Math.sqrt(u.size) >= (this.quality===1 ? 65 : 105)
      animateModel(body,u,sim.time,fine,this.motion.matches)
    }
    for (const ghost of this.previews.values()) ghost.visible = false
    const error = deploying ? sim.deploymentError(deploying,hover) : ''
    if (deploying && (deploying.kind==='forge' || deploying.kind==='wagon'))
      this.preview(deploying.kind,hover,angle,!!error)
    else if (building) this.preview(building,hover)
    this.renderer.render(this.scene,this.camera.lens)
    return error
  }

  dispose() {
    for (const pool of this.spare.values()) for (const actor of pool) this.scene.add(actor)
    const resources = new Set<T.Material|T.BufferGeometry|T.Texture>()
    this.scene.traverse(node => {
      if (!(node instanceof T.Mesh)) return
      if (node instanceof T.InstancedMesh) node.dispose()
      resources.add(node.geometry)
      for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
        resources.add(mat)
        if (mat.map) resources.add(mat.map)
      }
    })
    for (const item of resources) item.dispose()
    this.sun.shadow.dispose()
    this.scene.clear()
    this.renderer.renderLists.dispose()
    this.renderer.domElement.remove()
    this.overlay.canvas.remove()
  }
}
