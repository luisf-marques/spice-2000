import type { MissionEvent } from '../sim/mission'
import type { Weapon } from '../data/rules'

const rate = 22050
const sin = (cycles: number) => Math.sin(2 * Math.PI * cycles)
const noise = () => Math.random() * 2 - 1
// Body resonance and delay until the latch settles.
const switches = {
  select: [330,0], group: [290,.035], cancel: [145,0], reject: [94,.11],
  move: [205,.04], escort: [190,.05], attack: [125,.06], harvest: [165,.04],
  site: [170,.055], infantryOrder: [415,.07],
  pause: [128,.045], resume: [210,.035]
}
const releases = {training: .21, ready: .43, replacement: .55, empty: .32}
const impacts = {deploy: 62, restart: 74, quota: 91, won: 82, lost: 43}
export type Cue = MissionEvent | keyof typeof switches | keyof typeof releases |
  keyof typeof impacts | 'delivery' | 'rumble' | 'foldGun' | 'unfoldGun'
export type Loop = 'guard' | 'raider' | 'rover' | 'crawler' | 'drill' | 'unload' | 'wind' | 'construction' | 'assembly'
type Sound = Cue | Loop
const engines = { guard: 83, raider: 62, rover: 36, crawler: 45 }
// Initial pitch, final pitch, decay length and noise blend.
const bursts = {
  charge: [85,210,.55,.42], crush: [140,38,.36,.81],
  casualty: [210,70,.2,.85],
  breach: [167,31,1.65,.76],
  foundation: [136,42,.52,.67],
  wreck: [128,33,.65,.72], collapse: [90,24,1.2,.83], built: [265,60,.42,.45], loaded: [490,120,.16,.41]
}

const reports = {
  rifle:  { hz:176, length:.36, crack:1.12, body:.42, action:.043 },
  guard:  { hz:125, length:.43, crack:.98, body:.61, action:.061 },
  raider: { hz:110, length:.46, crack:.87, body:.67, action:.073 },
  burst:  { hz:156, length:.22, crack:1.08, body:.54, action:.032 },
  shield: { hz:98,  length:.38, crack:.46, body:.96, action:.065 },
  arc:    { hz:69,  length:.69, crack:1.15, body:.86, action:.117 },
  bolt:   { hz:47,  length:.95, crack:.91, body:1.15, action:.17 },
  lancer: { hz:91,  length:.53, crack:1.02, body:.78, action:.086 },
  carrier: { hz:72, length:.6, crack:.87, body:1, action:.1 },
  turret: { hz:78,  length:.63, crack:.87, body:.92, action:.092 },
  rover:  { hz:56,  length:.88, crack:.75, body:1.1, action:.133 },
  rocket: { hz:85,  length:.74, crack:.34, body:.52, action:.026 },
  impact: { hz:139, length:.32, crack:.66, body:.45, action:.019 },
  miss:   { hz:105, length:.25, crack:.15, body:.24, action:.012 }
} satisfies Record<Weapon|'impact'|'miss',Record<string,number>>
export type Report = keyof typeof reports

export function combatReport(cue: Sound, weapon?: Weapon): Report | undefined {
  switch (cue) {
    case 'impact': case 'miss': return cue
    case 'rifleFire': return 'rifle'
    case 'rocketFire': return 'rocket'
    case 'siege': return weapon ?? 'rover'
    case 'fire': return weapon ?? 'guard'
    case 'enemyFire': return weapon ?? 'raider'
  }
}

