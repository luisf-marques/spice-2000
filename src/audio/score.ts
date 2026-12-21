import type { Level } from '../data/rules'
import { longWithdrawal } from '../data/actThree'
import type { Entity } from '../sim/entity'

type Intensity = 'explore' | 'warning' | 'combat'
const layers = ['base','threat','battle']
const clanLayers = ['base','west','center','east']
const witnessLayers = [...clanLayers,'battle']
const finaleLayers = [...layers,'handover']
const levels: Record<Intensity,number[]> = {
  explore: [.68,0,0],
  warning: [.61,.48,0],
  combat: [.54,.44,.59]
}

function korranMix(id: Level['id'] | undefined, intensity: Intensity, progress = 0) {
  const battle = intensity === 'combat' ? .58 : intensity === 'warning' ? .31 : 0
  const p = Math.min(1,Math.max(0,progress))
  const answer = p ? .16+.34*p : 0
  switch (id) {
    case 'redDust': return [.62,answer,battle]
    case 'tollOfIron': return [.63-.35*p,.56*p,battle]
    case 'lastTrain': return [.55,.51*(1-p),battle]
    case 'boneMarket': return [.58,answer,battle]
    case 'twoReceipts': return [.53,.53*p,battle]
    case 'defaultDebt': return [.62-.22*p,.51*p,battle]
    case 'rearGuard': return [.61-.46*p,.12+.49*p,battle]
    case 'witnessStones': return [.54,0,0,0,battle]
    case 'charterGate': return [.62-.15*p,answer,battle]
  }
}

function arrangement(id: Level['id'] | undefined, units: readonly Entity[], intensity: Intensity, progress?:number) {
  const combat = intensity==='combat'
  const warning = intensity === 'warning'
  if (id === 'commonMeasure') {
    const linked = units.some(u => u.kind === 'link' && u.captured)
    const theme = combat ? .51 : .65
    return [linked ? 0 : theme, linked ? theme : 0, combat ? .59 : warning ? .36 : 0]
  }
  if (id==='firstLight') {
    const answer = progress ? .16+.29*Math.min(1,progress) : 0
    return [.65,answer,combat ? .59 : intensity==='warning' ? .25 : 0]
  }
  if (id==='brokenSignal') {
    const relay = units.some(u=>u.kind==='relay' && u.hp>0)
    const depot = units.some(u=>u.kind==='depot' && u.hp>0)
    return [.61,relay ? .38 : 0,depot ? (combat ? .59 : intensity==='warning' ? .34 : .12) : 0]
  }
  if (id==='spiceWar') {
    const pulse = progress===undefined ? 0 : .18+.34*Math.min(1,progress)
    return [.61,pulse,combat ? .59 : intensity==='warning' ? .44 : 0]
  }
  if (intensity === 'combat') return levels.combat
  if (id === 'dryCrossing') {
    const shelter = units.find(u => u.kind === 'shelter')
    if (shelter && units.some(u => !u.hostile && u.mobile && !u.infantry && shelter.gap(u.cx,u.cy) < 8))
      return warning ? [.59,.53,0] : [.58,.45,0]
    if (!warning && units.filter(u => u.hostile && u.kind === 'turret' && u.hp > 0).length < 2)
      return [.64,.26,0]
  }
  if (id === 'brassGauge' && !warning && units.some(u => u.kind === 'pump' && u.captured))
    return [.61,.36,0]
  if (id === 'emptyFreight') {
    const trucks = units.filter(u => u.kind === 'truck' && u.hostile && u.hp > 0).length
    if (trucks) return [.61,Math.min(.54,(warning ? .44 : .22)+trucks*.06),0]
    if (!warning && !units.some(u => u.kind === 'yard' && u.hostile && !u.captured && u.hp > 0))
      return [.23,0,0]
  }
  return levels[intensity]
}

function opening(id?: Level['id']) {
  if (id === 'nineKeys') return [.43,0,0,0]
  return korranMix(id,'explore') ?? levels.explore
}

