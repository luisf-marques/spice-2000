import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { capacity, height, isBuilding, siteSize, vehicles, width } from '../data/rules'
import type { Entity } from '../sim/entity'
import { liveries, type Faction } from './livery'

type Kind = Entity['kind']
const sides = [-1, 1]
const steel = 0x879190, iron = 0x41494b, rubber = 0x202328, glass = 0x163541
const brass = 0xeeb14f, spice = 0xff7829, sand = 0xd3b48b, ivory = 0xffe5b3
const tau = 2 * Math.PI

function scouredPaint() {
  const size = 256
  const pixels = new Uint8ClampedArray(size * size * 4)
  let seed = 23619
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  for (let i = 0; i < pixels.length; i += 4) {
    const grain = 236 + random() * 19
    pixels[i] = pixels[i + 1] = pixels[i + 2] = grain
    pixels[i + 3] = 255
  }
  // Overlapping dust patches, short wind scratches and deeper impact pits.
  for (let i = 0; i < 1700; i++) {
    const x = Math.floor(random() * size), y = Math.floor(random() * size)
    const w = i < 160 ? 12 + random() * 20 : i < 750 ? 3 + random() * 15 : 1 + random() * 2
    const h = i < 160 ? w * .43 : 1 + random() * 1.5
    const depth = i < 160 ? 10 : 24 + random() * 54
    for (let a = -Math.floor(w); a <= w; a++) {
      for (let b = -Math.floor(h); b <= h; b++) {
        const wear = depth * Math.max(0, 1 - (a / w) ** 2 - (b / h) ** 2)
        const u = (x + a + size) % size, v = (y + b + Math.round(a * .18) + size) % size
        const p = (v * size + u) * 4
        pixels[p] -= wear * .83
        pixels[p + 1] -= wear * .95
        pixels[p + 2] -= wear
      }
    }
  }
  const texture = new THREE.DataTexture(new Uint8Array(pixels.buffer), size, size)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

const paintWear = scouredPaint()
const hull = (color: number, emissive = 0) => new THREE.MeshStandardMaterial({
  color, emissive, vertexColors: true, roughness: .65, metalness: .22, map: paintWear,
})
const normal = hull(0xffffff), offline = hull(0x848994), scarred = hull(0xab876f)
const wrecked = hull(0x76544a), impact = hull(0xffd29f, 0xb33910)
const lit = new THREE.MeshBasicMaterial({ vertexColors: true })
const templates = new Map<string, THREE.Group>()
const box = new THREE.BoxGeometry()
const cylinders = new Map<number, THREE.CylinderGeometry>()

// One vertex-coloured draw per rigid assembly. Local transforms are baked only
// when building the first instance of each faction's model.
class Parts {
  private pieces: THREE.BufferGeometry[] = []

  private add(shape: THREE.BufferGeometry, color: number, x: number, y: number, z: number,
              sx: number, sy: number, sz: number, rx: number, ry: number, rz: number) {
    const g = shape.index ? shape.toNonIndexed() : shape.clone()
    g.scale(sx, sy, sz).rotateX(rx).rotateZ(rz).rotateY(ry).translate(x, y, z)
    // Oblique projection keeps the grain at tile scale even on vertical faces.
    const pos = g.getAttribute('position'), uv = g.getAttribute('uv')
    for (let i = 0; i < pos.count; i++)
      uv.setXY(i, (pos.getX(i) - pos.getZ(i)) * .56, pos.getY(i) * .65 + (pos.getX(i) + pos.getZ(i)) * .33)
    const c = new THREE.Color(color)
    const rgb = new Float32Array(pos.count * 3)
    // Shade the lower lip of each part and catch light on upward bevels.
    // This contrast survives even when the shadow pass is disabled.
    const normals = g.getAttribute('normal')
    g.computeBoundingBox()
    const { min, max } = g.boundingBox!
    const span = Math.max(.001, max.y - min.y)
    for (let i = 0; i < pos.count; i++) {
      const rise = (pos.getY(i) - min.y) / span
      const ny = normals.getY(i)
      const edge = ny > .15 && ny < .96 ? .26 : 0
      const shade = .68 + .39 * rise + edge
      rgb[i * 3] = c.r * shade
      rgb[i * 3 + 1] = c.g * shade
      rgb[i * 3 + 2] = c.b * shade
    }
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3))
    this.pieces.push(g)
  }

  block(c: number, x: number, y: number, z: number, w: number, h: number, d: number,
        rx = 0, ry = 0, rz = 0) {
    this.add(box, c, x, y, z, w, h, d, rx, ry, rz)
  }

  // Chamfered armour plates with a small highlight-catching bevel.
  plate(c: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    const b = Math.min(w, h, d) * .09
    const a = w / 2 - b, f = d / 2 - b, k = Math.min(a, f) * .36
    const shape = new THREE.Shape()
    shape.moveTo(-a + k, -f)
    shape.lineTo(a - k, -f).lineTo(a, -f + k).lineTo(a, f - k).lineTo(a - k, f)
    shape.lineTo(-a + k, f).lineTo(-a, f - k).lineTo(-a, -f + k).closePath()
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: h - 2 * b, bevelSize: b, bevelThickness: b, bevelSegments: 1,
    })
    this.add(g, c, x, y - h / 2 + b, z, 1, 1, 1, -Math.PI / 2, 0, 0)
  }

  drum(c: number, x: number, y: number, z: number, r: number, length: number,
       axis: 'x' | 'y' | 'z' = 'y', facets = 12, taper = 1) {
    const key = facets + taper / 10
    if (!cylinders.has(key)) cylinders.set(key, new THREE.CylinderGeometry(taper, 1, 1, facets))
    this.add(cylinders.get(key)!, c, x, y, z, r, length, r,
      axis === 'z' ? Math.PI / 2 : 0, 0, axis === 'x' ? -Math.PI / 2 : 0)
  }

  fit(parent: THREE.Object3D, name = '', x = 0, y = 0, z = 0) {
    if (!this.pieces.length) return
    const mesh = new THREE.Mesh(mergeGeometries(this.pieces), name === 'lights' || name === 'busy' ? lit : normal)
    mesh.name = name
    mesh.position.set(x, y, z)
    mesh.receiveShadow = mesh.material !== lit
    mesh.castShadow = mesh.receiveShadow && !name.startsWith('fine')
    parent.add(mesh)
    this.pieces = []
  }
}

