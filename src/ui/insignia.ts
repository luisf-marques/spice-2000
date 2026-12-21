import * as THREE from 'three'

function metal(color: number) {
  return new THREE.MeshPhongMaterial({color, specular: 0xc9b397, shininess: 32})
}

const gold = metal(0xe49c48), bright = metal(0xffda8a), bronze = metal(0x744126)

function plate(parent: THREE.Group, material: THREE.Material, xy: number[], z: number, bevel: number, hole?: number[]) {
  function outline(points: number[]) {
    const shape = new THREE.Shape()
    shape.moveTo(points[0],points[1])
    for (let i=2;i<points.length;i+=2) shape.lineTo(points[i],points[i+1])
    shape.closePath()
    return shape
  }
  const face = outline(xy)
  if (hole) face.holes.push(outline(hole))
  const geometry = new THREE.ExtrudeGeometry(face,{
    depth:bevel*2, bevelSize:bevel, bevelThickness:bevel, bevelSegments:3
  })
  const mesh = new THREE.Mesh(geometry,[material,material===gold ? bronze : gold])
  mesh.position.z = z
  parent.add(mesh)
  return mesh
}

export function crest(hostile: boolean) {
  const group = new THREE.Group()
  const enamel = metal(hostile ? 0x871f18 : 0x076158)
  enamel.specular.set(0x394153)
  const shield = hostile
    ? [-22,-34,-41,8,-22,38,22,38,41,8,22,-34,0,-43]
    : [0,-46,-29,-23,-37,28,0,42,37,28,29,-23]
  plate(group,gold,shield,0,2)
  plate(group,enamel,shield,6,1).scale.set(.91,.91,1)
  for (const side of [-1,1]) {
    const wing = new THREE.Group()
    wing.scale.x = side
    group.add(wing)
    if (hostile) {
      plate(wing,bright,[7,0,30,17,49,37,45,8,22,-8,8,-10],10,1.4)
      plate(wing,bronze,[15,-3,37,10,44,24,41,7,23,-5],15,.7)
      plate(wing,gold,[4,-12,27,-12,15,-28,13,-18],10,1)
    } else {
      plate(wing,bright,[6,6,50,32,42,13,10,-2],10,1.5)
      plate(wing,gold,[9,-7,39,7,30,-6,10,-13],10,1)
      plate(wing,bright,[7,-18,27,-11,15,-23,5,-25],10,1)
    }
  }
  plate(group,bright,hostile ? [0,-31,-16,-3,-8,15,0,29,8,15,16,-3] : [0,-35,-12,1,0,24,12,1],14,1.5)
  const jewel = new THREE.Mesh(new THREE.OctahedronGeometry(1),metal(hostile ? 0xff4b17 : 0x16f9ca))
  jewel.scale.set(9,20,7)
  jewel.position.set(0,-2,19)
  group.add(jewel)
  group.rotation.set(-.08,hostile ? -.12 : .12,0)
  return group
}

export function title() {
  const group = new THREE.Group()
  const letters = [
    plate(group,bright,[96,85,81,70,17,70,17,52,78,52,93,38,93,15,78,0,0,0,14,15,76,15,76,37,15,37,0,51,0,70,15,85],0,1.9),
    plate(group,bright,[126,0,126,85,204,85,220,69,220,44,204,28,143,28,143,0],0,1.9,
      [143,43,195,43,203,51,203,62,195,70,143,70]),
    plate(group,bright,[252,0,252,85,269,85,269,0],0,1.9),
    plate(group,bright,[398,85,383,70,330,70,318,58,318,27,330,15,383,15,398,0,324,0,301,23,301,62,324,85],0,1.9),
    plate(group,bright,[430,0,430,85,520,85,505,70,447,70,447,51,501,51,501,36,447,36,447,15,505,15,520,0],0,1.9)
  ]
  const foil = new THREE.DataTexture(new Uint8Array([
    180,81,23,255, 230,140,44,255, 255,186,87,255, 193,112,35,255,
    255,223,154,255, 255,200,101,255, 246,184,92,255, 255,242,186,255
  ]),1,8)
  foil.colorSpace = THREE.SRGBColorSpace
  foil.magFilter = THREE.LinearFilter
  foil.needsUpdate = true
  const polished = new THREE.MeshPhongMaterial({map:foil,specular:0xfff1c7,shininess:18})
  for (const letter of letters) {
    const position = letter.geometry.getAttribute('position')
    const uv = letter.geometry.getAttribute('uv')
    for (let i=0;i<position.count;i++) uv.setY(i,position.getY(i)/85)
    letter.material[0] = polished
  }
  plate(group,bright,[161,-22,199,-22,199,-40,168,-40,168,-46,199,-46,199,-52,161,-52,161,-34,192,-34,192,-28,161,-28],0,.8)
  for (const x of [215,269,323]) {
    plate(group,bright,[0,5,5,0,33,0,38,5,38,25,33,30,5,30,0,25],0,.8,
      [7,6,31,6,31,24,7,24]).position.set(x,-52,0)
  }
  plate(group,gold,[0,-37,138,-39,143,-35],0,.6)
  plate(group,gold,[520,-37,382,-39,377,-35],0,.6)
  group.rotation.x = -.11
  return group
}