function download(id: Level['id']) {
  const controller = new AbortController()
  const tracks = id === 'nineKeys' ? clanLayers : id === 'witnessStones' ? witnessLayers :
    id === 'commonMeasure' ? finaleLayers : layers
  const files = Promise.all(tracks.map(async layer => {
    const name = `${id}-${layer}.ogg`
    const response = await fetch(`${import.meta.env.BASE_URL}audio/${name}`,{signal:controller.signal})
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`)
    return response.arrayBuffer()
  })).catch((error: unknown) => {
    if (!controller.signal.aborted) console.warn(`Score download failed: ${id}`,error)
    return null
  })
  return {id,controller,files}
}

let selected: ReturnType<typeof download> | undefined

export function preloadScore(id: Level['id']) {
  if (selected?.id !== id) {
    selected?.controller.abort()
    selected = download(id)
  }
  return selected
}

export class Score {
  private buffers: AudioBuffer[] = []
  private voices: { source: AudioBufferSourceNode, gain: GainNode }[] = []
  private mix = levels.explore
  private playing = false
  private offset = 0
  private started = 0
  private request = 0
  private loaded?: Level['id']
  private mission?: Level['id']
  private decoy?: Entity
  private valves: Entity[] = []
  private works?: Entity
  private handover?: AudioBuffer

  constructor(private ctx: AudioContext, private bus: GainNode) {}

  async load(id: Level['id']) {
    this.mission = id
    this.mix = opening(id)
    this.valves = []
    this.decoy = undefined
    this.works = undefined
    if (this.loaded === id) return
    this.buffers = []
    this.handover = undefined
    this.loaded = undefined
    const request = ++this.request
    const score = preloadScore(id)
    try {
      const data = await score.files
      if (request !== this.request || score !== selected) return
      if (!data) throw new Error('Music files unavailable')
      // decodeAudioData takes ownership of its input. Keep the preload reusable.
      const decoded = await Promise.all(data.map(file => this.ctx.decodeAudioData(file.slice(0))))
      if (request !== this.request || score !== selected) return
      const handover = id === 'commonMeasure' ? decoded.pop() : undefined
      if (decoded.some(b => b.numberOfChannels !== 2 || b.length !== decoded[0].length || !b.length))
        throw new Error('Score layers do not share a stereo loop boundary')
      this.buffers = decoded
      this.handover = handover
      this.loaded = id
      if (this.playing) this.start()
    } catch (error) {
      if (request !== this.request || score !== selected) return
      selected = undefined
      throw error
    }
  }

  start() {
    this.playing = true
    if (!this.buffers.length || this.voices.length || document.hidden) return
    this.started = this.ctx.currentTime+.04
    this.voices = this.buffers.map((buffer,i) => {
      const source = this.ctx.createBufferSource()
      const gain = this.ctx.createGain()
      source.buffer = buffer
      source.loop = true
      source.loopEnd = buffer.duration
      gain.gain.value = 0
      gain.gain.setTargetAtTime(this.mix[i],this.started,.08)
      source.connect(gain).connect(this.bus)
      source.start(this.started,this.offset)
      return { source,gain }
    })
  }

  update(intensity: Intensity, units?: readonly Entity[], progress?:number) {
    if (this.mission === 'commonMeasure' && !this.works)
      this.works = units?.find(u => u.kind === 'works')
    const korran = korranMix(this.mission,intensity,progress)
    let mix = korran ?? levels[intensity]
    if (this.mission === 'longWithdrawal' && units) {
      this.decoy ??= units.find(u => u.kind === 'truck' && u.p === longWithdrawal.decoy)
      const moving = units.some(u => u.kind === 'truck' && u.hostile && u.hp > 0 && u !== this.decoy)
      const deployed = units.some(u => u.kind === 'camp' && u.hp > 0)
      mix = [intensity === 'combat' ? .66 : intensity === 'warning' ? .54 : .36, moving ? .49 : 0, deployed ? .46 : 0]
    } else if (this.mission === 'nineKeys' || this.mission === 'witnessStones') {
      // Keep each house's part even if another house is removed from the simulation.
      if (!this.valves.length && units)
        this.valves = units.filter(u => u.kind === 'valve').sort((a,b) => a.cx-b.cx)
      mix = korran ?? [intensity === 'combat' ? .71 : intensity === 'warning' ? .57 : .43,0,0,0]
      for (const [i,valve] of this.valves.entries())
        if (valve.captured && valve.hp > 0) mix[i+1] = intensity === 'combat' ? .24 : .35
    } else if (!korran && units) mix = arrangement(this.mission,units,intensity,progress)
    if (mix.every((value,i) => value === this.mix[i])) return
    this.mix = mix
    const now = Math.max(this.started,this.ctx.currentTime)
    const fade = intensity === 'explore' ? 1.25 : intensity === 'warning' ? .85 : .14
    this.voices.forEach(({gain},i) => {
      gain.gain.setTargetAtTime(mix[i],now,fade)
    })
  }

  stop(preserve: boolean) {
    this.playing = false
    const now = this.ctx.currentTime
    if (!preserve) {
      this.request++
      this.offset = 0
      this.mix = opening(this.mission)
    } else if (this.voices[0]?.source.loop) {
      this.offset = (this.offset+Math.max(0,now-this.started))%this.buffers[0].duration
    }
    for (const {source,gain} of this.voices) {
      gain.gain.cancelScheduledValues(now)
      gain.gain.setTargetAtTime(0,now,.008)
      source.stop(now+.04)
      source.onended = () => gain.disconnect()
    }
    this.voices = []
    // Victory ends updates on the capture tick. Read the live objective once,
    // then let the opening melody answer the victory cue without looping.
    if (!preserve) {
      if (this.works?.captured && this.works.hp > 0 && this.handover && !document.hidden) {
        const source = this.ctx.createBufferSource()
        const gain = this.ctx.createGain()
        source.buffer = this.handover
        gain.gain.value = .52
        source.connect(gain).connect(this.bus)
        source.start(now+.4)
        this.voices.push({source,gain})
      }
      this.works = undefined
    }
  }
}