function assemble(kind: Kind, faction: Faction, industrial: boolean) {
  const root = new THREE.Group()
  const body = new Parts(), lights = new Parts(), busy = new Parts(), detail = new Parts()
  const { paint, trim, shell, lamp } = liveries[faction]
  const korran = faction === 'korran', meridian = faction === 'meridian'

  // Keep house silhouettes in the main batch, even at low detail.
  function fairings(target: Parts, x: number, y: number, offset: number, length: number) {
    for (const s of sides) {
      const z = s * offset
      if (meridian) {
        target.plate(paint, x, y + .04, z, length, .112, .149)
        for (const end of sides)
          target.block(trim, x + end * length * .12, y + .1, z, .034, .014, .133)
      } else if (korran) {
        target.block(rubber, x, y, z, length, .104, .128)
        for (const end of sides)
          target.block(paint, x + end * length * .26, y + .067, z, length * .419, .079, .135, 0, 0, end * .17)
      } else {
        target.block(ivory, x, y, z, length, .069, .122, 0, s * .29, -.17)
        target.block(paint, x - length * .07, y + .04, z + s * .017, length * .74, .032, .064, 0, s * .29, -.17)
      }
    }
  }

  // Wings, pincers or ledger bars framing a central gold diamond.
  function insignia(target: Parts, x: number, y: number, z: number, size: number) {
    target.block(iron, x, y, z, size, size * .06, size * .68)
    target.block(brass, x, y + size * .055, z, size * .24, size * .06, size * .24, 0, Math.PI / 4)
    for (const s of sides) {
      target.block(trim, x + s * size * .26, y + size * .055, z, size * .38, size * .065, size * .11, 0, meridian ? Math.PI / 2 : s * .59)
      if (korran) target.block(ivory, x + s * size * .39, y + size * .05, z - size * .13,
        size * .1, size * .06, size * .25, 0, s * .46)
    }
  }

  function vent(x: number, y: number, z: number, w: number, d: number) {
    detail.block(rubber, x, y, z, w, .023, d)
    for (let i = -2; i <= 2; i++)
      detail.block(steel, x, y + .016, z + i * d * .18, w * .88, .018, d * .09, .38)
  }

  function cooler(x: number, y: number, z: number, r: number) {
    body.drum(iron, x, y, z, r, .068)
    body.drum(rubber, x, y + .035, z, r * .87, .012)
    const blades = new Parts()
    for (let i = 0; i < 5; i++) {
      const a = i * tau / 5
      blades.block(steel, r * .47 * Math.cos(a), 0, -r * .47 * Math.sin(a),
        r * .7, .024, r * .24, .24, a + .28)
    }
    blades.fit(root, 'fineCooler', x, y + .059, z)
    detail.drum(brass, x, y + .069, z, r * .19, .05, 'y', 8)
  }

  function barrel(gun: Parts, x: number, y: number, z: number, length: number, radius: number) {
    gun.drum(iron, x + length * .5, y, z, radius, length, 'x', 8)
    gun.drum(steel, x + length * .47, y, z, radius * 1.25, length * .28, 'x', 8)
    gun.drum(brass, x + length * .82, y, z, radius * 1.2, length * .06, 'x', 8)
    gun.drum(rubber, x + length * .94, y, z, radius * 1.4, length * .13, 'x', 8)
  }

  function weapon(parent: THREE.Object3D, length: number, y: number, radius: number, twin = false) {
    for (const side of twin ? sides : [0]) {
      const gun = new Parts()
      barrel(gun, 0, 0, 0, length, radius)
      gun.fit(parent, side === 0 ? 'gun' : side < 0 ? 'left' : 'right', 0, y, side * .12)
    }
  }

  function squad() {
    const rocket = kind === 'rocket', engineer = kind === 'engineer'
    const upper = new THREE.Group()
    upper.name = 'torso'
    root.add(upper)
    const soldier = new Parts(), arms = new Parts()
    for (const side of engineer ? [0] : rocket ? sides : [-1, 0, 1]) {
      const x = engineer ? 0 : side === 0 ? .145 : -.09, z = side * .277
      soldier.plate(iron, x, .236, z, .145, .16, .164)
      soldier.plate(paint, x, .31, z, .16, .108, .198)
      soldier.block(shell, x - .093, .29, z, .075, .153, .14)
      soldier.drum(rubber, x, .396, z, .079, .08, 'y', 8)
      if (meridian) {
        soldier.drum(paint, x, .45, z, .117, .102, 'y', 6, .77)
        soldier.block(trim, x, .502, z, .043, .018, .155)
      } else if (korran) {
        soldier.block(rubber, x, .443, z, .176, .093, .198)
        for (const s of sides) soldier.block(paint, x, .49, z + s * .055, .176, .038, .072)
      } else {
        soldier.drum(ivory, x, .442, z, rocket ? .11 : .099, .082, 'y', 8, rocket ? .88 : .69)
        soldier.block(paint, x, .484, z, .142, .016, .062)
      }
      soldier.block(glass, x + .077, .405, z, .038, .061, .138)
      soldier.block(trim, x + .098, .408, z, .009, .026, .115)
      soldier.block(paint, x + .084, .439, z, .076, .024, .151)
      detail.block(iron, x - .129, .293, z, .032, .118, .153)
      detail.block(brass, x - .147, .312, z, .012, .022, .129)
      detail.block(rubber, x, .206, z, .166, .038, .173)
      detail.block(steel, x + .087, .208, z, .018, .028, .048)
      for (const s of sides) {
        soldier.block(paint, x + .012, .324, z + s * .098, .14, .106, .074, 0, 0, korran ? 0 : -.48)
        detail.block(shell, x + .017, .339, z + s * .103, .106, .043, .061, 0, 0, -.38)
        detail.block(trim, x + .014, .365, z + s * .103, .028, .01, .058, 0, 0, -.38)
        detail.drum(iron, x, .425, z + s * .096, .032, .022, 'z', 6)
        soldier.block(iron, x + .104, .293, z + s * .067, .116, .052, .057, 0, s * .49, .3)
        const leg = new Parts()
        leg.block(iron, 0, -.08, 0, .061, .17, .066)
        leg.block(shell, .016, -.102, 0, .054, .061, .073)
        leg.block(rubber, .017, -.165, 0, .094, .054, .074)
        leg.fit(root, s > 0 ? 'stepA' : 'stepB', x, .193, z + s * .05)
      }
      if (engineer) {
        soldier.drum(brass, 0, .448, 0, .136, .035, 'y', 10)
        soldier.drum(brass, 0, .481, 0, .107, .055, 'y', 10, .73)
        soldier.block(ivory, 0, .512, 0, .144, .016, .039)
        soldier.block(spice, -.151, .306, 0, .137, .272, .242)
        soldier.block(iron, -.168, .316, 0, .119, .057, .254)
        soldier.block(ivory, -.151, .448, 0, .068, .021, .206)
        soldier.drum(steel, -.14, .416, -.124, .029, .359, 'y', 6)
        arms.block(iron, 0, 0, 0, .034, .135, .207)
        arms.block(trim, -.019, .004, 0, .009, .097, .168)
        arms.fit(upper, 'tablet', .174, .315, 0)
        continue
      }
      if (rocket) {
        soldier.drum(paint, x - .066, .408, z + .132, .072, .351, 'x', 8)
        soldier.drum(brass, x - .253, .408, z + .132, .086, .067, 'x', 8)
        detail.drum(iron, x - .118, .308, z - .074, .038, .229, 'y', 8)
        detail.drum(spice, x - .118, .418, z - .074, .038, .051, 'y', 8, .38)
        arms.block(glass, x + .19, .461, z + .132, .094, .054, .06)
      } else {
        arms.block(iron, x + .175, .287, z + .012, .047, .079, .044, 0, 0, .23)
        arms.drum(glass, x + .163, .367, z + .012, .022, .094, 'x', 6)
      }
      barrel(arms, x + .07, rocket ? .408 : .33, z + (rocket ? .132 : .012), rocket ? .38 : .24, rocket ? .052 : .026)
    }
    arms.fit(upper, 'gun')
    soldier.fit(upper)
    detail.fit(upper, 'fine')
  }

  function trackedHull() {
    const belt = new Parts()
    body.plate(shell, 0, .23, 0, .84, .19, .61)
    for (const s of sides) {
      const z = s * .309
      body.plate(rubber, 0, .13, z, .9, .247, .19)
      body.block(paint, 0, .256, z, .84, .044, .193)
      for (let i = -2; i <= 2; i++) {
        body.drum(iron, i * .166, .129, z, .088, .209, 'z', 8)
        detail.drum(brass, i * .166, .129, z, .046, .22, 'z', 6)
      }
      for (let i = -4; i <= 4; i++)
        belt.block(steel, i * .082, .281, z, .036, .02, .197)
      lights.block(ivory, .421, .249, s * .156, .019, .061, .112)
    }
    belt.fit(root, 'treads')
  }

  // Folding workshops and gun carriages use the same chassis and hydraulic feet.
  function mobilePlant() {
    trackedHull()
    const forge = kind === 'forge'
    for (const s of sides) {
      const arm = new Parts()
      for (const t of sides) {
        arm.block(steel, t * .29, .203, s * .096, .094, .084, .278)
        arm.drum(brass, t * .29, .146, s * .202, .055, .195)
        arm.plate(rubber, t * .29, .047, s * .202, .174, .08, .142)
      }
      if (forge) {
        arm.plate(paint, 0, .299, s * .139, .81, .121, .241)
        arm.block(brass, 0, .368, s * .236, .632, .024, .032)
        for (let i = -2; i <= 2; i++)
          arm.block(iron, i * .121, .374, s * .114, .064, .032, .13)
      }
      arm.fit(root, 'outrigger', 0, 0, s * (forge ? .243 : .217))
    }
    if (forge) {
      body.plate(iron, -.104, .422, 0, .556, .244, .515)
      body.plate(paint, -.104, .566, 0, .588, .077, .518)
      insignia(body, -.096, .616, 0, .349)
      for (const s of sides) {
        stack(-.326, s * .216, .715, .088)
        body.block(brass, .194, .398, s * .212, .086, .211, .074)
        busy.block(spice, .21, .426, s * .133, .039, .088, .086)
      }
      const ramp = new Parts()
      ramp.block(iron, .211, 0, 0, .422, .043, .365)
      for (let i = 0; i < 6; i++)
        ramp.block(i === 5 ? brass : steel, .039 + i * .068, .027, 0, .036, .022, .35)
      ramp.fit(root, 'ramp', .238, .311)
    } else {
      body.drum(iron, 0, .327, 0, .261, .142, 'y', 8)
      const mount = new THREE.Group(), cheeks = new Parts()
      mount.name = 'mount'
      root.add(mount)
      cheeks.drum(steel, 0, -.149, 0, .143, .263, 'y', 8)
      cheeks.drum(brass, 0, -.132, 0, .158, .048, 'y', 8)
      cheeks.plate(paint, -.098, 0, 0, .374, .181, .42)
      for (const s of sides) {
        cheeks.block(shell, .085, .022, s * .148, .109, .256, .212, 0, s * .4, .31)
        cheeks.block(brass, .119, .14, s * .148, .096, .038, .217, 0, s * .4)
      }
      cheeks.fit(mount)
      weapon(mount, .614, 0, .056)
    }
  }

  function breachSled() {
    trackedHull()
    body.plate(iron, -.162, .391, 0, .548, .163, .394)
    const bolt = new Parts()
    bolt.drum(brass, .134, .46, 0, .041, 1.008, 'x', 6)
    for (const s of sides) {
      bolt.block(steel, .145, .446, s * .093, 1.109, .084, .059)
      bolt.block(paint, .235, .501, s * .093, .743, .053, .063)
      bolt.block(rubber, .662, .45, s * .093, .094, .164, .09)
      const spade = new Parts()
      spade.block(iron, -.105, 0, 0, .27, .067, .094)
      spade.block(brass, -.213, 0, 0, .066, .133, .221)
      spade.fit(root, 'spade', -.279, .263, s * .287)
      body.block(paint, -.264, .5, s * .262, .216, .239, .067, s * -.27, 0, .45)
      body.block(brass, -.303, .605, s * .289, .224, .042, .068, s * -.27, 0, .45)
      body.drum(shell, -.131, .393, s * .231, .094, .512, 'x')
      body.drum(brass, -.209, .393, s * .231, .099, .072, 'x')
    }
    bolt.fit(root, 'gun')
  }

  function hauler() {
    trackedHull()
    body.plate(glass, .269, .372, 0, .271, .143, .403)
    body.plate(paint, .253, .46, 0, .301, .064, .438)
    insignia(body, .253, .498, 0, .214)
    const trailer = new THREE.Group(), hopper = new Parts(), load = new Parts(), rotor = new Parts()
    trailer.name = 'trailer'
    root.add(trailer)
    hopper.plate(rubber, -.199, .324, 0, .524, .079, .568)
    for (const s of sides) {
      hopper.block(paint, -.199, .407, s * .258, .514, .148, .066, s * -.34)
      hopper.block(steel, -.199 + s * .229, .405, 0, .064, .122, .461)
      body.block(brass, .412, .223, s * .237, .296, .065, .07, 0, 0, -.41)
    }
    hopper.fit(trailer)
    load.plate(spice, 0, .066, 0, .42, .132, .42)
    load.drum(brass, 0, .139, 0, .15, .079, 'y', 6, .36)
    load.fit(trailer, 'cargo', -.199, .362, 0)
    rotor.drum(iron, 0, 0, 0, .11, .665, 'z')
    for (let i = -3; i <= 3; i++)
      rotor.block(i % 2 ? brass : steel, 0, 0, i * .094, .261, .067, .069, 0, 0, i * .85)
    rotor.fit(root, 'drill', .554, .16, 0)
  }

  function vehicle() {
    const mining = kind === 'crawler', siege = kind === 'rover', truck = kind === 'truck'
    const escort = kind === 'escortRig'
    const tracked = mining || siege || kind === 'carrier'
    const length = mining || truck || escort || kind === 'carrier' ? .94 : siege ? .87 : kind === 'guard' ? .68 : .74
    const axle = tracked || escort ? .326 : .278
    const wheels = truck || escort ? [-.332, -.039, .293] : [-.246, .246]
    const belt = new Parts()
    body.plate(iron, 0, .152, 0, length, .148, axle * 2)
    body.plate(shell, 0, .248, 0, length, .132, axle * 2 + .012)
    body.plate(paint, .028, .31, 0, length * .88, .054, axle * 1.7)
    for (const s of sides) {
      const z = axle * s
      if (tracked) {
        body.plate(rubber, 0, .131, z, length, .232, .176)
        body.block(paint, 0, .251, z, length * .94, .06, .19)
        for (let i = -5; i <= 5; i++)
          belt.block(iron, i * .082, .277, z, .041, .027, .193)
        for (let i = -1; i <= 1; i++)
          detail.block(shell, i * .267, .213, z + s * .105, .242, .072, .043)
      }
      for (const x of tracked ? [-.34, -.17, 0, .17, .34] : wheels) {
        const r = tracked ? .091 : .137
        body.drum(rubber, x, .14, z, r, .185, 'z')
        body.drum(steel, x, .14, z + s * .096, r * .71, .025, 'z', 8)
        body.drum(iron, x, .14, z + s * .11, r * .4, .02, 'z', 6)
        if (!tracked) body.block(paint, x, .284, z, .236, .042, .17)
      }
      lights.block(lamp, length * .5, .237, s * .152, .02, .047, .081)
      body.block(spice, -length * .5, .222, s * .144, .018, .044, .077)
      body.drum(iron, -length * .4, .338, s * .2, .032, .162, 'y', 8)
      detail.drum(rubber, -length * .4, .422, s * .2, .021, .013, 'y', 6)
      detail.block(steel, length * .5, .17, s * .169, .049, .043, .172)
      detail.block(trim, .234, .318, s * .228, .119, .019, .034)
    }
    belt.fit(root, 'treads')
    if (!tracked) for (const x of wheels) {
      const hubs = new Parts()
      for (const s of sides) {
        const z = s * (axle + .125)
        hubs.block(brass, 0, 0, z, .123, .026, .013)
        hubs.block(shell, 0, 0, z, .024, .123, .014)
        detail.block(shell, x, .309, s * axle, .154, .024, .125)
      }
      hubs.fit(root, 'fineAxle', x, .14, 0)
    }
    if (escort) {
      body.plate(iron, -.13, .408, 0, .566, .199, .442)
      body.plate(paint, -.16, .528, 0, .517, .098, .49)
      insignia(body, -.16, .585, 0, .326)
      body.plate(glass, .284, .35, 0, .284, .085, .482)
      for (const s of sides) {
        body.block(steel, .436, .225, s * .215, .084, .168, .418, 0, s * .2)
        body.block(brass, .482, .248, s * .215, .022, .04, .412, 0, s * .2)
        // Raised split shields leave the gun channel and front axle exposed.
        body.plate(shell, -.099, .391, s * axle, .688, .168, .214)
        body.block(paint, -.103, .494, s * axle, .661, .079, .179, 0, 0, -.138)
        body.block(trim, -.204, .55, s * axle, .053, .027, .18, 0, 0, -.138)
        body.drum(brass, -.349, .471, s * .174, .041, .299, 'y', 8)
        lights.drum(lamp, -.349, .626, s * .174, .038, .042, 'y', 8)
      }
      weapon(root, .6, .45, .04)
      return
    }
    if (truck) {
      body.plate(glass, .296, .418, 0, .305, .192, .51)
      body.plate(paint, .282, .537, 0, .345, .069, .554)
      insignia(body, .282, .581, 0, .237)
      body.block(steel, .45, .419, 0, .022, .177, .032)
      body.plate(sand, -.186, .465, 0, .526, .32, .544)
      for (let i = -1; i <= 1; i++) {
        const x = -.186 + i * .19
        body.block(iron, x, .627, 0, .036, .025, .498)
        for (const s of sides) body.block(iron, x, .472, s * .271, .036, .29, .024)
      }
      for (const s of sides)
        body.block(paint, -.186, .647, s * .12, .497, .035, .083)
      body.block(brass, -.186, .648, 0, .497, .026, .046)
      return
    }
    if (kind === 'carrier') {
      fairings(body, -.084, .472, .364, .663)
      body.plate(shell, -.045, .385, 0, .81, .193, .64)
      body.plate(paint, -.099, .496, 0, .589, .101, .533)
      body.drum(iron, -.134, .566, 0, .175, .055, 'y', 8)
      insignia(body, -.134, .603, 0, .254)
      for (const s of sides) {
        body.block(paint, .411, .302, s * .215, .096, .428, .446, 0, s * .26, .22)
        body.block(trim, .461, .338, s * .228, .019, .048, .428, 0, s * .26, .22)
        for (let i = -1; i <= 1; i++)
          body.plate(shell, -.065 + i * .241, .368, s * .358, .22, .157, .167)
      }
      weapon(root, .563, .567, .042)
      return
    }
    if (mining) {
      body.plate(glass, .264, .415, -.074, .297, .221, .333)
      body.plate(shell, .259, .538, -.074, .335, .058, .359)
      body.block(paint, .26, .57, -.072, .324, .019, .112)
      insignia(body, .26, .583, -.072, .208)
      detail.block(steel, .415, .43, -.076, .028, .182, .023)
      vent(.241, .357, .171, .231, .119)
      body.plate(iron, -.176, .397, 0, .507, .154, .53)
      body.block(rubber, -.176, .477, 0, .394, .015, .405)
      fairings(body, -.171, .466, .327, .512)
      for (const s of sides) {
        body.block(shell, -.176, .49, s * .237, .514, .118, .058)
        body.block(brass, -.176 + s * .232, .49, 0, .056, .12, .428)
        body.block(steel, .465, .179, s * .31, .21, .069, .058, 0, 0, -.46)
        detail.drum(brass, .49, .25, s * .329, .023, .194, 'x', 6)
        for (let i = -1; i <= 1; i++)
          detail.block(iron, -.176 + i * .135, .494, s * .266, .031, .147, .035)
      }
      const load = new Parts(), rotor = new Parts()
      load.plate(spice, 0, .06, 0, .414, .12, .41)
      for (const s of sides) load.drum(brass, s * .093, .122, s * .056, .102, .085, 'y', 6, .32)
      load.fit(root, 'cargo', -.176, .472, 0)
      rotor.drum(iron, 0, 0, 0, .106, .61, 'z')
      for (let i = -3; i <= 3; i++) {
        rotor.drum(brass, 0, 0, i * .083, .117, .032, 'z', 8)
        rotor.block(steel, 0, 0, i * .083, .265, .047, .053, 0, 0, i * .6)
      }
      rotor.fit(root, 'drill', .554, .16, 0)
      return
    }
    const twin = kind === 'raider' || kind === 'lancer'
    const y = siege ? .5 : kind === 'lancer' ? .43 : twin ? .38 : .365
    fairings(body, -.055, siege ? .391 : .345, siege ? .33 : .283, siege ? .7 : twin ? .573 : .398)
    body.plate(glass, .19, .341, 0, .207, .09, .347)
    body.plate(iron, -.084, y - .051, 0, .338, .134, .398)
    body.plate(paint, -.093, y + .018, 0, siege ? .437 : .312, .113, siege ? .463 : .361)
    insignia(body, -.102, y + .085, 0, .228)
    detail.block(iron, .066, y + .067, 0, .079, .091, .135)
    detail.block(trim, .109, y + .071, 0, .011, .033, .09)
    detail.block(steel, .222, .389, 0, .117, .017, .019)
    for (const s of sides) {
      detail.block(shell, -.123, y + .066, s * .134, .168, .026, .041)
      detail.block(iron, -.052, .274, s * .253, .157, .077, .066)
    }
    body.drum(iron, -.221, y + .119, -.133, .009, .255, 'y', 5)
    if (siege) {
      body.drum(iron, .264, y, 0, .106, .286, 'x', 8, .78)
      body.plate(shell, -.16, .59, .133, .24, .052, .14)
      body.block(steel, .421, .146, 0, .076, .19, .687, 0, 0, .29)
      for (let i = -2; i <= 2; i++) body.block(brass, .466, .14, i * .136, .052, .154, .052, 0, 0, .29)
    } else if (kind === 'lancer') {
      for (const s of sides) {
        body.plate(shell, .018, .45, s * .156, .324, .122, .104)
        body.drum(paint, .215, y, s * .12, .061, .217, 'x', 8, .74)
      }
    } else if (kind === 'raider') {
      for (const s of sides) body.block(paint, -.28, .415, s * .203, .154, .266, .061, 0, 0, .49)
      if (industrial) for (const s of sides) {
        body.block(brass, .199, .409, s * .192, .438, .046, .063, 0, s * .2)
        body.drum(paint, .34, .38, s * .12, .052, .193, 'x', 8, .65)
      }
    } else {
      body.block(glass, .216, .384, 0, .143, .069, .296, 0, 0, -.32)
    }
    weapon(root, siege ? .68 : kind === 'lancer' ? .64 : twin ? .54 : .52, y, siege ? .065 : twin ? .028 : .033, twin)
  }

  function stack(x: number, z: number, top: number, radius: number) {
    body.drum(iron, x, top / 2, z, radius, top, 'y', 10, .8)
    body.drum(shell, x, top * .65, z, radius * .96, top * .41, 'y', 10, .88)
    body.drum(paint, x, top - .154, z, radius * .9, .091)
    body.drum(steel, x, top, z, radius, .064)
    body.drum(rubber, x, top + .035, z, radius * .75, .01)
  }

  function tank(x: number, z: number, top: number, r: number) {
    body.drum(iron, x, top / 2, z, r, top, 'y', 16)
    body.drum(shell, x, top * .59, z, r * 1.02, top * .65, 'y', 16)
    body.drum(paint, x, top * .65, z, r * 1.04, top * .21, 'y', 16)
    body.drum(steel, x, top, z, r * 1.05, .063, 'y', 16)
    body.drum(shell, x, top + .08, z, r, .122, 'y', 16, .68)
    body.drum(brass, x, top + .15, z, r * .46, .061)
    body.drum(iron, x, top + .19, z, r * .31, .033)
    for (let i = 0; i < 8; i++) {
      const a = tau * i / 8
      detail.block(steel, x + Math.cos(a) * r * .75, top + .108, z - Math.sin(a) * r * .75,
        r * .46, .021, .024, 0, a, -.67)
    }
    detail.block(brass, x, top + .214, z, r * .48, .022, .039)
    for (const s of sides) body.block(iron, x + s * r * .68, top * .56, z + r * .73, .045, top * .8, .054)
  }

  function bay(z: number, w: number, h: number) {
    body.block(rubber, 0, .13 + h / 2, z, w, h, .08)
    for (const s of sides) {
      body.block(iron, s * (w / 2 + .06), .13 + h / 2, z, .128, h + .09, .22)
      body.block(brass, s * (w / 2 + .06), .266, z + .114, .11, .155, .018)
      for (let i = 0; i < 3; i++)
        detail.block(rubber, s * (w / 2 + .06), .219 + i * .049, z + .126, .114, .019, .013, 0, 0, s * .34)
      detail.block(steel, s * (w / 2 + .064), .158 + h * .76, z + .113, .079, h * .39, .027)
      lights.block(lamp, s * w * .42, .195 + h, z + .075, .113, .046, .024)
    }
    body.block(paint, 0, h + .177, z, w + .29, .118, .158)
    for (const s of sides) {
      const x = s * (w / 2 + .075)
      body.block(korran ? rubber : ivory, x, .203 + h / 2, z + .09, .087, h + .087, .083,
        0, 0, korran ? 0 : s * .155)
      body.block(korran ? paint : trim, x, h + .218, z + .065, .164, .092, .175)
    }
    busy.block(brass, 0, h + .195, z + .085, w * .52, .05, .021)
    const shutter = new Parts()
    for (let i = 0; i < 7; i++) shutter.block(i === 6 ? brass : steel, 0, -(i + .5) * h / 7, 0, w, h / 8, .051)
    shutter.fit(root, 'shutter', 0, h + .13, z + .065)
  }

  function dish(x: number, y: number, z: number, radius: number) {
    const antenna = new Parts()
    body.drum(iron, x, y - .127, z, radius * .35, .24)
    for (let i = 0; i < 12; i++) {
      const a = tau * i / 12
      antenna.block(i % 3 ? shell : paint, Math.sin(a) * radius * .655, radius * .16,
        Math.cos(a) * radius * .655, radius * .401, radius * .088, radius * .79, -.42, a)
    }
    antenna.drum(steel, 0, 0, 0, radius * .465, radius * .16)
    antenna.drum(iron, 0, radius * .37, 0, radius * .05, radius * .82)
    antenna.drum(brass, 0, radius * .82, 0, radius * .123, radius * .22)
    const pivot = new THREE.Group()
    pivot.position.set(x, y, z)
    pivot.name = 'scan'
    antenna.fit(pivot)
    pivot.children[0].rotation.x = .79
    root.add(pivot)
  }

  function base(size: number) {
    body.plate(iron, 0, .064, 0, size * .98, .128, size * .98)
    body.plate(sand, 0, .136, 0, size * .947, .039, size * .947)
    for (const s of sides) for (const t of sides) {
      body.block(korran ? rubber : ivory, s * size * .351, .162, t * size * .415,
        size * .165, .064, size * .073, 0, s * t * .37)
      body.block(paint, s * size * .349, .197, t * size * .415,
        size * .125, .029, size * .044, 0, s * t * .37)
    }
  }

  function flywheel(x: number, y: number, z: number, r: number) {
    const rotor = new Parts()
    for (let i = 0; i < 12; i++) {
      const a = i * tau / 12
      rotor.block(i % 3 ? steel : brass, r * Math.cos(a), r * Math.sin(a), 0,
        r * .19, r * .56, .111, 0, 0, a)
      if (i % 2 === 0)
        rotor.block(paint, r * .51 * Math.cos(a), r * .51 * Math.sin(a), 0,
          r * .91, r * .18, .076, 0, 0, a)
    }
    rotor.drum(brass, 0, 0, 0, r * .28, .17, 'z', 8)
    rotor.fit(root, 'fan', x, y, z)
  }

  function reservoir(x: number, y: number, z: number, r: number, length: number) {
    body.drum(shell, x, y, z, r, length, 'x', 14)
    for (const s of sides) {
      body.drum(paint, x + s * length * .35, y, z, r * 1.04, length * .19, 'x')
      body.drum(brass, x + s * length * .46, y, z, r * 1.055, .035, 'x')
      body.drum(steel, x + s * length * .5, y, z, r * .73, .052, 'x')
    }
    body.block(iron, x, y - r * .76, z, length * .79, r * .63, r * 1.76)
  }

  function ironworks() {
    switch (kind) {
      case 'gantry': {
        body.plate(rubber, 0, .247, 0, 1.634, .19, 1.56)
        for (const s of sides) {
          body.block(paint, s * .67, .83, -.14, .28, 1.34, .59, 0, 0, s * .13)
          body.block(steel, s * .43, .368, 0, .113, .08, 1.54)
          stack(s * .746, -.651, 1.035, .141)
          flywheel(s * .622, .798, .193, .224)
          lights.block(lamp, s * .716, 1.605, .171, .193, .094, .065)
        }
        body.plate(shell, 0, 1.503, -.143, 1.81, .262, .623)
        body.block(brass, 0, 1.515, .176, 1.64, .064, .035)
        insignia(body, 0, 1.65, -.146, .487)
        const hammer = new Parts()
        hammer.drum(steel, 0, .347, 0, .107, .72)
        hammer.plate(paint, 0, 0, 0, .558, .243, .511)
        hammer.block(brass, 0, -.114, 0, .436, .108, .42)
        hammer.fit(root, 'hammer', 0, .879, -.077)
        break
      }
      case 'hq':
        body.plate(iron, 0, .439, 0, 2.46, .589, 2.265)
        body.plate(shell, 0, .81, -.336, 2.22, .514, 1.452)
        body.plate(glass, 0, 1.137, -.364, 1.854, .224, 1.359)
        body.plate(paint, 0, 1.296, -.394, 2.007, .141, 1.511)
        insignia(body, 0, 1.394, -.393, 1.16)
        for (const s of sides) {
          stack(s * 1.098, -.919, 1.59, .243)
          stack(s * 1.134, -.386, 1.302, .168)
          body.plate(paint, s * .913, .771, .693, .684, .436, 1.11)
          flywheel(s * .925, .769, 1.253, .316)
          lights.block(lamp, s * .925, 1.004, .606, .418, .029, .128)
        }
        bay(1.109, .817, .639)
        break
      case 'wind':
        body.plate(shell, 0, .401, -.091, 1.635, .502, 1.214)
        reservoir(0, .742, -.491, .279, 1.473)
        for (const s of sides) {
          body.block(iron, s * .437, .743, .137, .207, 1.162, .292)
          body.drum(paint, s * .437, 1.166, .319, .194, .404, 'z')
          flywheel(s * .437, 1.166, .553, .399)
          lights.block(lamp, s * .437, .459, .524, .526, .076, .044)
        }
        break
      case 'vault':
        for (const s of sides) reservoir(0, .404, s * .207, .188, .79)
        body.block(brass, 0, .586, 0, .169, .051, .686)
        lights.block(lamp, 0, .624, 0, .107, .028, .18)
        break
      case 'refinery':
        body.plate(iron, 0, .378, 0, 1.698, .449, 1.485)
        for (const s of sides) {
          reservoir(-.226, .81, s * .321, .288, 1.113)
          stack(.591, -.235 + s * .343, 1.281 - s * .16, .203)
        }
        flywheel(.586, .599, .72, .269)
        bay(.738, .58, .382)
        break
      case 'barracks':
        for (const s of sides) {
          const x = s * .465
          body.plate(shell, x, .449, -.079, .846, .602, 1.581)
          body.block(paint, x, .731, -.079, .566, .138, 1.547)
          cooler(x, .819, -.462, .197)
          body.block(iron, x, .369, .733, .376, .417, .064)
          lights.block(lamp, x, .611, .729, .387, .055, .048)
          body.block(steel, x, .191, .827, .402, .056, .269, .257)
        }
        insignia(body, 0, .834, .167, .603)
        break
      case 'mast':
        body.plate(shell, 0, .324, 0, 1.569, .355, 1.343)
        for (const s of sides) {
          body.block(paint, s * .383, .978, 0, .207, 1.481, .314, 0, 0, s * .355)
          stack(s * .66, -.41, .881, .123)
          cooler(s * .412, .524, .39, .194)
        }
        dish(0, 1.592, 0, .488)
        body.drum(steel, 0, 1.862, 0, .034, .672)
        lights.drum(lamp, 0, 2.203, 0, .066, .101)
        break
      case 'barrier':
        for (const s of sides) {
          body.block(shell, s * .215, .336, 0, .218, .412, .816, 0, 0, s * .292)
          body.block(paint, s * .162, .54, 0, .218, .073, .8)
        }
        body.block(brass, 0, .544, 0, .558, .071, .141)
        break
      default: return false
    }
    return true
  }

  function building() {
    base(isBuilding(kind) ? siteSize(kind) : ['hq','depot','eastHQ','bunker'].includes(kind) ? 3 : 2)
    if ((industrial || kind === 'gantry') && ironworks()) return
    switch (kind) {
      case 'reclaimer': {
        body.plate(iron, 0, .397, .076, 1.719, .493, 1.452)
        body.plate(rubber, 0, .657, .193, 1.25, .054, 1.013)
        body.plate(shell, 0, .785, -.517, 1.528, .479, .428)
        body.block(paint, 0, 1.041, -.517, 1.512, .065, .309)
        insignia(body, 0, 1.085, -.517, .45)
        for (const s of sides) {
          stack(s * .64, -.595, 1.413, .158)
          body.block(paint, s * .661, .737, .189, .183, .524, 1.083, 0, 0, -s * .42)
          body.block(brass, s * .787, .971, .189, .192, .084, 1.13)
          body.block(shell, s * .337, .446, .802, .631, .278, .089)
          lights.block(lamp, s * .337, .467, .852, .465, .064, .018)
          const roller = new Parts()
          roller.drum(iron, 0, 0, 0, .19, 1.012, 'z')
          for (let i = -2; i <= 2; i++) {
            const z = i * .195 + s * .044
            roller.drum(steel, 0, 0, z, .235, .088, 'z', 8)
            roller.block(brass, 0, 0, z, .567, .128, .088, 0, 0, i * .74)
          }
          roller.fit(root, 'crusher', s * .263, .747, .183)
        }
        break
      }
      case 'motorPool':
        body.plate(iron, 0, .472, -.064, 1.685, .649, 1.462)
        body.plate(shell, 0, .867, -.064, 1.786, .168, 1.53)
        body.plate(paint, 0, .98, -.079, .854, .109, 1.519)
        insignia(body, 0, 1.05, .275, .668)
        for (const s of sides) {
          cooler(s * .23, 1.048, -.459, .183)
          body.block(rubber, s * .636, .971, -.075, .348, .08, 1.357)
          for (let i = -2; i <= 2; i++) {
            body.block(steel, s * .636, 1.015, -.075 + i * .262, .309, .082, .197, .29)
            detail.block(brass, s * .636, 1.072, -.075 + i * .262, .19, .026, .034)
          }
          body.block(paint, s * .842, .654, .526, .139, 1.016, .307)
          lights.block(lamp, s * .842, 1.18, .526, .107, .045, .197)
        }
        bay(.737, 1.155, .618)
        break
      case 'hangar': {
        body.plate(iron, 0, .39, 0, 1.69, .49, 1.48)
        body.plate(shell, 0, .65, 0, 1.78, .16, 1.61)
        body.block(rubber, 0, .74, 0, .68, .042, 1.58)
        const kite = new Parts()
        kite.plate(brass, 0, 0, 0, .15, .116, .74)
        kite.block(glass, 0, .054, .135, .117, .081, .219)
        for (const s of sides) {
          body.block(paint, s * .432, .743, 0, .142, .07, 1.57)
          for (let i = -2; i <= 2; i++)
            lights.block(lamp, s * .59, .74, i * .28, .06, .032, .146)
          vent(s * .737, .731, 0, .16, .72)
          kite.block(ivory, s * .32, 0, -.015, .782, .064, .31, 0, s * .56, s * .125)
          kite.block(paint, s * .387, .04, -.014, .655, .04, .115, 0, s * .56, s * .125)
          kite.block(trim, s * .632, .092, -.235, .048, .149, .205, -.3)
        }
        kite.fit(root, 'kite', 0, 1.34, 0)
        bay(.762, .97, .363)
        break
      }
      case 'lodge':
        body.drum(iron, 0, .327, 0, .78, .357, 'y', 10)
        body.drum(glass, 0, .567, 0, .75, .132, 'y', 10)
        body.drum(paint, 0, .678, 0, .945, .116, 'y', 10, .91)
        body.drum(ivory, 0, .904, 0, .863, .346, 'y', 10, .32)
        body.drum(brass, 0, 1.079, 0, .292, .074)
        for (let i = 0; i < 10; i++) {
          const a = tau * i / 10
          body.block(paint, Math.sin(a) * .56, .92, Math.cos(a) * .56, .08, .046, .692, .53, a)
          body.block(brass, Math.sin(a) * .783, .401, Math.cos(a) * .783, .069, .522, .08, 0, a)
        }
        lights.drum(lamp, 0, .558, 0, .76, .036, 'y', 10)
        cooler(0, 1.114, 0, .204)
        break
      case 'camp':
        body.plate(iron, 0, .364, 0, 1.685, .428, 1.515)
        body.plate(shell, 0, .695, -.094, 1.091, .449, 1.233)
        body.plate(paint, 0, .948, -.094, 1.146, .115, 1.285)
        for (const s of sides) {
          for (let i = -1; i <= 1; i++)
            body.block(shell, s * .744, .529, i * .478, .291, .65, .421, 0, 0, s * .24)
          body.block(paint, s * .744, .605, 0, .278, .145, 1.429)
          lights.block(lamp, s * .235, .771, .533, .376, .067, .037)
        }
        insignia(body, 0, 1.022, .279, .608)
        dish(0, 1.242, -.281, .394)
        break
      case 'valve': {
        body.drum(iron, 0, .444, 0, .327, 1.775, 'x')
        body.drum(shell, 0, .561, 0, .55, .82, 'y', 8, .74)
        body.drum(paint, 0, .924, 0, .471, .117, 'y', 8)
        body.drum(steel, 0, 1.076, 0, .113, .29)
        const wheel = new Parts()
        wheel.drum(brass, 0, 0, 0, .16, .152)
        for (let i = 0; i < 12; i++) {
          const a = tau * i / 12
          wheel.block(brass, Math.sin(a) * .59, 0, Math.cos(a) * .59, .352, .108, .104, 0, a)
          if (i % 3 === 0) wheel.block(iron, Math.sin(a) * .3, 0, Math.cos(a) * .3, .092, .09, .598, 0, a)
        }
        wheel.fit(root, 'handwheel', 0, 1.205, 0)
        for (const s of sides) {
          body.drum(paint, s * .736, .444, 0, .392, .168, 'x')
          lights.block(lamp, s * .736, .454, .39, .134, .064, .028)
        }
        break
      }
      case 'works': {
        const gate = new Parts()
        body.block(glass, 0, .178, 0, .824, .049, 1.844)
        for (const s of sides) {
          tank(s * .632, -.433, .978, .281)
          body.plate(shell, s * .636, .511, .374, .482, .74, .849)
          body.block(iron, s * .449, .815, .362, .113, 1.31, .152)
          body.drum(brass, s * .245, 1.014, .362, .042, .842)
          lights.block(lamp, s * .634, .644, .802, .28, .068, .033)
          vent(s * .665, .883, .372, .211, .515)
        }
        body.block(paint, 0, 1.433, .362, 1.252, .168, .246)
        for (let i = 0; i < 4; i++)
          gate.block(i ? steel : brass, 0, .157 * i, 0, .811, .142, .13)
        gate.fit(root, 'sluice', 0, .291, .362)
        break
      }
      case 'link':
        body.plate(iron, 0, .332, 0, 1.749, .36, 1.167)
        body.block(brass, 0, .754, 0, 1.116, .16, .194)
        for (const s of sides) {
          body.drum(shell, s * .473, .767, 0, .36, .94, 'y', 8, .61)
          body.drum(paint, s * .473, 1.153, 0, .296, .175, 'y', 8)
          lights.drum(lamp, s * .473, .896, 0, .304, .07, 'y', 8)
          dish(s * .473, 1.454, 0, .292)
        }
        break
      case 'radio':
        body.plate(shell, 0, .39, 0, 1.45, .48, 1.29)
        body.plate(paint, 0, .649, 0, 1.571, .105, 1.392)
        for (const s of sides) {
          body.block(iron, s * .226, 1.28, 0, .084, 1.264, .102, 0, 0, s * .242)
          body.block(brass, s * .323, 1.659, 0, .047, .623, .055)
          lights.block(lamp, s * .323, 1.986, 0, .081, .09, .081)
          vent(s * .529, .707, 0, .22, .75)
        }
        for (let i = 0; i < 4; i++) body.block(i === 2 ? paint : steel, 0, .91 + i * .274, 0, 1.18 - i * .15, .078, .124)
        break
      case 'bunker':
        body.plate(iron, 0, .426, 0, 2.712, .551, 2.672)
        body.plate(glass, 0, .789, 0, 2.428, .211, 2.41)
        body.plate(shell, 0, 1.013, 0, 2.67, .287, 2.614)
        for (const s of sides) {
          for (let i = -1; i <= 1; i++) {
            body.block(paint, s * 1.151, .72, i * .745, .32, 1.201, .452, 0, 0, s * .214)
            lights.block(lamp, i * .528, .801, s * 1.21, .391, .051, .031)
          }
          cooler(s * .647, 1.159, -.608, .237)
          vent(s * .646, 1.16, .54, .418, .772)
        }
        body.plate(paint, 0, 1.239, 0, .813, .212, 1.994)
        insignia(body, 0, 1.36, 0, .736)
        break
      case 'eastHQ':
        body.plate(iron, 0, .434, 0, 2.652, .574, 2.49)
        body.plate(shell, 0, .807, 0, 2.521, .264, 2.337)
        for (const s of sides) {
          body.plate(paint, s * .906, 1.077, -.205, .638, .395, 1.74)
          body.plate(ivory, s * .906, 1.296, -.205, .524, .087, 1.592)
          cooler(s * .906, 1.346, .232, .212)
          vent(s * .906, 1.344, -.539, .316, .65)
        }
        body.drum(shell, 0, 1.212, -.364, .65, .662, 'y', 8, .79)
        body.drum(glass, 0, 1.605, -.364, .616, .198, 'y', 8)
        lights.drum(lamp, 0, 1.612, -.364, .626, .052, 'y', 8)
        body.drum(paint, 0, 1.771, -.364, .716, .166, 'y', 8, .78)
        dish(0, 2.074, -.364, .493)
        insignia(body, 0, .966, .701, .862)
        bay(1.241, 1.014, .56)
        break
      case 'bay': {
        body.plate(iron, 0, .189, 0, 1.53, .091, 1.73)
        body.block(rubber, 0, .238, 0, .386, .022, 1.563)
        for (const s of sides) {
          body.block(steel, s * .306, .254, 0, .251, .056, 1.576)
          body.block(ivory, s * .203, .288, 0, .061, .043, 1.591)
          for (let i = -3; i <= 3; i++)
            detail.block(brass, s * .306, .288, i * .209, .183, .02, .051, 0, s * .47)
          body.plate(shell, s * .677, .406, 0, .385, .537, 1.448)
          body.block(paint, s * .677, .835, -.278, .234, .694, .289)
          vent(s * .677, .684, .304, .242, .47)
          lights.block(lamp, s * .677, .528, .731, .212, .068, .024)
        }
        body.block(iron, 0, 1.21, -.278, 1.644, .147, .221)
        const hoist = new Parts()
        hoist.plate(brass, 0, 0, 0, .398, .221, .342)
        hoist.drum(steel, 0, -.183, 0, .065, .288)
        hoist.drum(iron, 0, -.344, 0, .125, .111, 'y', 8, .62)
        hoist.fit(root, 'hoist', 0, 1.21, -.278)
        break
      }
      case 'yard':
        body.block(iron, -.742, .965, .265, .179, 1.297, .204)
        body.block(brass, -.137, 1.567, .265, 1.519, .138, .176)
        body.block(iron, -.45, 1.354, .265, .702, .083, .088, 0, 0, .547)
        body.drum(rubber, .41, 1.284, .265, .028, .513, 'y', 6)
        body.block(brass, .41, 1.023, .265, .184, .123, .142)
        for (const s of sides) {
          for (let i = -1; i <= 1; i++) {
            const x = s * .558, z = i * .504, h = i === -s ? .39 : .747
            body.block(iron, x, .155 + h / 2, z, .594, h, .473)
            body.block(i ? paint : brass, x, .164 + h / 2, z, .61, h * .79, .487)
            for (let j = -2; j <= 2; j++)
              detail.block(steel, x + j * .105, .166 + h, z, .065, .025, .422)
          }
        }
        body.block(shell, 0, .579, -.591, .671, .847, .598)
        body.plate(glass, 0, 1.036, -.591, .712, .213, .639)
        body.plate(paint, 0, 1.166, -.591, .76, .087, .676)
        insignia(body, 0, 1.226, -.591, .428)
        bay(-.277, .389, .515)
        break
      case 'shelter':
        body.drum(iron, 0, .307, 0, .855, .316, 'y', 12)
        body.drum(shell, 0, .611, 0, .864, .371, 'y', 12, .732)
        body.drum(paint, 0, .861, 0, .648, .155, 'y', 12, .616)
        cooler(0, .966, 0, .283)
        body.drum(ivory, 0, .799, 0, .678, .066, 'y', 12, .946)
        for (let i = 1; i < 12; i++) {
          const a = tau * i / 12
          body.block(iron, Math.sin(a) * .751, .612, Math.cos(a) * .751, .071, .457, .067, -.56, a)
          lights.block(ivory, Math.sin(a) * .852, .384, Math.cos(a) * .852, .149, .05, .034, 0, a)
        }
        body.block(iron, 0, .414, .767, .412, .558, .258)
        body.block(brass, 0, .681, .798, .578, .072, .295)
        lights.block(lamp, 0, .578, .901, .266, .043, .014)
        break
      case 'workshop':
        body.plate(shell, -.163, .443, .026, 1.318, .633, 1.44)
        for (let i = -1; i <= 1; i++) {
          const z = .028 + i * .467
          body.block(glass, -.164, .791, z + .168, 1.13, .187, .06)
          body.block(paint, -.164, .826, z, 1.309, .087, .472, -.436)
        }
        stack(.654, -.473, 1.365, .189)
        stack(.654, -.027, 1.059, .162)
        body.block(brass, -.162, .913, .689, 1.347, .079, .082)
        cooler(-.609, .932, -.348, .152)
        bay(.741, .588, .414)
        break
      case 'pump': {
        tank(-.457, -.354, .924, .372)
        body.drum(brass, .201, .355, -.354, .091, .774, 'x')
        body.drum(steel, .573, .363, .062, .104, .857, 'z')
        body.drum(iron, .573, .533, .478, .184, .761)
        for (const s of sides)
          body.block(paint, s * .244, .579, .478, .13, 1.06, .175, 0, 0, s * .489)
        body.drum(brass, 0, 1.064, .478, .15, .25, 'z')
        const beam = new Parts()
        beam.block(steel, 0, 0, 0, 1.462, .125, .178)
        beam.block(brass, 0, .072, 0, 1.287, .046, .158)
        beam.plate(iron, -.63, 0, 0, .283, .345, .344)
        beam.block(brass, .573, -.18, 0, .076, .475, .077)
        beam.fit(root, 'beam', 0, 1.064, .478)
        break
      }
      case 'manifest':
        body.plate(iron, 0, .378, 0, 1.514, .467, 1.492)
        body.plate(paint, 0, .633, 0, 1.584, .106, 1.53)
        for (let i = -1; i <= 1; i++) {
          const x = i * .42
          body.plate(shell, x, .947, -.247, .395, .625, .744)
          body.block(paint, x, 1.271, -.564, .362, .054, .106)
          body.block(glass, x, 1.001, .129, .326, .41, .035)
          for (let j = -2; j <= 2; j++)
            lights.block(j === 2 ? brass : lamp, x, 1 + j * .072, .152, .229, .029, .018)
          vent(x, 1.267, -.247, .257, .502)
        }
        dish(-.466, .902, .433, .243)
        insignia(body, .316, .705, .442, .508)
        break
      case 'barrier':
        body.plate(iron, 0, .289, 0, .926, .31, .812)
        for (const s of sides) {
          body.plate(shell, 0, .383, s * .224, .943, .438, .282)
          body.block(paint, 0, .606, s * .224, .522, .022, .25)
          body.block(iron, s * .316, .539, 0, .106, .189, .816)
          for (const t of sides) body.drum(brass, s * .316, .64, t * .22, .046, .029, 'y', 6)
        }
        insignia(body, 0, .626, .224, .296)
        break
      case 'turret': {
        body.drum(iron, 0, .226, 0, .456, .224, 'y', 8, .83)
        body.drum(shell, 0, .361, 0, .399, .152, 'y', 8, .87)
        body.drum(rubber, 0, .466, 0, .28, .094)
        const swivel = new THREE.Group(), crown = new Parts()
        swivel.name = 'aim'
        crown.plate(paint, -.044, .613, 0, .618, .253, .536)
        crown.plate(shell, -.104, .76, 0, .361, .079, .36)
        crown.drum(iron, -.134, .806, 0, .126, .041)
        insignia(crown, -.134, .834, 0, .192)
        crown.block(glass, .132, .731, 0, .106, .093, .184)
        fairings(crown, -.028, .708, .294, .493)
        for (const s of sides) crown.block(iron, .014, .645, s * .251, .398, .121, .09)
        crown.fit(swivel)
        weapon(swivel, .62, .64, .044, true)
        lights.block(lamp, .093, .754, 0, .047, .046, .145)
        lights.fit(swivel, 'lights')
        root.add(swivel)
        break
      }
      case 'vault':
        tank(0, 0, .796, .405)
        body.drum(paint, 0, .824, 0, .421, .059, 'y', 16, .945)
        for (let i = -1; i <= 1; i++) detail.block(iron, 0, .52 + i * .071, .439, .133, .014, .017)
        lights.block(spice, 0, .52, .421, .11, .261, .027)
        break
      case 'wind':
        body.plate(paint, 0, .327, .463, 1.262, .384, .498)
        vent(0, .53, .516, .345, .301)
        for (const s of sides) {
          const x = s * .445, z = s * .161
          body.drum(iron, x, .346, z, .379, .43, 'y', 8, .83)
          body.drum(shell, x, .846, z, .294, .889, 'y', 8, .448)
          body.drum(paint, x, .696, z, .272, .14, 'y', 8)
          body.drum(iron, x, 1.316, z, .426, .343, 'z', 20)
          body.drum(paint, x, 1.316, z + .155, .439, .086, 'z', 20)
          body.drum(ivory, x, 1.316, z + .063, .437, .084, 'z', 20)
          body.drum(rubber, x, 1.316, z + .2, .392, .021, 'z', 20)
          for (let i = 0; i < 8; i++) {
            const a = tau * i / 8
            detail.block(brass, x + .415 * Math.cos(a), 1.316 + .415 * Math.sin(a), z + .202,
              .042, .061, .022, 0, 0, a)
          }
          const fan = new Parts()
          for (let i = 0; i < 8; i++) {
            const a = tau * i / 8
            fan.block(i % 2 ? steel : ivory, .228 * Math.cos(a), .228 * Math.sin(a), 0, .293, .091, .042, .39, 0, a + .24)
          }
          fan.drum(brass, 0, 0, 0, .103, .123, 'z', 10, .66)
          fan.fit(root, 'fan', x, 1.316, z + .253)
          lights.block(lamp, x, .388, .717, .207, .047, .02)
        }
        break
      case 'relay':
      case 'mast': {
        const relay = kind === 'relay'
        body.plate(iron, 0, .304, 0, 1.62, .344, 1.55)
        body.plate(shell, 0, .502, 0, 1.534, .316, 1.471)
        body.plate(paint, 0, .653, 0, 1.563, .087, 1.493)
        vent(.499, .705, -.28, .278, .48)
        insignia(body, .419, .711, .433, .432)
        for (const s of sides) {
          detail.block(brass, s * .406, 1.05, 0, .028, .811, .036, 0, 0, s * .47)
          body.block(glass, s * .34, .538, .737, .495, .083, .028)
          lights.block(lamp, s * .34, .548, .753, .326, .02, .022)
          for (const t of sides) {
            body.block(iron, s * .215, 1.049, t * .215, .073, .91, .073)
            body.block(steel, 0, 1.05, t * .215, .047, .868, .052, 0, 0, s * .51)
          }
        }
        body.plate(paint, 0, 1.471, 0, .653, .093, .653)
        if (relay) {
          for (const s of sides) body.block(rubber, s * .554, .791, 0, .132, .225, 1.091)
          dish(0, 1.794, 0, .703)
        } else {
          for (const s of sides) body.block(ivory, s * .369, 1.427, 0, .103, .144, .726)
          body.drum(iron, 0, 1.833, 0, .074, .722, 'y', 8, .45)
          for (const s of sides) {
            body.block(shell, s * .209, 1.775, 0, .113, .49, .162, 0, 0, s * .11)
            body.block(paint, s * .209, 1.79, 0, .13, .127, .184)
          }
          lights.drum(spice, 0, 2.203, 0, .053, .074)
          dish(-.491, .924, .327, .31)
        }
        break
      }
      case 'refinery':
        body.plate(iron, 0, .412, .263, 1.648, .52, 1.055)
        body.plate(paint, 0, .713, .263, 1.703, .134, 1.133)
        tank(-.453, -.407, 1.08, .389)
        tank(-.506, .331, .925, .303)
        body.drum(steel, -.028, 1.012, -.332, .052, .757, 'x', 8)
        body.drum(steel, .336, .95, -.332, .057, .181, 'y', 8)
        for (const s of sides) {
          const x = .508 + s * .172
          body.block(korran ? rubber : ivory, x, .791, .093, .235, .054, .884)
          for (let i = -1; i <= 1; i++) detail.drum(iron, x, .88, i * .274, .079, .036, 'z', 8)
          stack(x, -.534, 1.394 + s * .144, .158)
          body.drum(brass, x, .88, -.038, .065, .915, 'z')
          body.drum(brass, x, .804, .422, .065, .271)
        }
        bay(.799, .864, .43)
        break
      case 'barracks':
        body.plate(iron, 0, .368, 0, 1.664, .447, 1.458)
        for (const s of sides) {
          body.drum(shell, s * .423, .493, -.066, .416, 1.405, 'z', 12)
          for (let i = -2; i <= 2; i++)
            body.drum(i === 0 ? paint : iron, s * .423, .493, i * .278, .429, i === 0 ? .266 : .059, 'z')
          body.block(paint, s * .621, .496, .729, .238, .338, .077)
          body.block(paint, s * .423, .891, .242, .178, .058, .679)
          vent(s * .423, .903, -.341, .259, .213)
          detail.block(glass, s * .621, .547, .774, .175, .122, .027)
          detail.block(brass, s * .621, .547, .79, .018, .124, .018)
          detail.block(shell, s * .621, .636, .792, .253, .037, .138)
        }
        body.block(iron, 0, .72, .693, .792, .087, .289)
        insignia(body, 0, .778, .689, .379)
        bay(.763, .594, .39)
        break
      case 'light':
      case 'heavy': {
        const heavy = kind === 'heavy', top = heavy ? 1.016 : .763
        body.plate(shell, 0, top / 2, .097, 1.626, top, 1.425)
        body.plate(iron, 0, top, .097, 1.697, .109, 1.493)
        if (heavy) {
          for (let i = -1; i <= 1; i++) {
            const z = .101 + i * .386
            body.block(glass, 0, top + .164, z + .156, 1.151, .236, .062)
            body.block(i ? shell : paint, 0, top + .186, z, 1.21, .086, .413, -.553)
            body.block(steel, 0, top + .3, z + .165, 1.24, .064, .071)
          }
        } else {
          body.block(glass, 0, top + .062, .173, 1.107, .034, .934)
          for (const s of sides) {
            body.block(ivory, s * .412, top + .102, .16, .279, .087, .999, 0, s * .188)
            body.block(paint, s * .412, top + .154, .16, .133, .035, .979, 0, s * .188)
          }
        }
        for (const s of sides) {
          body.block(paint, s * .751, top * .643, .103, .184, top * .866, 1.307)
          for (let i = -1; i <= 1; i++)
            detail.block(iron, s * .751, top + .097, .082 + i * .498, .167, .087, .046)
          detail.block(brass, s * .751, top + .15, .08, .052, .037, 1.17)
          detail.block(steel, s * .659, top + .132, .692, .077, .264, .075)
          if (heavy) stack(s * .613, -.743, 1.49, .169)
        }
        detail.block(iron, 0, top + .261, .692, 1.406, .083, .092)
        detail.block(brass, -.225, top + .248, .692, .226, .144, .138)
        cooler(0, top + .127, -.467, .168)
        if (!heavy) {
          const kit = new Parts()
          for (const s of sides) kit.drum(brass, s * .334, 1.015, .078, .094, 1.067, 'z')
          kit.fit(root, 'upgrade')
        }
        bay(.807, heavy ? 1.09 : .836, top - .291)
        break
      }
      case 'hq':
      case 'depot': {
        const command = kind === 'hq'
        body.plate(iron, 0, .416, 0, 2.663, .546, 2.381)
        body.plate(shell, 0, .719, -.058, 2.578, .379, 2.32)
        body.plate(paint, 0, .914, -.058, 2.63, .123, 2.365)
        for (const s of sides) {
          body.plate(shell, s * .964, .598, .676, .545, .881, 1.099)
          body.plate(paint, s * .964, 1.054, .676, .552, .115, 1.099)
          if (command) {
            body.block(ivory, s * 1.205, 1.086, .51, .144, .151, 1.251, 0, s * .234)
            body.block(trim, s * 1.205, 1.166, .51, .066, .031, 1.13, 0, s * .234)
          } else {
            for (const t of sides) {
              body.block(rubber, s * 1.223, 1.048, .636 + t * .316, .159, .31, .504)
              body.block(paint, s * 1.223, 1.201, .636 + t * .316, .172, .055, .348)
            }
          }
          for (let i = -2; i <= 2; i++) body.block(iron, s * .965, 1.12, .677 + i * .116, .312, .04, .062)
          if (!command) tank(s * .81, -.682, 1.261, .434)
        }
        if (command) {
          body.plate(shell, 0, 1.102, -.247, 1.718, .418, 1.428)
          body.plate(glass, 0, 1.36, -.247, 1.789, .205, 1.48)
          body.plate(paint, 0, 1.511, -.247, 1.957, .151, 1.6)
          body.plate(shell, 0, 1.612, -.247, 1.486, .087, 1.125)
          for (let i = -2; i <= 2; i++) lights.block(lamp, i * .249, 1.365, .495, .198, .056, .022)
          dish(-.299, 1.852, -.24, .415)
          stack(.532, -.534, 1.994, .095)
          insignia(body, .377, 1.674, .024, .482)
          for (const s of sides) {
            cooler(s * 1.059, 1.008, -.51, .194)
            detail.block(brass, s * .566, 1.397, .513, .046, .194, .042)
            detail.block(steel, s * .937, 1.026, -.923, .24, .056, .166)
          }
        } else {
          for (let i = -1; i <= 1; i++) {
            body.plate(steel, i * .394, 1.083, .371, .348, .261, .906)
            for (const s of sides) detail.block(iron, i * .394, 1.216, .371 + s * .278, .352, .037, .051)
          }
          insignia(body, 0, 1.226, .371, .314)
          stack(0, -.852, 1.808, .228)
        }
        bay(1.207, 1.034, .612)
        break
      }
    }
  }

  if (kind === 'rifle' || kind === 'rocket' || kind === 'engineer') squad()
  else if (kind === 'forge' || kind === 'wagon') mobilePlant()
  else if (kind === 'sled') breachSled()
  else if (industrial && kind === 'crawler') hauler()
  else if (kind === 'guard' || kind === 'lancer' || kind === 'raider' || kind === 'crawler' ||
           kind === 'rover' || kind === 'truck' || kind === 'carrier' || kind === 'escortRig') vehicle()
  else building()
  body.fit(root)
  detail.fit(root, 'fine')
  lights.fit(root, 'lights')
  busy.fit(root, 'busy')
  return root
}

