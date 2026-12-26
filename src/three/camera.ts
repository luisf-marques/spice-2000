import { MathUtils, OrthographicCamera, Plane, Raycaster, Vector2, Vector3 } from 'three'
import { width as W, height as H, type Grid } from '../data/rules'

// Match the original grid's screen proportions so HUD, sound and movement
// continue to use the same world coordinates as the simulation.
const elevation = Math.asin(H/W)
const ground = new Plane(new Vector3(0,1,0),0)

export class MapCamera {
  readonly lens = new OrthographicCamera(-1,1,1,-1,.1,200)
  readonly picker = new Raycaster()
  private centerX = 0
  private centerY = 0
  private focus = new Vector2()
  private magnification = 1
  private fitMap = false
  width = 1
  height = 1
  get zoom() {
    return (this.fitMap ? 1 : this.magnification)*Math.max(this.width/(this.grid.cols*W),this.height/(this.grid.rows*H))
  }

  constructor(private grid: Grid) {}

  get worldView() {
    const {centerX,centerY,zoom} = this
    const width = this.width/zoom, height = this.height/zoom
    const x = centerX-width/2, y = centerY-height/2
    return {x,y,width,height,centerX,centerY,contains:(a:number,b:number) =>
      a>=x && a<=x+width && b>=y && b<=y+height}
  }

  resize(width:number,height:number,fitMap=false) {
    this.fitMap = fitMap
    const viewportWidth = width, viewportHeight = height
    if (fitMap) {
      const mapWidth = this.grid.cols*W, mapHeight = this.grid.rows*H
      const scale = Math.min(width/mapWidth,height/mapHeight)
      width = mapWidth*scale
      height = mapHeight*scale
    }
    this.width = width
    this.height = height
    const camera = this.lens
    // The lens includes scenery; the tactical canvas covers only playable ground.
    camera.right = viewportWidth/(2*W*this.zoom)
    camera.left = -camera.right
    camera.top = viewportHeight/(2*W*this.zoom)
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    this.centerOn(this.focus.x,this.focus.y)
  }

  zoomAt(x:number,y:number,factor:number) {
    if (this.fitMap) return
    const next = MathUtils.clamp(this.magnification*factor,1,2.5)
    if (next===this.magnification) return
    const anchor = this.getWorldPoint(x,y)
    this.magnification = next
    this.resize(this.width,this.height)
    this.centerOn(anchor.x+(this.width/2-x)/this.zoom,anchor.y+(this.height/2-y)/this.zoom)
  }

  centerOn(x:number,y:number) {
    // Fitting the entire map temporarily clamps the view, not the player's focus.
    this.focus.set(x,y)
    const {width,height} = this.worldView
    this.centerX = MathUtils.clamp(x,width/2,this.grid.cols*W-width/2)
    this.centerY = MathUtils.clamp(y,height/2,this.grid.rows*H-height/2)
    const a = this.centerX/W, b = this.centerY/H
    this.lens.position.set(a,80*Math.sin(elevation),b+80*Math.cos(elevation))
    this.lens.lookAt(a,0,b)
    this.lens.updateMatrixWorld()
  }

  getWorldPoint(x:number,y:number) {
    const scale = W*this.zoom
    this.picker.setFromCamera(new Vector2(
      (x-this.width/2)/(this.lens.right*scale),
      (this.height/2-y)/(this.lens.top*scale)
    ),this.lens)
    const hit = this.picker.ray.intersectPlane(ground,new Vector3())!
    return new Vector2(hit.x*W,hit.z*H)
  }
}
