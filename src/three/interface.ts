import * as THREE from 'three'
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js'
import { buildings, recruits } from '../data/rules'
import { crest, title } from '../ui/insignia'
import type { Faction } from './livery'
import { model } from './models'

const portraits = new Map<HTMLImageElement, { veyra:string, korran:string, meridian?:string }>()

export function setHouseArt(korran:boolean, tier=1) {
  for (const [img, art] of portraits) {
    img.src = !korran ? art.veyra : tier>3 && art.meridian ? art.meridian : art.korran
  }
  document.querySelector<HTMLElement>('.panel-head b')!.title = korran ? 'Korran' : 'Veyra'
}

// Photograph the small meshes once. The same context then drives the live landscape.
function photographs(renderer: THREE.WebGLRenderer) {
  const studio = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-1,1,1,-1,.1,1000)
  camera.position.z = 500
  const key = new THREE.DirectionalLight(0xffe3bd,2.5)
  key.position.set(-3,7,5)
  const rim = new THREE.DirectionalLight(0xfff1cd,3)
  rim.position.set(5,2,-4)
  studio.add(key,rim,new THREE.HemisphereLight(0xfffaff,0xf7b488,1.6))
  const size = new THREE.Vector3(), center = new THREE.Vector3()
  function photo(object: THREE.Group, width: number, height: number, margin=1.04) {
    studio.add(object)
    const box = new THREE.Box3().setFromObject(object,true)
    box.getCenter(center)
    box.getSize(size)
    camera.position.set(center.x,center.y,500)
    camera.top = Math.max(size.y,size.x*height/width)*margin/2
    camera.right = camera.top*width/height
    camera.bottom = -camera.top
    camera.left = -camera.right
    camera.updateProjectionMatrix()
    renderer.setSize(width,height,false)
    renderer.render(studio,camera)
    studio.remove(object)
    return renderer.domElement.toDataURL()
  }
  const wordmark = photo(title(),1500,435,1.025)
  document.querySelectorAll<HTMLImageElement>('.brand').forEach(img => img.src = wordmark)
  const sigil = crest(false)
  const badge = photo(sigil,400,350)
  document.querySelector<HTMLImageElement>('#veyra img')!.src = badge
  const korran = photo(crest(true),400,350)
  document.querySelectorAll<HTMLImageElement>('#korran img,[data-icon=korran]').forEach(img => img.src = korran)
  document.querySelector<HTMLLinkElement>('link[rel=icon]')!.href = photo(sigil,64,64)
  const crestIcon = new Image()
  crestIcon.alt = ''
  document.querySelector('.panel-head b')!.prepend(crestIcon)
  portraits.set(crestIcon,{veyra:badge,korran})
  portraits.set(document.querySelector<HTMLImageElement>('#label img')!,{veyra:badge,korran})
  const crystals = new THREE.Group()
  for (const i of [-1,0,1]) {
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(1),new THREE.MeshStandardMaterial({
      color:0xff8212,emissive:0x7f2505
    }))
    crystal.scale.set(.84,i ? 1.6 : 2.2,.9)
    crystal.position.set(i*1.15,i ? -.38 : 0,0)
    crystal.rotation.set(.2,.67,-i*.51)
    crystals.add(crystal)
  }
  document.querySelector<HTMLImageElement>('[data-icon=spice]')!.src = photo(crystals,96,96)
  for (const kind of [...buildings,...recruits,'crawler','hq','relay','depot'] as const) {
    const hostile = kind==='relay' || kind==='depot'
    const portrait = (faction:Faction) => {
      const object = model(kind,faction,!hostile)
      const infantry = kind==='rifle' || kind==='rocket' || kind==='engineer'
      const machinery = kind==='forge' || kind==='wagon' || kind==='sled' || kind==='gantry'
      object.rotation.set(infantry ? .29 : machinery ? .44 : .55,machinery ? -.46 : -.64,0)
      return photo(object,192,192,infantry ? 1.04 : 1.08)
    }
    const art = hostile
      ? {veyra:portrait('korran'),korran:portrait('veyra'),meridian:portrait('meridian')}
      : {veyra:portrait('veyra'),korran:portrait('korran')}
    document.querySelectorAll<HTMLImageElement>(`[data-icon=${kind}]`).forEach(status=>portraits.set(status,art))
    if (hostile || kind==='hq') continue
    const id = kind==='crawler' ? 'selectCrawler' : kind
    for (const button of kind==='rifle' ? [id,'patrol'] : [id]) {
      const icon = new Image()
      icon.alt = ''
      portraits.set(icon,art)
      document.getElementById(button)?.prepend(icon)
    }
  }
  setHouseArt(false)
}