export function renderReport(ctx: BaseAudioContext, name: Report) {
  const {hz,length,crack,body,action} = reports[name]
  const rate = ctx.sampleRate
  const buffer = ctx.createBuffer(1,Math.round(length*rate),rate)
  const data = buffer.getChannelData(0)
  const resonance = hz*(1+noise()*.075)
  const latch = action*(1+noise()*.15)
  const echo = Math.round(rate*(.096+noise()*.018))
  const band = (hz:number) => 1-Math.exp(-2*Math.PI*hz/rate)
  const bass = band(resonance*1.8), mid = band(1150), high = band(6700)
  let pressure = 0, grit = 0, air = 0, reflection = 0
  for (let i=0;i<data.length;i++) {
    const t = i/rate, a = t-latch
    const n = noise()
    air += high*(n-air)
    grit += mid*(air-grit)
    pressure += bass*(grit-pressure)
    const snap = crack*(air-grit)*Math.exp(-t*145)
    const slam = body*(.55*sin(resonance*t)*Math.exp(-t*82)+pressure*4)*Math.exp(-t*12/length)
    let tail = (grit-pressure)*.65*Math.exp(-t*7/length)
    if (name==='bolt') tail += .32*sin(145*t+54*(1-Math.exp(-13*t)))*Math.exp(-t*11)
    if (name==='rocket') {
      tail += (grit*1.2+air*.14)*(1-Math.exp(-t*58))*Math.exp(-t*5)
    } else if (name==='miss') {
      tail = grit*.62*Math.exp(-t*23)
    } else if (a>0) {
      // Brief, inharmonic metal resonance, followed by the bolt returning.
      const ring = sin(913*a)+.5*sin(1679*a)
      tail += (.15*ring+.36*air)*Math.exp(-a*(name==='impact' ? 65 : 155))
      if (a>.027) tail += .36*grit*Math.exp(-(a-.027)*104)
    }
    if (i>=echo) reflection += mid*(data[i-echo]-reflection)
    const edge = Math.min(1,t*4000,(data.length-1-i)/(rate*.018))
    data[i] = .88*edge*Math.tanh(snap+slam+tail+.21*reflection)
  }
  return buffer
}

