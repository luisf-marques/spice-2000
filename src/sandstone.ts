import { width as W, height as H, type Grid } from './data/rules'

const clamp = (n: number) => Math.max(0,Math.min(1,n))
const mix = (a: number,b: number,t: number) => a+(b-a)*t
const smooth = (t: number) => t*t*(3-2*t)

function hash(x: number,y: number) {
  let n = Math.imul(x,374761393)+Math.imul(y,668265263)
  n = Math.imul(n ^ (n >>> 13),1274126177)
  return ((n ^ (n >>> 16)) >>> 0)/4294967296
}

export function noise(x: number,y: number) {
  const i = Math.floor(x), j = Math.floor(y)
  const t = smooth(x-i)
  return mix(mix(hash(i,j),hash(i+1,j),t),mix(hash(i,j+1),hash(i+1,j+1),t),smooth(y-j))-.5
}

// The two closest mineral regions meet at a fracture. Warp and interrupt
// those seams so they don't outline a regular mosaic of pavers.
function fracture(x: number,y: number) {
  let first = Infinity, second = Infinity
  const a = Math.floor(x), b = Math.floor(y)
  for (let j=b-1;j<=b+1;j++) for (let i=a-1;i<=a+1;i++) {
    const dx = i+.12+.76*hash(i,j)-x, dy = j+.12+.76*hash(j+8,i)-y
    const d = dx*dx+dy*dy
    if (d < first) { second = first; first = d }
    else if (d < second) second = d
  }
  return Math.sqrt(second)-Math.sqrt(first)
}

// Filter both sides of a tile boundary so sand can spill into hollows and
// exposed rock can taper out past the grid, including at diagonal corners.
function edges(i: number,j: number,{cell,cols,rows,terrain}: Grid) {
  const solid: number[] = []
  for (let dy=-1;dy<=1;dy++) for (let dx=-1;dx<=1;dx++) {
    const col = Math.max(0,Math.min(cols-1,i+dx))
    const row = Math.max(0,Math.min(rows-1,j+dy))
    solid.push(Number(terrain(cell(col,row)) !== 'sand'))
  }
  if (!solid.includes(1)) return
  return (x: number,y: number) => {
    const side = x<W/2 ? -1 : 1, end = y<H/2 ? -3 : 3
    const u = .5*clamp(1-Math.min(x,W-x)/24)
    const v = .5*clamp(1-Math.min(y,H-y)/20)
    const near = mix(solid[4],solid[4+side],u)
    const far = mix(solid[4+end],solid[4+end+side],u)
    return (mix(near,far,v)-.5)*40
  }
}

function rubble(c: CanvasRenderingContext2D, x: number,y: number, scale: number) {
  for (let i=0;i<8;i++) {
    const a = x+hash(x+i,y)*15-7, b = y+hash(x,y+i)*12-6
    const r = scale*(.4+hash(x-i,y+3)**3*2.1)
    c.fillStyle = '#64352170'
    c.beginPath()
    c.ellipse(a+r*.5,b+r*.5,r*1.3,r*.72,0,0,Math.PI*2)
    c.fill()
    c.fillStyle = '#905136'
    c.beginPath()
    c.moveTo(a-r,b)
    c.lineTo(a-r*.4,b-r*.87)
    c.lineTo(a+r*.66,b-r*.6)
    c.lineTo(a+r,b+r*.28)
    c.lineTo(a-r*.4,b+r*.5)
    c.fill()
    c.fillStyle = '#eeb076'
    c.beginPath()
    c.moveTo(a-r,b)
    c.lineTo(a-r*.4,b-r*.87)
    c.lineTo(a+r*.66,b-r*.6)
    c.lineTo(a,b-r*.12)
    c.fill()
  }
}