export function wreckModel() {
  const scrap = new Parts(), group = new THREE.Group()
  scrap.plate(rubber, 0, .059, 0, .656, .102, .436)
  scrap.block(iron, -.026, .116, -.082, .528, .109, .312, -.247, .13, .207)
  scrap.block(0xa7512d, .044, .204, -.103, .387, .036, .195, -.247, .13, .207)
  scrap.block(steel, -.149, .146, .168, .348, .066, .142, .51, -.564, -.35)
  scrap.drum(rubber, .237, .146, .166, .128, .104, 'z', 9)
  scrap.drum(brass, .237, .146, .166, .071, .111, 'z', 8)
  scrap.drum(iron, -.282, .063, .297, .099, .091, 'y', 9)
  scrap.fit(group)
  return group
}

export function model(kind: Kind, paint: Faction | boolean, movingForge = true): THREE.Group {
  const faction = typeof paint === 'boolean' ? paint ? 'korran' : 'veyra' : paint
  const industrial = faction === 'korran' && movingForge
  const key = `${kind}:${faction}:${industrial}`
  if (!templates.has(key)) templates.set(key, assemble(kind, faction, industrial))
  const group = templates.get(key)!.clone()
  if (kind === 'forge' || kind === 'wagon') unfold(group, kind, 1, 0)
  group.traverse(part => {
    if (part.name === 'busy' || part.name === 'cargo' || part.name === 'upgrade') part.visible = false
  })
  return group
}

