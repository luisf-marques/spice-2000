import * as THREE from 'three'
import { vehicles, type Grid } from './data/rules'
import { Entity, step, type Location } from './sim/entity'
import { wormWarning, type MissionEvent, type Mission, type Shot } from './sim/mission'
import { windAt } from './wind'
import { noise } from './sandstone'
import { faction, liveries } from './three/livery'
import { heading } from './three/models'

const clamp = (n: number) => Math.min(1,Math.max(n,0))
const tau = Math.PI*2, amber = 0xffbc51, steel = 0x353c41
const floor = .025, trackLife = 16, smokeLife = 1.65
const guns = {
  burst: {length:.54,height:.38,side:.12,color:0xffbd33,tail:.36,power:.86},
  shield: {length:.6,height:.45,side:0,color:0xff9352,tail:.55,power:1.14},
  bolt: {length:.7,height:.46,side:0,color:0xffed95,tail:1.26,power:1.65},
  arc: {length:.614,height:.621,side:0,color:0xff672c,tail:.81,power:1.35},
  carrier: {length:.6,height:.45,side:0,color:0xffcf80,tail:.7,power:1.3},
  lancer: {length:.64,height:.43,side:.12,color:0x95fff2,tail:.71,power:1.17},
  rifle: {length:.4,height:.33,side:0,color:0xffec98,tail:.3,power:.55},
  rocket: {length:.37,height:.38,side:0,color:0xff9f37,tail:.86,power:1.2},
  guard: {length:.52,height:.4,side:0,color:0xffc656,tail:.61,power:1},
  raider: {length:.54,height:.38,side:.12,color:0xff7828,tail:.41,power:.86},
  turret: {length:.62,height:.64,side:.12,color:0xff5724,tail:.75,power:1.32},
  rover: {length:.68,height:.5,side:0,color:0xffac38,tail:0,power:1.65}
}
type Burst = { kind: MissionEvent, x:number, z:number, start:number, life:number, shot?:Shot }
type Track = { x:number, z:number, angle:number, start:number, radius:number, depth:number }
type TreadPath = { x:number, z:number, spacing:number }
type Axle = { x:number, z:number, left:TreadPath, right:TreadPath }
type Puff = { x:number, y:number, z:number, start:number, strength:number, phase:number }
type Scrape = { x:number, z:number, angle:number, start:number }

function drillAngle(u:Entity) {
  if (u.field===undefined || u.p===u.field) return heading(u.angle)
  return Math.atan2(u.grid.y(u.field)-u.grid.y(u.p),u.grid.x(u.field)-u.grid.x(u.p))
}

// A single streaming instance buffer for ground decals, camera-facing particles
// and ribbons between 3D endpoints. Only the populated prefix is uploaded.
class Batch {
  private data = new THREE.InstancedInterleavedBuffer(new Float32Array(12288*12),12)
  private geometry = new THREE.InstancedBufferGeometry()
  private color = new THREE.Color()
  private material = new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true,
    vertexShader:`
      attribute vec4 origin, shape, tint;
      varying vec4 rgba;
      varying vec2 coord;
      varying float mode, edge;
      void main() {
        rgba = tint;
        coord = position.xy;
        mode = origin.w;
        edge = shape.w;
        vec4 p = modelViewMatrix * vec4(origin.xyz,1.);
        if (mode < .5) {
          p.xy += coord * shape.xy;
        } else if (mode < 1.5) {
          vec4 tip = modelViewMatrix * vec4(shape.xyz,1.);
          vec2 delta = tip.xy-p.xy;
          p = mix(p,tip,coord.x*.5+.5);
          p.xy += vec2(-delta.y,delta.x)/max(.00001,length(delta))*shape.w*coord.y;
        } else {
          vec2 d = coord * shape.xy;
          float s = sin(shape.z), c = cos(shape.z);
          vec2 v = mat2(c,s,-s,c)*d;
          p += modelViewMatrix * vec4(v.x,0.,v.y,0.);
        }
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader:`
      varying vec4 rgba;
      varying vec2 coord;
      varying float mode, edge;
      void main() {
        float r = length(coord);
        float aa = max(.01,fwidth(r));
        vec4 color = rgba;
        if (mode < .5 || (mode > 1.5 && mode < 2.5)) {
          color.a *= 1.-smoothstep(edge-aa,1.+aa,r);
        } else if (mode < 1.5) {
          color.a *= 1.-smoothstep(.7,1.,abs(coord.y));
        } else if (mode < 3.5) {
          color.a *= 1.-smoothstep(edge-aa,edge+aa,abs(r-1.+edge));
        } else {
          vec2 q = abs(coord);
          float tread = cos((coord.x+q.y*.16)*9.42);
          color.rgb *= 1.+.32*tread;
          color.a *= (1.-smoothstep(.55,1.,q.x))*(1.-smoothstep(.65,1.,q.y))*(.66-.32*tread);
        }
        gl_FragColor = color;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  private mesh = new THREE.Mesh(this.geometry,this.material)
  private count = 0
  constructor(scene:THREE.Scene) {
    this.data.setUsage(THREE.DynamicDrawUsage)
    this.geometry.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3))
    this.geometry.setIndex([0,1,2,0,2,3])
    for (const [i,name] of ['origin','shape','tint'].entries())
      this.geometry.setAttribute(name,new THREE.InterleavedBufferAttribute(this.data,4,i*4))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 3
    this.geometry.instanceCount = 0
    scene.add(this.mesh)
  }
  private add(x:number,y:number,z:number,mode:number,a:number,b:number,c:number,d:number,color:number,alpha:number) {
    if (alpha<=0 || this.count>=this.data.count) return
    const i = 12*this.count++, data = this.data.array
    data[i] = x; data[i+1] = y; data[i+2] = z; data[i+3] = mode
    data[i+4] = a; data[i+5] = b; data[i+6] = c; data[i+7] = d
    this.color.setHex(color).toArray(data,i+8)
    data[i+11] = alpha
  }
  puff(x:number,y:number,z:number,r:number,color:number,alpha=1,edge=.16) {
    this.add(x,y,z,0,r,r,0,edge,color,alpha)
  }
  line(x:number,y:number,z:number,a:number,b:number,c:number,size:number,color:number,alpha=1) {
    this.add(x,y,z,1,a,b,c,size*.5,color,alpha)
  }
  patch(x:number,z:number,r:number,color:number,alpha:number,rz=r,angle=0) {
    this.add(x,floor,z,2,r,rz,angle,.58,color,alpha)
  }
  ring(x:number,y:number,z:number,r:number,color:number,alpha:number) {
    this.add(x,y,z,3,r,r,0,Math.min(.23,.02/r),color,alpha)
  }
  track(t:Track,fade:number) {
    this.add(t.x,floor,t.z,4,.16,t.radius,t.angle,0,0x61381b,t.depth*.6*fade**(1.8-t.depth))
  }
  flush() {
    this.geometry.instanceCount = this.count
    this.data.clearUpdateRanges()
    if (this.count) {
      this.data.addUpdateRange(0,this.count*12)
      this.data.needsUpdate = true
    }
    this.count = 0
  }
  dispose() {
    this.mesh.removeFromParent()
    this.geometry.dispose()
    this.material.dispose()
  }
}

