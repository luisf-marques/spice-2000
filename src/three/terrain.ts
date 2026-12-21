import * as T from 'three'
import { ground, paintSand, seeded } from '../art'
import { width as W, height as H, type Level } from '../data/rules'
import { noise } from '../sandstone'
import type { Mission } from '../sim/mission'

const groundTint: Partial<Record<Level['id'], number>> = {
  dryCrossing: 0xffd29e, brassGauge: 0xd4e8ff,
  longWithdrawal: 0xffc7af, nineKeys: 0xffedc3, commonMeasure: 0xd9f0ee,
}

function landscape({grid,id}:Level,limit:number) {
  const {cols,rows} = grid
  const canvas = document.createElement('canvas')
  const scale = Math.max(1,Math.min(2,Math.floor(limit/Math.max(cols*W,rows*H))))
  canvas.width = cols*W*scale
  canvas.height = rows*H*scale
  const relief = ground(canvas.getContext('2d',{willReadFrequently:true})!,grid,scale)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  const surface = new T.PlaneGeometry(cols,rows,cols*10,rows*10)
  surface.rotateX(-Math.PI/2)
  surface.translate(cols/2,0,rows/2)
  const v = surface.attributes.position
  for (let i=0;i<v.count;i++) {
    const x = v.getX(i), z = v.getZ(i)
    const col = Math.min(canvas.width-1,Math.round(x*W*scale))
    const row = Math.min(canvas.height-1,Math.round(z*H*scale))
    const rock = relief[row*canvas.width+col]
    const drift = Math.sin(z*2.15+x*.6+noise(x*.6,z*.45)*2)
    // Traversable cells stay just below the zero plane used by wheels and decals.
    const dune = -.014*(1+drift)
    v.setY(i,rock>11 ? (rock-11)/30 : rock>2 ? 0 : dune)
  }
  surface.computeVertexNormals()
  const color = groundTint[id] ?? 0xffffff
  const mesh = new T.Mesh(surface,new T.MeshStandardMaterial({
    color,map,bumpMap:map,bumpScale:.026,roughness:id==='emptyFreight' ? .72 : .96
  }))
  mesh.receiveShadow = mesh.castShadow = true
  return mesh
}

function outskirts({grid:{cols,rows},id}:Level,sides:boolean,sign:number,depth:number) {
  const span = sides ? rows : cols
  const edge = sign<0 ? 0 : sides ? cols : rows
  const strip = document.createElement('canvas')
  const repeat = 12
  strip.width = (sides ? repeat : span)*W
  strip.height = (sides ? span : repeat)*H
  const start = sign<0 ? -repeat : edge
  paintSand(strip.getContext('2d')!,1,sides ? start*W : 0,sides ? 0 : start*H)
  const map = new T.CanvasTexture(strip)
  map.colorSpace = T.SRGBColorSpace
  map.wrapS = map.wrapT = T.MirroredRepeatWrapping

  const width = sides ? depth : span, height = sides ? span : depth
  const surface = new T.PlaneGeometry(width,height,Math.ceil(width*4),Math.ceil(height*4))
  surface.rotateX(-Math.PI/2)
  const {position,uv} = surface.attributes
  const colors = new T.BufferAttribute(new Float32Array(position.count*3),3)
  for (let i=0;i<position.count;i++) {
    const x = position.getX(i)+(sides ? edge+sign*(depth/2-.25) : span/2)
    const z = position.getZ(i)+(sides ? span/2 : edge+sign*(depth/2-.25))
    const distance = sign*((sides ? x : z)-edge)
    const fade = T.MathUtils.smoothstep(distance,0,4)
    const wind = z*1.35+x*.48+noise(x*.35,z*.3)*2.4
    const ridge = Math.pow(.5+.5*Math.cos(wind),3)
    // Tuck the seam below playable ground and soften contrast beyond the boundary.
    position.setXYZ(i,x,-.055+fade*(ridge*.55+noise(x*.22,z*.16)*.4),z)
    uv.setXY(i,sides ? (x-start)/repeat : x/span,1-(sides ? z/span : (z-start)/repeat))
    const shade = 1-.34*fade
    colors.setXYZ(i,shade,shade,shade)
  }
  surface.setAttribute('color',colors)
  surface.computeVertexNormals()
  return new T.Mesh(surface,new T.MeshStandardMaterial({
    color:groundTint[id] ?? 0xffffff,map,bumpMap:map,bumpScale:.026,vertexColors:true
  }))
}