export function heading(angle: number) {
  // Simulation aim uses the legacy non-square tile aspect.
  return Math.atan2(Math.sin(angle) * width, Math.cos(angle) * height)
}

export function extension(u: Entity, reducedMotion: boolean) {
  if (!u.transition || reducedMotion) return u.packed ? 0 : 1
  const left = THREE.MathUtils.smoothstep(u.transition.ticks, 0, 80)
  return u.transition.toPacked ? left : 1 - left
}

// Use a single articulated template so a reused vehicle cannot retain a stale form.
function unfold(group: THREE.Group, kind: Kind, open: number, swivel: number) {
  group.scale.setScalar(kind === 'forge' ? 1 + .75 * open : 1)
  for (const part of group.children) {
    if (part.name === 'outrigger') {
      part.position.y = .118 * (1 - open)
      part.position.z = Math.sign(part.position.z) * (.094 + open * (kind === 'forge' ? .149 : .123))
    } else if (part.name === 'ramp') part.rotation.z = 1.27 - open * 2.07
    else if (part.name === 'mount') {
      part.position.y = .412 + .209 * open
      part.rotation.y = swivel * open
      part.scale.x = .794 + .206 * open
      const gun = part.getObjectByName('gun')!
      gun.scale.x = .165 + .835 * open
      gun.visible = open > 0
    }
  }
}