function pattern(size: number, value: (x: number,y: number) => number) {
  const data = new Uint8Array(size*size*4)
  for (let i=0;i<size*size;i++) {
    const v = value(i%size,Math.floor(i/size))
    data.set([v,v,v,255],4*i)
  }
  const texture = new THREE.DataTexture(data,size,size)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.needsUpdate = true
  return texture
}

function desert() {
  const noise = new ImprovedNoise()
  const geometry = new THREE.PlaneGeometry(130,110,420,340)
  geometry.rotateX(-Math.PI/2)
  geometry.translate(0,0,-34)
  const position = geometry.getAttribute('position')
  const colors = []
  const sand = new THREE.Color(0xd97f40), rock = new THREE.Color(0x713423)
  const color = new THREE.Color()
  for (let i=0;i<position.count;i++) {
    const x = position.getX(i), z = position.getZ(i)
    const roll = noise.noise(.08*x,.07*z,7.3)
    const grit = noise.noise(.8*x,.8*z,2)
    const waves = z*.53+x*.17+roll*2.7+Math.sin(.3*x)
    const dune = 1.9-2.4*Math.abs(Math.sin(waves*.5)) + roll*1.9
    const ridge = noise.noise(.06*x,.045*z,2.5)+grit*.07
    const mesas = THREE.MathUtils.smoothstep(ridge,.045,.38)*THREE.MathUtils.smoothstep(-z,13,36)
    const y = dune*(1-mesas*.78)+mesas*(9+grit*.8+roll*2)
    position.setY(i,y)
    color.copy(sand).lerp(rock,mesas).multiplyScalar(1+grit*.09+mesas*.14*Math.sin(y*11))
    colors.push(color.r,color.g,color.b)
  }
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3))
  geometry.computeVertexNormals()
  const ripples = pattern(512,(x,y) => {
    const u = x*Math.PI/256, v = y*Math.PI/256
    const ridge = Math.sin(v*23+u*5+4*Math.sin(u*2+v)+Math.sin(5*u-3*v))
    return 209+ridge*16+noise.noise(x*.7,y*.7,1)*31
  })
  ripples.repeat.set(20,17)
  return new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({
    vertexColors:true,roughness:.93,map:ripples,bumpMap:ripples,bumpScale:.095
  }))
}

function skyline() {
  const city = new THREE.Group()
  const panels = pattern(256,(x,y) => {
    if (x%32<3 || y%64<4) return 48
    if (x%8===0 || y%16===0) return 104
    return 169+((x*7+y*11)%65)
  })
  const windows = pattern(256,(x,y) => y%24<4 && x%32>7 && x%8<5 && (x+y)%37<31 ? 255 : 0)
  const stone = new THREE.MeshStandardMaterial({
    color:0x694439,map:panels,bumpMap:panels,bumpScale:.042,
    emissive:0xffb054,emissiveMap:windows,emissiveIntensity:1.6
  })
  const slate = new THREE.MeshStandardMaterial({color:0x211c22,metalness:.25})
  const lights = new THREE.MeshBasicMaterial({color:0xffc569})
  function tower(x: number, z: number, h: number, width: number) {
    function tier(y: number, height: number, radius: number, taper: number, material: THREE.Material) {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius*taper,radius,height,8),material)
      mesh.position.set(x,y+height/2,z)
      city.add(mesh)
    }
    tier(-3,h+3,width*1.34,.52,stone)
    tier(h-.42,.42,width*.86,1,slate)
    tier(h,.07,width*.72,1,lights)
    tier(h+.07,.26,width*.83,.83,stone)
    if (h>5) {
      tier(h-1.1,.18,width*.84,1,slate)
      tier(h*.52,.24,width*1.03,.98,slate)
      tier(h+.33,h*.18,width*.46,.72,slate)
      tier(h+.33+h*.18,h*.23,.055,.28,slate)
      tier(h+.33+h*.41,.09,.05,1,lights)
    }
  }
  tower(0,-12,8,1.8)
  tower(2.3,-11,6.2,1)
  tower(-2,-12,4.3,1.3)
  tower(5,-14,5.3,1.4)
  for (let i=0;i<15;i++) {
    const x = i-7, z = -8-Math.cos(i)
    const height = 1.8+Math.sin(i*2)*1.3+Math.cos(i*.7)
    const block = new THREE.Mesh(new THREE.BoxGeometry(1.6,height+3,1.7),stone)
    block.position.set(x,(height-3)/2,z)
    city.add(block)
    if (i%3===0) tower(x,z,height+.6,.62)
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(6,.38,.7),slate)
  bridge.position.set(3,3.96,-13)
  bridge.rotation.y = .34
  city.add(bridge)
  return city
}