export class BattlefieldEffects {
  private g: Batch
  private bursts: Burst[] = []
  private tracks: Track[] = []
  private smoke: Puff[] = []
  private scrapes: Scrape[] = []
  private axles = new WeakMap<Entity,Axle>()
  private nextPuff = new WeakMap<Entity,number>()
  private sampled = -1
  private motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
  private get still() { return !!this.motion?.matches }
  private quality = 1
  private worm = new THREE.Group()

  constructor(scene:THREE.Scene,private grid:Grid) {
    this.g = new Batch(scene)
    this.worm.visible = false
    scene.add(this.worm)
  }
  reset() {
    this.bursts.length = this.tracks.length = this.smoke.length = this.scrapes.length = 0
    this.axles = new WeakMap()
    this.nextPuff = new WeakMap()
    this.sampled = -1
    this.worm.visible = false
    this.g.flush()
  }
  dispose() {
    this.reset()
    this.g.dispose()
    this.worm.removeFromParent()
    this.worm.traverse(part => {
      if (part instanceof THREE.Mesh) {
        part.geometry.dispose()
        part.material.dispose()
        if (part instanceof THREE.InstancedMesh) part.dispose()
      }
    })
  }
  private sand(x:number,z:number) {
    const grid = this.grid
    return x>=0 && z>=0 && x<grid.cols && z<grid.rows && grid.terrain(grid.cell(Math.floor(x),Math.floor(z)))==='sand'
  }
  sample(units:Entity[],time:number) {
    if (time===this.sampled) return
    this.sampled = time
    for (const u of units) {
      if (u.harvestActivity==='drill') {
        const angle = drillAngle(u)
        const x = u.cx+.554*Math.cos(angle), z = u.cy+.554*Math.sin(angle)
        const prior = this.scrapes.find(s => s.x===x && s.z===z && s.angle===angle)
        if (prior) prior.start = time
        else {
          if (this.scrapes.length>=12) this.scrapes.shift()
          this.scrapes.push({x,z,angle,start:time})
        }
      }
      if (u.infantry || u.transition || (!u.powered && !u.packed)) continue
      if (u.mobile) this.treads(u,time)
      const strength = u.mobile ? clamp(1-2*u.hp/u.max) : 0
      if ((!strength && (u.packed || !u.job?.ticks)) || this.still || time<(this.nextPuff.get(u) ?? 0)) continue
      const rear = u.kind==='crawler' ? .32 : .21, angle = heading(u.angle)
      const x = u.cx+(strength ? -rear*Math.cos(angle) : u.kind==='refinery' ? .48 : -.38)
      const z = u.cy+(strength ? -rear*Math.sin(angle) : -.3)
      const y = strength ? .28 : u.job?.construction ? .2+1.2*clamp(u.job.progress*2) : 1
      this.smoke.push({x,y,z,start:time,strength,phase:time*13+u.p})
      this.nextPuff.set(u,time+(strength ? .23-.14*strength : .22))
    }
    if (this.tracks.length>2400) this.tracks.splice(0,this.tracks.length-2400)
    if (this.smoke.length>320) this.smoke.splice(0,this.smoke.length-320)
  }
  private treads(u:Entity,time:number) {
    // The rear axle trails the hull around bends; the two treads travel
    // different distances and must space their prints independently.
    let axle = this.axles.get(u)
    const half = u.kind==='crawler' || u.kind==='escortRig' || u.kind==='sled' || u.convertible ? .25 : u.kind==='rover' ? .215 : .16
    const lead = half+.14
    if (!axle) {
      if (!u.progress || u.next===undefined) return
      const {x,y} = this.grid
      const angle = Math.atan2(y(u.next)-y(u.p),x(u.next)-x(u.p))
      const dx = Math.cos(angle), dz = Math.sin(angle)
      const a = x(u.p)+.5-dx*lead, b = y(u.p)+.5-dz*lead
      const path = (side:number) => ({x:a-dz*side,z:b+dx*side,spacing:0})
      axle = {x:a,z:b,left:path(-half),right:path(half)}
      this.axles.set(u,axle)
    }
    const vx = u.cx-axle.x, vz = u.cy-axle.z, dist = Math.hypot(vx,vz)
    if (dist<lead-.018 || dist>lead+.5) {
      this.axles.delete(u)
      return
    }
    if (dist<=lead+.00001) return
    const dx = vx/dist, dz = vz/dist
    axle.x = u.cx-dx*lead
    axle.z = u.cy-dz*lead
    this.imprint(axle.left,axle.x+dz*half,axle.z-dx*half,half,time)
    this.imprint(axle.right,axle.x-dz*half,axle.z+dx*half,half,time)
  }
  private imprint(prev:TreadPath,x:number,z:number,half:number,time:number) {
    const vx = x-prev.x, vz = z-prev.z, dist = Math.hypot(vx,vz)
    if (!dist) return
    const dx = vx/dist, dz = vz/dist
    while (prev.spacing<dist) {
      const cx = prev.x+dx*prev.spacing, cz = prev.z+dz*prev.spacing
      const drift = noise(cx*4,cz*4)*.03
      prev.spacing += .143+noise(cx*11,cz*11)*.054
      const a = cx-dz*drift, b = cz+dx*drift
      if (!this.sand(a-dx*.14,b-dz*.14) || !this.sand(a+dx*.14,b+dz*.14)) continue
      const grit = noise(a*9,b*9)
      this.tracks.push({x:a,z:b,angle:Math.atan2(dz,dx),start:time,
        radius:half*(.53+grit*.16),depth:.64+.49*noise(cx*2,cz*2)+.33*grit})
    }
    prev.spacing -= dist
    prev.x = x
    prev.z = z
  }
  event(kind:MissionEvent,source:Location,time:number,producer?:Entity,shot?:Shot) {
    if (producer && source instanceof Entity) {
      this.bursts.push({kind,x:source.cx,z:source.cy,start:time,life:.65})
    }
    const life = kind==='collapse' ? 9 : kind==='wreck' ? 6 :
      kind==='impact' || kind==='crush' ? .32 : kind==='miss' || kind==='foundation' ? .55 : shot ? .14 : 0
    if (life) this.bursts.push({kind,x:source.cx,z:source.cy,start:time,life,shot})
    if (this.bursts.length>64) this.bursts.shift()
  }