function seam(level:Level,p:number) {
  const {grid} = level
  const bed = new T.Group()
  bed.position.set(grid.x(p)+.5,.003,grid.y(p)+.5)
  const random = seeded(731*(p+1))
  const sheet = new T.PlaneGeometry(2.6,2.6,48,48).rotateX(-Math.PI/2)
  const v = sheet.attributes.position
  const colors = new T.BufferAttribute(new Float32Array(v.count*4),4)
  const sand = (x:number,z:number) => grid.terrain(grid.cell(
    Math.floor(bed.position.x+x),Math.floor(bed.position.z+z)))==='sand'
  for (let i=0;i<v.count;i++) {
    const x = v.getX(i), z = v.getZ(i)
    const distance = Math.hypot(x,z*1.3+x*.3)+noise(x*4+p,z*7)*.42
    const depth = sand(x,z) ? T.MathUtils.clamp(1-distance,0,1) : 0
    const grain = random()
    colors.setXYZW(i,.36+.47*grain,.032+.16*grain,.008,Math.min(.96,depth*2.3))
    v.setY(i,grain*depth*.042)
  }
  sheet.setAttribute('color',colors)
  sheet.computeVertexNormals()
  const deposit = new T.Mesh(sheet,new T.MeshStandardMaterial({
    transparent:true,vertexColors:true,depthWrite:false,roughness:.8
  }))
  deposit.receiveShadow = true
  bed.add(deposit)
  const crystals = new T.InstancedMesh(new T.OctahedronGeometry(),
    new T.MeshStandardMaterial({roughness:.34,metalness:.2,emissive:0x511500}),110)
  const shard = new T.Object3D()
  for (let i=0;i<crystals.count;i++) {
    const r = Math.sqrt(random())*.86, theta = random()*Math.PI*2
    const x = Math.cos(theta)*r, z = Math.sin(theta)*r*.72-x*.21
    shard.position.set(x,.025,z)
    shard.scale.set(.02+random()*.04,.03+random()**3*.16,.04)
    if (!sand(x,z)) shard.scale.setScalar(0)
    shard.rotation.set(random()-.5,theta,random()-.5)
    shard.updateMatrix()
    crystals.setMatrixAt(i,shard.matrix)
    crystals.setColorAt(i,new T.Color().setHSL(.035+random()*.07,.96,.42+random()*.22))
  }
  crystals.castShadow = true
  bed.add(crystals)
  return bed
}

export class Terrain extends T.Group {
  private fields = new Map<number,T.Group>()
  private borders = new Map<boolean,T.Group>()
  constructor(private level:Level,limit:number) {
    super()
    this.add(landscape(level,limit))
    for (const p of level.stock.keys()) {
      const bed = seam(level,p)
      this.fields.set(p,bed)
      this.add(bed)
    }
  }
  extend(horizontal:number,vertical:number) {
    for (const sides of [false,true]) {
      const margin = sides ? horizontal : vertical
      let border = this.borders.get(sides)
      if (margin>.001 && !border) {
        border = new T.Group()
        for (const sign of [-1,1]) border.add(outskirts(this.level,sides,sign,64))
        this.borders.set(sides,border)
        this.add(border)
      }
      if (border) border.visible = margin>.001
    }
  }
  update(sim:Mission) {
    for (const [p,bed] of this.fields) {
      const remaining = (sim.deposits.get(p) ?? 0)/this.level.stock.get(p)!
      bed.visible = remaining>0 || sim.replenishes(p)
      const radius = .28+.72*Math.sqrt(remaining)
      bed.scale.set(radius,.12+.88*remaining,radius)
    }
  }
}
