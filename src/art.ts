import { noise, sandstone } from './sandstone'
import { width as W, height as H, type Grid } from './data/rules'

type Brush = CanvasRenderingContext2D
export const artScale = 2

export function seeded(seed: number) {
  return () => (seed = seed * 16807 % 2147483647) / 2147483647
}

export function paintSand(c: Brush, scale: number, originX=0, originY=0) {
  const {width,height} = c.canvas
  const random = seeded(731)
  // Dune slopes vary slowly. Sample them once per world pixel, grain per texel.
  const pixels = c.createImageData(width,height)
  const data = pixels.data
  for (let row=0;row<height/scale;row++) {
    const y = row+originY
    for (let col=0;col<width/scale;col++) {
      const x = col+originX
      const wind = y + x*.23 + 20*Math.sin(x/74+y/108) + 4*Math.sin(x/31-y/53)
      const phase = wind/19 + .8*Math.sin(x/116-y/58) + 1.5*noise(x/190,y/143)
      const slope = Math.sin(phase)
      const crest = Math.max(0,Math.cos(phase))
      const reach = .55+.45*Math.sin(x/125+y/69)
      const lee = Math.max(0,slope)*crest
      const tone = 8*Math.sin(x/167-y/94) + (7+13*reach)*crest -
        (44+38*reach)*lee + 11*reach*crest**32
      const ripple = wind*1.13 + 2*Math.sin(x/21)
      for (let j=0;j<scale;j++) for (let i=0;i<scale;i++) {
        const light = tone*(.45+.65*reach) + 5*Math.sin(ripple+(j+i*.23)*1.13/scale)*Math.max(0,-slope) + 14*(random()-.5)
        const k = ((row*scale+j)*width+col*scale+i)*4
        data[k] = 222+light*.82
        data[k+1] = 160+light
        data[k+2] = 83+light*.82
        data[k+3] = 255
      }
    }
  }
  c.putImageData(pixels,0,0)
}

export function ground(c: Brush, grid: Grid, scale: number) {
  paintSand(c,scale)
  c.scale(scale,scale)
  const relief = sandstone(c,grid,scale)
  const scatter = seeded(233)
  for (let j=0;j<grid.rows;j++) for (let i=0;i<grid.cols;i++) {
    if (grid.terrain(grid.cell(i,j)) !== 'sand') continue
    c.save()
    c.translate(i*W,j*H)
    c.rotate(-.22)
    for (let n=0;n<18;n++) {
      c.fillStyle = scatter()<.5 ? '#52282440' : '#ffdc9055'
      c.fillRect(scatter()*W,scatter()*H,scatter()*5,.55)
    }
    if (scatter() < .24) {
      const a = 6+scatter()*(W-18), b = 12+scatter()*(H-18)
      for (let k=0;k<7;k++) {
        const px = a+scatter()*13, py = b+scatter()*7-k*.5
        const size = 1+scatter()*3
        c.fillStyle = '#673b2888'
        c.fillRect(px+1,py+1,size+1,size*.65)
        c.fillStyle = '#af7447'
        c.fillRect(px,py,size,size*.65)
        c.fillStyle = '#ffda97'
        c.fillRect(px,py,size*.85,.6)
      }
    }
    c.restore()
  }
  return relief
}