  render(sim:Mission,elapsed:number,quality:number) {
    const time = sim.time+elapsed, g = this.g
    this.quality = clamp(quality)
    while (this.tracks.length && time-this.tracks[0].start>=trackLife) this.tracks.shift()
    for (const t of this.tracks) g.track(t,clamp(1-(time-t.start)/trackLife))
    this.drawScrapes(time)
    if (!this.still) this.wind(time,sim.level.wind)
    while (this.smoke.length && time-this.smoke[0].start>=smokeLife) this.smoke.shift()
    if (!this.still) for (const puff of this.smoke) {
      const {strength,phase} = puff, p = clamp((time-puff.start)/smokeLife)
      const x = puff.x+sim.level.wind*p*(.3+.13*Math.sin(phase+p*3))
      const y = puff.y+p*(.7+.15*Math.cos(phase)), r = (.06+.2*p)*(1+strength*.48)
      const alpha = (1-p)**1.5*(strength ? .66+.33*strength : .47)
      g.puff(x,y,puff.z,r,strength ? 0x302d2b : 0xd5c9b2,alpha)
      if (this.quality>.25) g.puff(x-r*.45,y+r*.42,puff.z,r*.75,strength ? 0x655951 : 0xfff2d4,alpha*.67)
    }
    for (let i=this.bursts.length-1;i>=0;i--) {
      const e = this.bursts[i], age = time-e.start
      if (age>=e.life) this.bursts.splice(i,1)
      else this.burst(e,Math.max(age,0))
    }
    for (const u of sim.units) this.unit(u,time,sim)
    for (const s of sim.shots) this.projectile(s,elapsed)
    this.worm.visible = false
    if (sim.worm) this.sandworm(sim.worm.p,time-sim.worm.strike)
    g.flush()
  }
  private wind(time:number,direction:1|-1) {
    const {travel,gust} = windAt(time,direction)
    const segments = 4+Math.round(this.quality*6)
    for (let j=0;j<this.grid.rows/2.8;j++) for (let i=0;i<this.grid.cols/3.86;i++) {
      const seed = noise(i+31,j+19)+.5
      if (seed>.45+.55*this.quality) continue
      const p = (travel*(.8+seed*.4)/240+seed*7)%1
      const opacity = Math.sin(Math.PI*p)**2*(.11+.14*gust)
      if (opacity<.012) continue
      const x = (i+.5)*3.86+direction*(p-.5)*4.29
      const z = (j+.5)*2.8+noise(i+3,j+8)*2.1+(p-.5)*.9
      const length = .82+seed*.5+gust*.64
      let px = 0, pz = 0, sand = false
      for (let k=0;k<=segments;k++) {
        const t = k/segments-.5
        const a = x+direction*t*length, b = z+t*length*.21+Math.sin(seed*17+t*5+p*4)*.04
        const next = this.sand(a,b)
        if (sand && next) {
          const taper = 1-4*(t-.5/segments)**2
          this.g.line(px,.04,pz,a,.04,b,(.11+seed*.09)*taper,0xffdc92,opacity*taper*.32)
          this.g.line(px,.04,pz-.02,a,.04,b-.02,(.018+seed*.018)*taper,0xffe4ac,opacity*taper)
        }
        px = a
        pz = b
        sand = next
      }
    }
  }
  private plume(x:number,y:number,z:number,t:number,size:number,dust=false) {
    const n = 3+Math.round(this.quality*2)
    for (let i=0;i<n;i++) {
      const p = ((this.still ? .3 : t)+i/n)%1
      const drift = (p*.27+Math.sin(i*4+p*3)*.09)*size
      const r = (.08+.18*p)*size
      this.g.puff(x+drift,y+p*.69*size,z,r,dust ? 0xffd895 : i%2 ? 0x312e30 : 0x554a45,.57*(1-p))
    }
  }
  private sparks(x:number,y:number,z:number,p:number,count:number,color=amber,power=1,angle=0,spread=Math.PI) {
    for (let i=0;i<count*(.5+.5*this.quality);i++) {
      const theta = angle+Math.sin(i*7.3)*spread
      const r = (.24+i%6*.09)*power*Math.sqrt(p)
      const dx = Math.cos(theta)*r, dz = Math.sin(theta)*r, dy = (1.1+i%4*.24)*p*(1-p)-y*p*p
      this.g.line(x+dx*.7,y+dy*.7,z+dz*.7,x+dx,y+dy,z+dz,.035,i%2 ? color : 0xfff3ae,1-p)
    }
  }
  private burst(e:Burst,age:number) {
    const {x,z,kind,shot} = e, p = age/e.life, fade = 1-p, g = this.g
    if (shot) {
      if (kind==='impact' || kind==='miss') this.impact(shot,p,kind==='impact')
      else this.muzzle(shot,fade)
    } else if (kind==='crush' || kind==='ready' || kind==='replacement') {
      this.plume(x,.04,z,p,(kind==='crush' ? 1.3 : .75)*fade,true)
    } else if (kind==='foundation') {
      const r = 1.11*Math.sqrt(p)
      g.patch(x,z,r,0x7c4c32,.6*fade)
      for (let i=0;i<9;i++) g.puff(x+Math.cos(i*2.4)*r,.1+.21*p,z+Math.sin(i*2.4)*r,.11+p*.16,0xffcf91,.65*fade)
    } else {
      const size = kind==='collapse' ? 2 : 1
      g.patch(x,z,.58*size,0x422923,.8*fade)
      for (let i=0;i<12;i++) {
        const r = (.18+i*.018)*size*clamp(age*4)
        g.patch(x+Math.sin(i*5)*r,z+Math.cos(i*5)*r,.1*size,i%2 ? 0x3c3331 : 0x5b5044,fade,.055*size,i)
      }
      if (age<.5) {
        g.puff(x,.2,z,(.24+age*.8)*size,0xff7024,1-age*2,.5)
        g.puff(x,.24,z,.27*size,0xffed9d,1-age*2)
        if (!this.still) this.sparks(x,.24,z,age*2,16)
      }
      if (p<.65) this.plume(x,.1,z,age*.74,size*fade)
    }
  }
  private muzzle(s:Shot,fade:number) {
    const {length,height:y,side,color,power} = guns[s.weapon]
    const angle = heading(s.angle), dx = Math.cos(angle), dz = Math.sin(angle)
    const offset = s.barrel ? side : -side
    const x = s.sx+dx*length-dz*offset, z = s.sy+dz*length+dx*offset
    if (fade) {
      const size = power*fade*(this.still ? .45 : 1)
      this.g.puff(x,y,z,.25*size,color,.44*fade)
      for (let i=-1;i<=1;i++) {
        const reach = (i ? .16 : .34)*size
        this.g.line(x,y,z,x+dx*reach-dz*i*.11*size,y,z+dz*reach+dx*i*.11*size,.075*size,i ? color : 0xffe495,.86*fade)
      }
      this.g.puff(x,y,z,.075*size,0xfff6d5,fade,.72)
    }
    return {x,y,z}
  }
  private projectile(s:Shot,elapsed:number) {
    const {x,y,z} = this.muzzle(s,0), g = this.g
    const dx = s.tx-x, dz = s.ty-z, dy = .18-y, distance = Math.hypot(dx,dy,dz)
    // A new shot has already advanced one step on its firing tick.
    const travel = Math.max(step,(Math.ceil(s.duration/step)-1)*step)
    const p = clamp((s.progress*s.duration-step+elapsed)/travel)
    const a = x+dx*p, b = y+dy*p, c = z+dz*p
    const {color,tail,power} = guns[s.weapon]
    if (s.weapon==='rover') {
      const height = Math.min(1.55,distance*.32)
      const arc = (t:number) => 4*height*t*(1-t)
      const top = b+arc(p)
      g.patch(a,c,.12,0x442412,.46-.15*arc(p))
      if (!this.still) for (let i=1;i<=3+4*this.quality;i++) {
        const t = p-i*.022
        if (t<0) break
        g.puff(x+dx*t,y+dy*t+arc(t),z+dz*t,.05+i*.012,0xe3d5b4,.46-i*.06)
      }
      const t = Math.max(0,p-.15/Math.max(.15,distance))
      g.line(x+dx*t,y+dy*t+arc(t),z+dz*t,a,top,c,.11,0x352627)
      g.puff(a,top,c,.14,color,.6)
      g.puff(a,top,c,.055,0xffedaf,1,.7)
      return
    }
    const length = Math.min(p,tail/Math.max(.01,distance))
    for (let i=0;i<4;i++) {
      const t = length*(1-i*.25)
      g.line(a-dx*t,b-dy*t,c-dz*t,a,b,c,(.13-i*.03)*power,color,.14+i*.14)
    }
    const t = length*.52
    g.line(a-dx*t,b-dy*t,c-dz*t,a,b,c,.03*power,0xfff9df)
    g.puff(a,b,c,.055*power,0xfff6ce,1,.8)
  }
  private impact(s:Shot,p:number,hit:boolean) {
    const {color,power} = guns[s.weapon], g = this.g, fade = 1-p
    const x = s.tx, z = s.ty, y = hit ? .24 : .04
    if (s.weapon==='rover') {
      g.ring(x,floor,z,vehicles.rover.splash,amber,.85*fade)
      g.patch(x,z,vehicles.rover.splash,amber,.18*fade)
    }
    g.puff(x,y,z,(this.still ? .09 : .24)*power*fade,hit ? 0xffe299 : 0x975127,.92*fade,.5)
    if (this.still) return
    const angle = Math.atan2(z-s.sy,x-s.sx), spread = s.weapon==='raider' ? 2.4 : 1.45
    if (hit) this.sparks(x,y,z,p,10*power,color,power,angle,spread)
    else {
      const sand = this.sand(x,z)
      for (let i=0;i<10*power;i++) {
        const theta = angle+Math.sin(i*7.3)*spread, reach = (.2+i%6*.07)*power*Math.sqrt(p)
        const a = x+Math.cos(theta)*reach, b = y+p*fade*(.75+i%4*.2), c = z+Math.sin(theta)*reach
        if (sand) g.puff(a,b,c,.06+.16*p*power,i%2 ? 0xffdc98 : 0xbb763f,.65*fade)
        else g.puff(a,b,c,.035*power,i%2 ? 0x6a4132 : 0xda9a67,fade,.9)
      }
    }
    if (s.weapon==='rover') this.plume(x,y,z,p*.7,1.6*fade,true)
  }
  private drawScrapes(time:number) {
    for (let j=this.scrapes.length-1;j>=0;j--) {
      const {x,z,angle,start} = this.scrapes[j], fade = 1-(time-start)/9
      if (fade<=0) {
        this.scrapes.splice(j,1)
        continue
      }
      const dx = Math.cos(angle), dz = Math.sin(angle)
      for (let i=-6;i<=6;i++) {
        const a = x-dz*i*.046, b = z+dx*i*.046
        const grain = Math.sin(i*13.71+x*17+z*40), lip = .07+grain*.035
        const length = .11+.054*Math.cos(i*5)
        this.g.line(a-dx*length,floor,b-dz*length,a+dx*lip,floor,b+dz*lip,.045,0x743b1e,(.32+.12*grain)*fade)
        this.g.patch(a+dx*lip,b+dz*lip,.034+grain*.009,0xffce80,(.45+.16*grain)*fade)
      }
    }
  }
  private harvest(u:Entity,site:Entity) {
    const g = this.g, t = u.work
    if (u.harvestActivity==='unload') {
      const angle = heading(u.angle)
      const hx = u.cx-.176*Math.cos(angle), hz = u.cy-.176*Math.sin(angle)
      const x = site.cx+Math.max(-.84,Math.min(.84,hx-site.cx))
      const z = site.cy+Math.max(-.84,Math.min(.84,hz-site.cy))
      const extend = this.still ? 1 : clamp(Math.min(t,1-t)*6)
      const a = x+(hx-x)*extend, b = .71-.065*extend, c = z+(hz-z)*extend
      const mx = (x+a)/2, my = (.71+b)/2+.26, mz = (z+c)/2
      for (let i=0;i<3;i++) {
        const w = .14-i*.045, color = i===0 ? 0x172329 : i===1 ? 0x92a6a9 : 0x263639
        g.line(x,.71,z,mx,my,mz,w,color)
        g.line(mx,my,mz,a,b,c,w,color)
      }
      g.puff(x,.71,z,.085,amber,1,.75)
      g.puff(mx,my,mz,.085,amber,1,.75)
      g.puff(a,b,c,.085,amber,1,.75)
      if (this.still || extend<1) return
      for (let i=0;i<6;i++) {
        const p = (t*3+i/6)%1
        g.puff(a+(x-a)*p,b+(.71-b)*p+.52*Math.min(p,1-p),c+(z-c)*p,.033,i%2 ? 0xff862c : 0xffdb81,1,.8)
      }
      for (const side of [-1,1]) g.puff(site.cx+.508+side*.172+t*.18,1.394+side*.144+t*.45,site.cy-.534,.09+t*.14,0xffedc3,.55*Math.sin(t*Math.PI))
    } else if (!this.still && u.harvestActivity==='drill') {
      const angle = drillAngle(u), dx = Math.cos(angle), dz = Math.sin(angle), cycle = t/.15
      for (let i=0;i<8+14*this.quality;i++) {
        const p = (cycle*.48+i*.37)%1, side = Math.sin(i*7.9)*(.23+.27*p)
        const forward = .64-p*.18
        g.puff(u.cx+dx*forward-dz*side,.08+1.1*p*(1-p),u.cy+dz*forward+dx*side,.02+p*.02,i%3 ? 0xffcd7a : 0xa2481e,1-p,.7)
      }
      for (let i=0;i<7;i++) {
        const p = (cycle*.38+i/7)%1, side = Math.cos(i*5)*.07
        const forward = .554-p*.73
        g.puff(u.cx+dx*forward-dz*side,.23+.4*p+1.65*p*(1-p),u.cy+dz*forward+dx*side,.03,i%2 ? 0xffae41 : 0xd9551a,1,.8)
      }
    }
  }
  private unit(u:Entity,time:number,sim:Mission) {
    const g = this.g, x = u.cx, z = u.cy
    if (u.repairing && u.order?.type==='repair') {
      const a = this.grid.x(u.order.p)+.5, b = this.grid.y(u.order.p)+.5
      const weld = 0x95ffeb
      g.line(a,.24,b,x,.36,z,.033,weld,.86)
      g.puff(a,.24,b,.119,weld,.89)
      g.puff(x,.44,z,.142,weld,.82)
      if (!this.still) {
        this.sparks(a,.24,b,(time*4)%1,6,weld,.61)
        this.sparks(x,.44,z,(time*4+.5)%1,7,weld,.67)
      }
    }
    if (u.kind==='sled' && u.brace && u.cooldown<1) {
      const charge = this.still ? 1 : Math.min(1-u.cooldown,clamp(u.brace))
      const angle = heading(u.angle), dx = Math.cos(angle), dz = Math.sin(angle)
      const rail = charge*.89-.23
      g.line(x-.23*dx,.518,z-.23*dz,x+rail*dx,.518,z+rail*dz,.047,guns.bolt.color)
      g.puff(x+rail*dx,.518,z+rail*dz,.06+.131*charge,guns.bolt.color,.85)
    }
    // Ground contact stays in the decal batch even with sun shadows disabled.
    const shade = 0x281b20
    if (u.mobile) {
      const angle = u.harvestActivity==='drill' ? drillAngle(u) : heading(u.angle)
      if (u.infantry) {
        const radius = u.kind==='engineer' ? .214 : .32
        g.patch(x,z+.022,radius,shade,.48,u.kind==='engineer' ? .193 : .488,angle)
        return
      }
      const long = u.kind==='truck' || u.kind==='rover' || u.kind==='crawler' || u.kind==='carrier' || u.kind==='escortRig' || u.kind==='sled' || u.convertible
      g.patch(x,z+.026,long ? .626 : .506,shade,.58,long ? .541 : .486,angle)
      if (u.kind==='crawler' && u.harvestActivity) {
        const site = sim.find('refinery',u.hostile)
        if (site?.operational) this.harvest(u,site)
      }
      if (this.still && u.hp<u.max*.5) this.plume(x,.24,z,.35,.8)
      if (this.still || !u.progress || u.next===undefined) return
      const dx = this.grid.x(u.p)-this.grid.x(u.next), dz = this.grid.y(u.p)-this.grid.y(u.next)
      for (const side of [-1,1]) {
        const a = x+dx*.32+side*dz*.18, b = z+dz*.32-side*dx*.18
        if (this.sand(a,b)) this.plume(a,.045,b,time*1.7,.5,true)
      }
      return
    }
    const half = u.size*.49
    for (const side of [-1,1]) {
      g.patch(x+side*half,z,.117,shade,.32,half*1.16)
      g.patch(x,z+side*half,half*1.16,shade,.32,.117)
    }
    if (u.hp<u.max*.45) this.plume(x+.11,.32*u.size,z,time*.85+u.p*.1,u.size*.65)
    if (this.still && u.powered && u.job?.ticks) g.puff(x-.34,.96,z,.24,0xffedcd,.48)
    const pulse = this.still ? .4 : time%1
    if (u.kind==='relay' || u.kind==='mast' && u.operational && u.powered) {
      const relay = u.kind==='relay'
      const color = 'korran' in sim.level ? liveries[faction(sim.level,u)].lamp : relay ? 0xff8248 : 0x8affda
      const y = relay ? 2.04 : 2.203
      g.puff(x,y,z,.08,color,1,.7)
      g.ring(x,y,z,(relay ? .6 : .42)*pulse,color,1-pulse)
    }
    if (u.job?.construction) this.scaffold(u,u.job.progress,this.still ? 0 : time)
    else if (u.powered && u.job?.ticks && !this.still) {
      const a = x+Math.sin(time*6)*.18, b = z+u.size*.5
      g.puff(a,.24,b,.065,0xadfaff)
      this.sparks(a,.24,b,(time*5)%1,4,amber,.45)
    }
  }
  private scaffold(u:Entity,p:number,time:number) {
    const g = this.g, x = u.cx, half = u.size*.47, z = u.cy+half
    const top = half*(.28+1.35*clamp(p*2)), fade = clamp((1-p)*6)
    const span = half*.5
    for (let i=0;i<=4;i++) {
      const a = x-half+i*span
      g.line(a,floor,z,a,top,z,.062,steel,fade)
      g.line(a-.017,floor,z,a-.017,top,z,.016,0xffce87,fade)
      if (i===4) break
      for (let b=floor;b<top;b+=span) {
        const h = Math.min(top,b+span)
        g.line(a,b,z,a+span,h,z,.027,steel,fade)
        g.line(a,h,z,a+span,b,z,.027,steel,fade)
        g.line(a,h,z,a+span,h,z,.027,steel,fade)
      }
      g.patch(a+span*.5,z+.045,.09,amber,fade,.05)
    }
    const lift = x+half*.85*Math.sin(time*3), weld = top*(.5+.42*Math.cos(time*2))
    g.line(x-half,top,z,x+half,top,z,.12,steel,fade)
    g.line(lift-.13,top,z,lift+.13,top,z,.16,amber,fade)
    g.line(lift,top,z,lift,weld,z,.04,steel,fade)
    if (p<.94) {
      g.puff(lift,weld,z,.16,0x9beeff,.6)
      g.puff(lift,weld,z,.045,0xffffff)
      if (!this.still) this.sparks(lift,weld,z,(time*4)%1,7)
    }
  }
  private warning(x:number,z:number,age:number) {
    const g = this.g, swell = this.still ? 1 : clamp(1+age/wormWarning)
    const size = .34+.16*swell
    g.patch(x,z+.05,size*1.18,0x68351d,.92)
    g.patch(x,z-.025,size*1.1,0xf9bb65,1)
    g.patch(x,z,size*.77,0x87451e,.96)
    for (let k=0;k<14+8*this.quality;k++) {
      const phase = this.still ? .5 : (swell*6+k*.37)%1
      const d = size*(.65+phase*.55)
      const a = x+Math.cos(k*2.4)*d, b = z+Math.sin(k*2.4)*d
      if (!this.sand(a,b)) continue
      const r = .07+swell*.12+.02*Math.cos(k*5)
      g.patch(a,b,r,0x874827,.6*(1-phase))
      g.puff(a,phase*swell*.28,b,r,0xffdf94,.91*(1-phase),.43)
    }
    if (this.still) return
    // Approach along a continuous strip of sand, never across a plateau.
    let dx = 0, dz = 0, length = 0
    for (const [a,b] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      for (let n=1;n<=5;n++) {
        if (!this.sand(x+a*n,z+b*n)) break
        if (n>length) { dx=a; dz=b; length=n }
      }
    }
    for (let i=10;i>=0;i--) {
      const d = -age*length/wormWarning+i*.15
      if (d>length) continue
      const sway = Math.sin(d*4)*.15
      const a = x+dx*d+dz*sway, b = z+dz*d+dx*sway
      const r = .33-i*.018, alpha = (11-i)/11
      g.patch(a+.04,b+.07,r,0x763917,.8*alpha)
      g.patch(a,b,r,0xf3b960,alpha)
      g.patch(a-.04,b-.05,r*.78,0xffebae,.9*alpha,r*.35)
    }
  }
  private buildWorm() {
    // Ribbed carapace, dark throat and two interleaved rows of teeth.
    const body = new THREE.InstancedMesh(new THREE.SphereGeometry(1,32,12),
      new THREE.MeshStandardMaterial({roughness:.88}),24)
    const pose = new THREE.Object3D(), color = new THREE.Color()
    for (let i=0;i<12;i++) {
      const t = i/11, r = .36+.18*t+.055*Math.sin(t*Math.PI)
      for (let j=0;j<2;j++) {
        pose.position.set(-.11*Math.sin(t*Math.PI),t*1.29+j*.036,0)
        pose.scale.set(r-j*.012,.135,r-j*.012)
        pose.updateMatrix()
        body.setMatrixAt(i*2+j,pose.matrix)
        body.setColorAt(i*2+j,color.setHex(j ? i%2 ? 0xc3804d : 0xb77443 : 0x5c2d22))
      }
    }
    const mouth = new THREE.Group()
    mouth.position.y = 1.4
    mouth.rotation.x = .23
    const throat = new THREE.Mesh(new THREE.CylinderGeometry(.46,.42,.17,48),
      new THREE.MeshBasicMaterial({color:0x210f15}))
    const lip = new THREE.Mesh(new THREE.TorusGeometry(.46,.085,10,48),
      new THREE.MeshStandardMaterial({color:0x9f4c30}))
    lip.rotation.x = Math.PI/2
    lip.position.y = .049
    const teeth = new THREE.InstancedMesh(new THREE.ConeGeometry(1,1,5),
      new THREE.MeshStandardMaterial({roughness:.55}),64)
    const up = new THREE.Vector3(0,1,0), axis = new THREE.Vector3()
    for (let i=0;i<64;i++) {
      const inner = i>=32, angle = (i+(inner ? .5 : 0))*tau/32
      const r = inner ? .235 : .39, dx = Math.cos(angle), dz = Math.sin(angle)
      pose.position.set(dx*r,inner ? .115 : .16,dz*r)
      pose.scale.set(.042,.14+.05*Math.cos(i*4),.042)
      pose.quaternion.setFromUnitVectors(up,axis.set(-dx,.42,-dz).normalize())
      pose.updateMatrix()
      teeth.setMatrixAt(i,pose.matrix)
      teeth.setColorAt(i,color.setHex(inner ? 0xba8050 : i%2 ? 0xe1ad71 : 0xffe6b1))
    }
    mouth.add(throat,lip,teeth)
    this.worm.add(body,mouth)
  }
  private sandworm(cell:number,age:number) {
    const x = this.grid.x(cell)+.5, z = this.grid.y(cell)+.5, g = this.g
    if (age<0) return this.warning(x,z,age)
    const scar = clamp((4-age)/2)
    g.patch(x,z+.06,.57,0xffd18b,.92*scar)
    g.patch(x,z,.54,0x88481e,.9*scar)
    g.patch(x,z+.05,.42,0xc78649,.94*scar)
    for (let k=0;k<32;k++) {
      const d = .32+k%13*.018, a = x+Math.cos(k*2.4)*d, b = z+Math.sin(k*2.4)*d
      if (this.sand(a,b)) g.patch(a,b,.03+k%6*.01,k%2 ? 0xffdd9c : 0x773819,.78*scar)
    }
    if (age>=2) return
    const lift = this.still ? .86 : Math.min(1,.2+age*2.8,clamp((2-age)/.92))
    const rise = lift*(2-lift)
    g.patch(x+.39*rise,z+.17,.55+.34*rise,0x492519,.6*rise,.42)
    g.patch(x,z,.57,0x321817,rise)
    if (!this.worm.children.length) this.buildWorm()
    this.worm.visible = true
    this.worm.position.set(x,0,z)
    this.worm.scale.set(Math.sqrt(rise),rise,Math.sqrt(rise))
    this.worm.rotation.z = this.still ? -.11 : -.16*Math.sin(age*3.4)
    this.worm.children[1].scale.z = this.still ? 1 : .8+.2*Math.sin(clamp(age/1.32)*Math.PI)
    if (!this.still) for (let k=0;k<18+22*this.quality;k++) {
      const p = clamp(age/(.68+k%9*.13)), d = .27+p*(.36+k%7*.125)
      const a = x+Math.cos(k*2.4)*d, b = z+Math.sin(k*2.4)*d
      if (p===1 || !this.sand(a,b)) continue
      g.puff(a,4*p*(1-p)*(.3+k%6*.13),b,k%3 ? .08+.16*p : .04,k%3 ? 0xffd38b : 0x9a592b,(1-p)*.9)
    }
  }
}