function sky() {
  const material = new THREE.ShaderMaterial({
    uniforms:{ aspect:{value:1}, time:{value:0}, sun:{value:new THREE.Vector2()} },
    depthTest:false, depthWrite:false,
    vertexShader:`
      varying vec2 coord;
      void main() {
        coord = uv;
        gl_Position = vec4(position.xy, 1., 1.);
      }`,
    fragmentShader:`
      varying vec2 coord;
      uniform float aspect, time;
      uniform vec2 sun;
      float hash(vec2 p) {
        vec3 s = fract(p.xyx * .1031);
        s += dot(s, s.yzx + 33.33);
        return fract((s.x + s.y)*s.z);
      }
      float mist(vec2 p) {
        vec2 q = floor(p), f = smoothstep(0.,1.,fract(p));
        return mix(mix(hash(q),hash(q+vec2(1,0)),f.x),
                   mix(hash(q+vec2(0,1)),hash(q+1.),f.x),f.y);
      }
      void main() {
        vec2 p = (coord-sun)*vec2(aspect,1.);
        float d = length(p);
        vec3 color = mix(vec3(1.,.65,.32),vec3(.56,.24,.22),smoothstep(-.18,.15,p.y));
        color = mix(color,vec3(.08,.11,.19),smoothstep(.03,.32,p.y));
        vec2 wind = vec2(p.x*7.+time*.025,p.y*54.);
        float veil = mist(wind)*.6 + mist(wind*2.6)*.3 + mist(wind*7.)*.1;
        color += vec3(.16,.1,.07)*(veil-.46);
        color += vec3(1.,.52,.17)*exp(-d*5.);
        color = mix(vec3(1.,1.,.84),color,smoothstep(.091,.093,d));
        color += vec3(.18,.09,.025)*exp(-abs(d-.092)*55.);
        vec2 moon = (p-vec2(-.18,.135))/.042;
        if (length(moon)<1.) {
          vec3 n = vec3(moon,sqrt(1.-dot(moon,moon)));
          float light = max(0.,dot(n,normalize(vec3(.8,-.6,-.3))));
          color = mix(color,vec3(.29,.16,.20)+vec3(.8,.58,.39)*light,.74);
        }
        color += (hash(gl_FragCoord.xy)-.5)*.012;
        gl_FragColor = vec4(color,1.);
      }`
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2,2),material)
  mesh.frustumCulled = false
  mesh.renderOrder = -1
  return mesh
}

export function setupInterface(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#vista')!
  const renderer = new THREE.WebGLRenderer({canvas,alpha:true,antialias:true})
  photographs(renderer)
  const scene = new THREE.Scene()
  const key = new THREE.DirectionalLight(0xffdfaa,4.2)
  key.position.set(-5,3,-8)
  scene.add(desert(),key,new THREE.HemisphereLight(0xffdbce,0x9e6078,1.1))
  const atlas = new THREE.OrthographicCamera(-40,40,23,-23,.1,150)
  atlas.position.set(0,70,-35)
  atlas.rotation.x = -Math.PI/2
  renderer.setSize(1280,736,false)
  renderer.render(scene,atlas)
  document.getElementById('territories')!.style.setProperty('--relief',`url(${canvas.toDataURL('image/jpeg',.93)})`)

  const backdrop = sky(), city = skyline()
  scene.add(backdrop,city)
  scene.fog = new THREE.FogExp2(0xff9856,.018)
  const camera = new THREE.PerspectiveCamera(45,1,.1,150)
  const uniforms = backdrop.material.uniforms
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const overlay = document.getElementById('overlay')!
  const intro = document.getElementById('intro')!
  let frame = 0, previous = -Infinity
  function animate(now: number) {
    if (!motion.matches) frame = requestAnimationFrame(animate)
    if (now-previous<1000/30) return
    previous = now
    const t = motion.matches ? 0 : now/1000
    uniforms.time.value = t
    camera.position.set(.85*Math.sin(t*.115),7.2+.16*Math.sin(t*.19),20)
    renderer.render(scene,camera)
  }
  function refresh() {
    cancelAnimationFrame(frame)
    if (overlay.hidden || intro.hidden || document.hidden) return
    const scale = Math.min(devicePixelRatio,1920/innerWidth,1200/innerHeight)
    renderer.setSize(innerWidth*scale,innerHeight*scale,false)
    const narrow = innerWidth<=700
    camera.aspect = uniforms.aspect.value = innerWidth/innerHeight
    camera.rotation.x = narrow ? -.22 : -.1
    camera.updateProjectionMatrix()
    uniforms.sun.value.set(narrow ? .43 : .66,narrow ? .83 : .71)
    city.position.x = camera.aspect*(narrow ? 3.2 : 7.2)
    previous = -Infinity
    animate(performance.now())
  }
  const observer = new MutationObserver(refresh)
  for (const element of [overlay,intro]) observer.observe(element,{attributeFilter:['hidden']})
  window.addEventListener('resize',refresh)
  motion.addEventListener('change',refresh)
  document.addEventListener('visibilitychange',refresh)
  canvas.addEventListener('webglcontextrestored',refresh)
  refresh()
}