export function synth(ctx: AudioContext, name: Sound) {
  const report = combatReport(name)
  if (report) return renderReport(ctx,report)
  function render(seconds: number, sample: (t: number) => number) {
    const buffer = ctx.createBuffer(1,Math.round(seconds*rate),rate)
    const data = buffer.getChannelData(0)
    for (let i=0; i<data.length; i++) {
      const edge = Math.min(1,i/60,(data.length-i-1)/80)
      data[i] = Math.round(Math.max(-1,Math.min(1,sample(i/rate)*edge))*32767)/32767
    }
    return buffer
  }
  let low = 0
  if (name === 'pack' || name === 'unfold' || name === 'foldGun' || name === 'unfoldGun') {
    const gun = name === 'foldGun' || name === 'unfoldGun'
    const opening = name === 'unfold' || name === 'unfoldGun'
    const travel = gun ? .32 : .54
    const hz = gun ? 193 : 83
    return render(travel+.3,t => {
      low += .24*(noise()-low)
      const stroke = Math.min(t/travel,1)
      const motor = hz*t*(opening ? 1+.4*stroke : 1.8-.4*stroke)
      const hiss = (.54*low+.14*sin(motor))*Math.sin(Math.PI*stroke)
      const lock = (a:number) => a<0 ? 0 :
        (.45*sin(hz*a)+.22*sin(hz*2.73*a)+low)*Math.exp(-a*24)
      return hiss+lock(t-travel)+(gun ? .7*lock(t-travel+.13) : 0)
    })
  }
  if (name === 'repair') {
    return render(.55,t => {
      low += .3*(noise()-low)
      const tooth = t%.065
      const ratchet = (.6*low+.24*sin(820*tooth))*Math.exp(-tooth*60)
      return t<.325 ? ratchet : (.26*sin(512*t)+.13*sin(768*t)+low)*Math.exp(-(t-.325)*19)
    })
  }
  if (name === 'rumble' || name === 'sandworm') {
    return render(3,t => {
      low += .045*(noise()-low)
      const pulse = .65+.25*sin(3*t)+.1*sin(7*t)
      return (low*2+.36*sin(54*t+.4*sin(2*t))+.19*sin(103*t))*pulse*Math.sin(Math.PI*t/3)
    })
  }
  if (name === 'wind') {
    let soft = 0, sand = 0
    return render(13,t => {
      const air = noise()
      low += .055*(air-low)
      soft += .013*(low-soft)
      sand += .42*(air-sand)
      const flutter = .85+.1*sin(t*5/13)+.05*sin(t*17/13)
      return (low-soft)*1.04+(sand-low)*.13*flutter
    })
  }
  if (name === 'construction' || name === 'assembly') {
    const building = name === 'construction'
    return render(2,t => {
      const cycle = t%(building ? 1 : .5)
      const strike = Math.exp(-26*cycle)
      const arc = Math.max(0,sin(2*t-.28))**4
      low += .28*(noise()-low)
      const motor = sin((building ? 56 : 92)*t+.45*sin(2*t))
      const clang = sin(408*cycle)+.52*sin(711*cycle)+low
      const tool = building ? noise()*.44 : sin(216*t+3*sin(2*t))*.3
      return .17*motor+.21*low+.44*strike*clang+arc*tool
    })
  }
  if (name === 'drill') {
    return render(1.5,t => {
      const scoop = t%.15
      const grit = noise()
      low += .32*(grit-low)
      const tooth = Math.exp(-85*scoop)
      const scrape = Math.sin(Math.PI*scoop/.15)
      const clank = sin(336*scoop)+.55*sin(847*scoop)
      return .18*sin(78*t+.1*sin(t/.15))+.33*tooth*clank+scrape*(.57*low+.1*grit)
    })
  }
  if (name === 'unload') {
    return render(1,t => {
      const grit = noise()
      low += .14*(grit-low)
      const pump = sin(62*t+.29*sin(4*t))*(.2+.08*sin(4*t))
      const rattle = Math.exp(-48*(t%.25))*(.24*sin(173*t)+.35*low)
      return pump+rattle+Math.sin(Math.PI*t)*(.48*low+.2*grit)
    })
  }
  if (name in engines) {
    const hz = engines[name as keyof typeof engines]
    return render(2,t => {
      low += .22*(noise()-low)
      const pulse = Math.exp(-35*(t%.125))
      const phase = hz*t + .16*sin(2*t)
      return (.28*sin(phase)+.15*sin(2*phase)+.36*low)*(.62+pulse) + .16*pulse*noise()
    })
  }
  if (name in bursts) {
    const [start,end,length,mix] = bursts[name as keyof typeof bursts]
    return render(length,t => {
      low += (length > .5 ? .14 : .65)*(noise()-low)
      const phase = end*t + (start-end)*(1-Math.exp(-28*t))/28
      return ((1-mix)*sin(phase)+mix*low*2)*Math.exp(-4*t/length)
    })
  }
  if (name === 'delivery') {
    return render(.58,t => {
      low += .23*(noise()-low)
      const grains = noise()>.94 ? noise()*.45 : 0
      return (.72*low+grains)*Math.sin(Math.PI*t/.58)+.42*sin(113*t)*Math.exp(-19*t)
    })
  }
  if (name in switches) {
    const [hz,delay] = switches[name as keyof typeof switches]
    return render(delay+.12,t => {
      low += .48*(noise()-low)
      const hit = (a: number) => (.48*sin(hz*a)+.21*sin(2.43*hz*a)+low)*Math.exp(-55*a)
      return hit(t)+(delay && t>=delay ? .68*hit(t-delay) : 0)
    })
  }
  if (name in releases) {
    const length = releases[name as keyof typeof releases]
    return render(length,t => {
      low += .19*(noise()-low)
      const air = low*Math.sin(Math.PI*t/length)
      return air+.48*(sin(157*t)+low)*Math.exp(-38*t)
    })
  }
  if (name in impacts) {
    const hz = impacts[name as keyof typeof impacts]
    const length = name === 'won' || name === 'lost' ? 2.4 : 1.25
    return render(length,t => {
      low += .09*(noise()-low)
      const body = hz*t+.82*(1-Math.exp(-31*t))
      return (.56*sin(body)+.23*sin(1.58*body)+low)*Math.exp(-5*t/length)
    })
  }
  throw new Error(`Unknown sound: ${name}`)
}
