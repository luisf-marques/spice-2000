import * as T from 'three'
import { ground, seeded } from '../art'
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
  constructor(private level:Level,limit:number) {
    super()
    this.add(landscape(level,limit))
    for (const p of level.stock.keys()) {
      const bed = seam(level,p)
      this.fields.set(p,bed)
      this.add(bed)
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