export function sandstone(c: CanvasRenderingContext2D,grid: Grid,scale: number) {
  const {cell,cols,rows,terrain} = grid
  const {width:w,height:h} = c.canvas
  const elevation = new Float32Array(w*h)
  const stone = new Float32Array(w*h)
  const cover = new Uint8Array(w*h)
  const ridgeFoot = new Set<number>()
  const debris: [number,number,number][] = []
  for (let j=0;j<rows;j++) for (let i=0;i<cols;i++) {
    const kind = terrain(cell(i,j))
    const cliff = kind === 'ridge'
    const distance = edges(i,j,grid)
    if (!distance) continue
    if (cliff) {
      for (let dy=-1;dy<=1;dy++) for (let dx=-1;dx<=1;dx++) {
        if (i+dx>=0 && i+dx<cols && j+dy>=0 && j+dy<rows)
          ridgeFoot.add(cell(i+dx,j+dy))
      }
    }
    for (let v=0;v<H*scale;v++) for (let u=0;u<W*scale;u++) {
      const col = i*W*scale+u, row = j*H*scale+v, k = row*w+col
      const x = col/scale, y = row/scale
      const edge = distance((u+.5)/scale,(v+.5)/scale)
      if (edge<=-19) continue
      const grain = hash(col,row)-.5
      const broad = noise(x/57,y/39), mid = noise(x/16,y/11), fine = noise(x/4,y/3)
      const drift = noise((x-y*.23)/32,(y+x*.23)/6)
      const margin = clamp(1-Math.abs(edge)/20)
      const depth = edge+margin*(mid*16-broad*18+fine*5-drift*10)
      const fringe = smooth(clamp((depth+12+grain*7+fine*5)/24))
      const scree = clamp(1-Math.abs(depth+3)/13)*clamp(.45+mid+fine)
      if (hash(col+11,row+6)<.013*scree/(scale*scale))
        debris.push([x,y,.35+fringe*.9+hash(x,y+91)*.55])
      if (!fringe) continue
      const sx = x+mid*8+fine*2+grain*.7, sy = y+broad*14+fine*2
      const seam = fracture(sx/61,sy/39)
      const split = clamp(1-seam*23)*clamp(.45+noise(x/44,y/31)*2.6)
      const bed = noise(sx/32,(sy+x*.16)/3.6)
      const relief = broad*1.7+mid*.85+fine*.32+bed*.19+grain*.07-split*1.3
      const shelf = smooth(clamp((depth+6)/18))
      const rise = cliff ? smooth(clamp((edge-1)/8)) : 0
      const mass = mix(7*shelf,Math.min(Math.max(0,depth-2)*2,31+19*broad),rise)
      const z = Math.max(0,mass+relief*(1+rise*2.2)*fringe)
      elevation[k] = mix(z,z*.58+Math.floor(z/6)*2.5,rise)
      stone[k] = 37*broad+18*mid+14*fine+13*bed+17*grain-46*split
      cover[k] = Math.round(255*fringe)
    }
  }

  // Keep the material in map space; the terrain mesh projects the relief.
  const layer = document.createElement('canvas')
  layer.width = w
  layer.height = h
  const ctx = layer.getContext('2d')!
  const pixels = ctx.createImageData(w,h)
  const data = pixels.data
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const k = y*w+x
    if (!cover[k]) continue
    const z = elevation[k], prev = y ? elevation[k-w] : z
    const right = x===w-1 ? z : elevation[k+1], left = x===0 ? z : elevation[k-1]
    const dx = (right-left)*scale/2, dy = (z-prev)*scale
    const light = (dx*.53+dy*.64+.56)/Math.sqrt(1+dx*dx+dy*dy)
    const tone = stone[k]+92*(light-.56)
    const cliff = ridgeFoot.has(cell(Math.floor(x/(W*scale)),Math.floor(y/(H*scale))))
    const face = clamp((-dy-.15)/1.25)
    const at = k*4
    let shade = tone
    if (cliff || face>0) {
      const px = x/scale, py = y/scale
      const band = py-z+px*.06+noise(px/29,py/52)*7
      const ledge = band/8+noise(px/42,py/36)*.45
      const layer = ledge-Math.floor(ledge)
      const strata = noise(px/51,band/6)*34+noise(px/17,band/2)*13+
        (layer<.12 ? 24 : layer>.76 ? -22 : 0)
      const cut = noise((px+py*.09)/7,py/38)
      const wall = -41+stone[k]*.6+cut*42+strata+dx*3
      shade = mix(cliff ? tone*.72+strata*.35+z*.85 : tone,wall,face)
    }
    const alpha = cover[k]
    const dust = 1-alpha/255
    data[at] = (cliff ? 175 : 135)+shade+58*dust
    data[at+1] = (cliff ? 96 : 99)+shade*.84+36*dust
    data[at+2] = (cliff ? 51 : 83)+shade*.61+4*dust
    data[at+3] = alpha
  }
  ctx.putImageData(pixels,0,0)
  c.save()
  c.shadowColor = '#56291865'
  c.shadowOffsetX = 2*scale
  c.shadowOffsetY = 3*scale
  c.shadowBlur = 6*scale
  c.drawImage(layer,0,0,w/scale,h/scale)
  c.restore()
  for (const [x,y,size] of debris) rubble(c,x,y,size)
  return elevation
}
