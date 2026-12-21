import type { MapCamera } from './camera'

const color = (rgb:number) => `#${rgb.toString(16).padStart(6,'0')}`

// Keep tactical symbols at display resolution even when the 3D pass scales down.
export class TacticalOverlay {
  readonly canvas = document.createElement('canvas')
  private ctx = this.canvas.getContext('2d')!

  constructor() {
    this.canvas.style.touchAction = 'none'
    this.canvas.setAttribute('aria-hidden','true')
  }
  clear(camera:MapCamera) {
    const c = this.ctx, {x,y,width,height} = camera.worldView
    c.resetTransform()
    c.clearRect(0,0,this.canvas.width,this.canvas.height)
    c.scale(this.canvas.width/width,this.canvas.height/height)
    c.translate(-x,-y)
    return this
  }
  lineStyle(width:number,rgb:number,alpha=1) {
    this.ctx.strokeStyle = color(rgb)
    this.ctx.lineWidth = width
    this.ctx.globalAlpha = alpha
    return this
  }
  fillStyle(rgb:number,alpha=1) {
    this.ctx.fillStyle = color(rgb)
    this.ctx.globalAlpha = alpha
    return this
  }
  fillRect(x:number,y:number,w:number,h:number) {
    this.ctx.fillRect(x,y,w,h)
    return this
  }
  strokeRect(x:number,y:number,w:number,h:number) {
    this.ctx.strokeRect(x,y,w,h)
    return this
  }
  strokeEllipse(x:number,y:number,w:number,h:number) {
    const c = this.ctx
    c.beginPath()
    c.ellipse(x,y,w/2,h/2,0,0,Math.PI*2)
    c.stroke()
    return this
  }
  fillCircle(x:number,y:number,r:number) {
    const c = this.ctx
    c.beginPath()
    c.arc(x,y,r,0,Math.PI*2)
    c.fill()
  }
  marker(symbol:string,x:number,y:number,zoom:number) {
    const c = this.ctx
    c.save()
    c.translate(x,y)
    c.scale(1/zoom,1/zoom)
    this.fillStyle(0x17151d,.9).fillCircle(0,0,8)
    this.fillStyle(0xffda61)
    c.font = 'bold 12px monospace'
    c.textAlign = 'center'
    c.fillText(symbol,0,4)
    c.restore()
  }
  lineBetween(x:number,y:number,a:number,b:number) {
    const c = this.ctx
    c.beginPath()
    c.moveTo(x,y)
    c.lineTo(a,b)
    c.stroke()
    return this
  }
  triangle(x:number,y:number,a:number,b:number,i:number,j:number,fill=false) {
    const c = this.ctx
    c.beginPath()
    c.moveTo(x,y)
    c.lineTo(a,b)
    c.lineTo(i,j)
    c.closePath()
    if (fill) c.fill()
    else c.stroke()
  }
}