// Measure travel on the entity rather than the pooled model. Turning in place
// must not spin wheels, and a new unit must not inherit another's stride.
const odometers = new WeakMap<Entity, { x: number, z: number, distance: number }>()
function travel(u: Entity) {
  const x = u.cx, z = u.cy
  let meter = odometers.get(u)
  if (!meter) {
    meter = { x, z, distance: 0 }
    odometers.set(u, meter)
  }
  meter.distance += Math.hypot(x - meter.x, z - meter.z)
  meter.x = x
  meter.z = z
  return meter.distance
}

export function animateModel(group: THREE.Group, u: Entity, time: number, fine = true, reducedMotion = false): void {
  const online = u.powered && u.operational
  const producing = online && !!u.job
  const moving = u.progress > 0 && !reducedMotion
  const distance = u.mobile && !reducedMotion ? travel(u) : 0
  const mining = u.harvestActivity === 'drill'
  const yaw = mining && u.field !== undefined && u.field !== u.p
    ? -Math.atan2(u.grid.y(u.field) - u.grid.y(u.p), u.grid.x(u.field) - u.grid.x(u.p))
    : -heading(u.angle)
  const health = u.hp / u.max
  const skin = u.hit > 0 ? impact : health < .3 ? wrecked : health < .62 ? scarred : !u.powered && !u.packed ? offline : normal
  const reload = u.weapon === 'burst' && u.barrel ? .15 : u.weapon ? vehicles[u.weapon].cooldown : 0
  const recoil = u.cooldown > 0 && reload && !reducedMotion ? THREE.MathUtils.clamp(1 - (reload - u.cooldown) / .22, 0, 1) : 0
  const phase = distance * tau * 2
  group.rotation.y = u.mobile ? yaw : 0
  if (u.convertible) {
    const open = extension(u, reducedMotion)
    const facing = u.transition && !u.transition.toPacked ? u.transition.angle : u.facing
    const base = u.kind === 'wagon' ? -heading(facing) : 0
    const delta = Math.atan2(Math.sin(yaw - base), Math.cos(yaw - base))
    group.rotation.y = base + delta * (1 - open)
    unfold(group, u.kind, open, u.transition && !u.transition.toPacked ? 0 : delta)
  }
  group.scale.y = group.scale.x * (u.job?.construction ? .08 + .92 * u.job.progress : u.covered ? .77 : 1)
  group.traverse(part => {
    if (part.name.startsWith('fine')) part.visible = fine
    if (part instanceof THREE.Mesh && part.material !== lit) part.material = skin
    switch (part.name) {
      case 'lights': part.visible = online; break
      case 'busy': part.visible = producing && (reducedMotion || time % .56 < .4); break
      case 'upgrade': part.visible = u.upgraded; break
      case 'aim': part.rotation.y = yaw; break
      case 'spade': part.rotation.z = u.brace ? .95 * (reducedMotion ? 1 : Math.min(1, u.brace * 2)) : 0; break
      case 'hammer': part.position.y = online && !reducedMotion ? .879 - .276 * Math.sin(time * 3) ** 8 : .879; break
      case 'trailer': {
        const direction = moving && u.next !== undefined
          ? Math.atan2(u.grid.y(u.next) - u.grid.y(u.p), u.grid.x(u.next) - u.grid.x(u.p)) : -yaw
        part.rotation.y = -.28 * Math.sin(direction + yaw)
        part.rotation.z = moving ? .052 * Math.sin(phase) : 0
        break
      }
      case 'scan': part.rotation.y = online && !reducedMotion ? time * .79 : 0; break
      case 'crusher': part.rotation.z = online && !reducedMotion ? Math.sign(part.position.x) * time * 2.4 : 0; break
      case 'kite': {
        const flight = online && !reducedMotion
        part.position.set(flight ? .124 * Math.sin(time) : 0, flight ? 1.252 + .088 * Math.sin(time * 2) : .858, 0)
        part.rotation.z = flight ? .14 * Math.cos(time) : 0
        break
      }
      case 'handwheel': part.rotation.y = online && !reducedMotion ? .54 * Math.sin(time * .83) : 0; break
      case 'sluice': part.position.y = .291 + (online && !reducedMotion ? .226 * (1 + Math.sin(time)) : 0); break
      case 'hoist': part.position.x = online && !reducedMotion ? .416 * Math.sin(time * 1.4) : 0; break
      case 'beam': part.rotation.z = online && !reducedMotion ? .186 * Math.sin(time * 2.4) : 0; break
      case 'tablet': part.rotation.z = -.52 + (moving || reducedMotion ? 0 : .13 * Math.sin(time * 2)); break
      case 'fan': part.rotation.z = online && !reducedMotion ? -time * 4.1 + part.position.x : 0; break
      case 'fineCooler': part.rotation.y = online && !reducedMotion ? time * (producing ? 6 : 2) : 0; break
      case 'fineAxle': part.rotation.z = -distance / .137; break
      case 'treads': part.position.x = (distance + .041) % .082 - .041; break
      case 'cargo': {
        const drained = u.harvestActivity === 'unload' ? THREE.MathUtils.clamp((u.work - .16) / .68, 0, 1) : 0
        part.visible = u.cargo > 0 && drained < 1
        part.scale.y = (.13 + .87 * u.cargo / capacity) * (1 - drained)
        break
      }
      case 'drill':
        part.position.y = mining ? .128 : .16
        part.rotation.z = mining && !reducedMotion ? -time * 12 : 0
        break
      case 'shutter': part.scale.y = producing ? 1 - .92 * Math.min(1, u.job!.progress * 2) : 1; break
      case 'gun': part.position.x = -(u.infantry ? .036 : .095) * recoil; break
      case 'left': part.position.x = u.barrel === 1 ? -.072 * recoil : 0; break
      case 'right': part.position.x = u.barrel === 0 ? -.072 * recoil : 0; break
      case 'torso':
        part.position.y = moving ? .016 * Math.abs(Math.sin(phase)) : 0
        part.rotation.z = moving ? -.063 : 0
        break
      case 'stepA':
      case 'stepB': {
        const side = part.name === 'stepA' ? 1 : -1
        const row = part.position.z - side * .05
        part.rotation.z = moving ? side * .6 * Math.sin(phase + row * 8) : 0
        break
      }
    }
  })
}
