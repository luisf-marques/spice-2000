import { height, width, type Level, type Weapon } from '../data/rules'
import type { Entity, Location } from '../sim/entity'
import type { Mission } from '../sim/mission'
import { combatReport, renderReport, synth, type Cue, type Loop, type Report } from './sounds'
import { MenuScore, Score } from './score'
import type { Wind } from '../wind'

type View = { centerX: number, centerY: number, width: number, height: number }
type Voice = { source: AudioBufferSourceNode, gain: GainNode, pan: StereoPannerNode }
const alerts = new Set<Cue>(['quota','won','lost','collapse','sandworm','breach','rumble'])
const replies = ['moving-out','copy-that','on-my-way'] as const
const announcements = ['building','training','sandworm',...replies] as const
type Announcement = typeof announcements[number]
async function downloadAnnouncement(name: Announcement) {
  const response = await fetch(`${import.meta.env.BASE_URL}audio/${name}.wav`)
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`)
  return response.arrayBuffer()
}
const clips = announcements.map(cue => ({
  cue, data: downloadAnnouncement(cue).catch((error: unknown) => {
    console.warn(`Using synthesized ${cue} cue instead of speech`,error)
    return null
  })
}))
const clamp = (n: number) => Math.min(1,Math.max(-1,n))
function fade(node: GainNode | StereoPannerNode, value: number, speed = .025) {
  const param = 'gain' in node ? node.gain : node.pan
  param.setTargetAtTime(value,node.context.currentTime,speed)
}

class Mixer {
  private buffers = new Map<Cue | Loop,AudioBuffer>()
  private reports = new Map<Report,{ clips: AudioBuffer[], last: number }>()
  private effects = new Set<Voice>()
  private loops = new Map<Entity | Loop,Voice & { name: Loop }>()
  private last = new Map<Cue,number>()
  private speech = new Map<Announcement,AudioBuffer>()
  private speechEnd = 0
  private nextReply = 0
  private master: GainNode
  private fx: GainNode
  private music: GainNode
  private wind: GainNode
  private alertEnd = 0
  private windLevel = 1
  private score: Score
  readonly menu: MenuScore
  view?: View

  constructor(readonly ctx: AudioContext) {
    this.master = ctx.createGain()
    this.master.gain.value = 0
    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -12
    limiter.ratio.value = 10
    this.master.connect(limiter).connect(ctx.destination)
    this.fx = ctx.createGain()
    this.music = ctx.createGain()
    this.wind = ctx.createGain()
    for (const bus of [this.fx,this.music,this.wind]) bus.connect(this.master)
    this.score = new Score(ctx,this.music)
    this.menu = new MenuScore(ctx,this.master)
    for (const {cue,data} of clips) {
      data.then(async bytes => {
        if (bytes) this.speech.set(cue,await ctx.decodeAudioData(bytes.slice(0)))
      }).catch((error: unknown) => console.warn(`Could not decode ${cue} speech`,error))
    }
  }
  volume(value: number) {
    fade(this.master,value)
  }
  private buffer(name: Cue | Loop) {
    let buffer = this.buffers.get(name)
    if (!buffer) {
      buffer = synth(this.ctx,name)
      this.buffers.set(name,buffer)
    }
    return buffer
  }
  private report(name: Report) {
    let bank = this.reports.get(name)
    if (!bank) {
      bank = { clips:[], last:-1 }
      this.reports.set(name,bank)
    }
    if (bank.clips.length<3) {
      bank.last = bank.clips.push(renderReport(this.ctx,name))-1
    } else {
      bank.last = (bank.last+1+Math.floor(Math.random()*2))%bank.clips.length
    }
    return bank.clips[bank.last]
  }
  private voice(buffer: AudioBuffer, level: number, pan: number, bus: GainNode, when: number, loop = false, cutoff?: number) {
    const source = this.ctx.createBufferSource()
    source.buffer = buffer
    source.loop = loop
    const gain = this.ctx.createGain(), stereo = this.ctx.createStereoPanner()
    gain.gain.value = loop ? 0 : level
    stereo.pan.value = pan
    if (cutoff!==undefined) {
      const filter = this.ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = Math.min(cutoff,this.ctx.sampleRate*.48)
      filter.Q.value = -3
      source.connect(filter).connect(gain)
    } else source.connect(gain)
    gain.connect(stereo).connect(bus)
    if (loop) fade(gain,level,.08)
    source.start(when)
    return { source, gain, pan: stereo }
  }
  private position(u?: Location) {
    const v = this.view
    if (!u || !v || !v.width || !v.height) return { pan: 0, level: 1 }
    const dx = (u.cx*width-v.centerX)*2/v.width, dy = (u.cy*height-v.centerY)*2/v.height
    return { pan: clamp(dx)*.8, level: 1/(1+.65*(dx*dx+dy*dy)) }
  }
  play(cue: Cue, u?: Location & {kind?: Entity['kind']}, weapon?: Weapon) {
    if (document.hidden) return
    if (u?.kind === 'wagon') {
      if (cue === 'pack') cue = 'foldGun'
      if (cue === 'unfold') cue = 'unfoldGun'
    }
    const now = this.ctx.currentTime
    const interval = cue === 'impact' ? .085 : .045
    if (now - (this.last.get(cue) ?? -1) < interval) return
    const vehicleOrder = u && (cue === 'move' || cue === 'attack' || cue === 'escort' || cue === 'harvest')
    let clip: AudioBuffer | undefined
    if (vehicleOrder) {
      // Rapid orders should never leave a backlog of stale radio replies.
      if (this.speechEnd <= now) {
        clip = this.speech.get(replies[this.nextReply])
        this.nextReply = (this.nextReply+1)%replies.length
      }
    } else if (cue === 'foundation' || cue === 'training' || cue === 'sandworm') {
      clip = this.speech.get(cue === 'foundation' ? 'building' : cue)
      if (cue === 'sandworm' && clip) this.play('rumble')
    }
    const alert = alerts.has(cue)
    if (this.effects.size >= 16) {
      if (!alert && !clip) return
      const oldest = this.effects.values().next().value
      if (oldest) {
        this.stop(oldest)
        this.effects.delete(oldest)
      }
    }
    this.last.set(cue,now)
    if (alert) {
      this.music.gain.cancelScheduledValues(now)
      fade(this.music,.28)
      this.music.gain.setTargetAtTime(1,now+.75,.26)
    }
    const { pan,level } = this.position(clip || vehicleOrder ? undefined : u)
    const soft = ['select','group','cancel'].includes(cue)
    const delay = cue === 'lost' ? .32 : cue === 'replacement' || cue === 'empty' ? .16 : 0
    const when = clip ? Math.max(now,this.speechEnd) : now+delay
    if (clip) this.speechEnd = when+clip.duration
    const report = combatReport(cue,weapon)
    const buffer = clip ?? (report ? this.report(report) : this.buffer(cue))
    if (alert) this.alertEnd = Math.max(this.alertEnd,when+buffer.duration,now+.75)
    const combatGain = now < Math.max(this.speechEnd,this.alertEnd) ? .16 : .31
    const gain = clip ? 1 : level*(report ? combatGain : soft ? .11 : alert ? .55 : .37)
    const cutoff = report ? 950+11500*level*level : undefined
    const voice = this.voice(buffer,gain,pan,this.fx,when,false,cutoff)
    this.effects.add(voice)
    voice.source.onended = () => this.effects.delete(voice)
  }
  private stop(voice: Voice) {
    fade(voice.gain,0,.012)
    voice.source.stop(this.ctx.currentTime+.06)
  }
  silence(reason: 'pause' | 'end' = 'end') {
    this.score.stop(reason === 'pause')
    for (const v of this.loops.values()) this.stop(v)
    for (const v of this.effects) this.stop(v)
    this.loops.clear()
    this.effects.clear()
    this.last.clear()
    this.speechEnd = 0
    this.alertEnd = 0
    this.windLevel = 1
    for (const bus of [this.music,this.wind]) {
      bus.gain.cancelScheduledValues(this.ctx.currentTime)
      bus.gain.value = 1
    }
  }
  deploy(id: Level['id'], initial: boolean) {
    this.silence()
    status.textContent = ''
    this.score.load(id).catch((error: unknown) => {
      console.warn('Music unavailable; continuing with sound effects',error)
      status.textContent = 'Music unavailable'
    })
    this.start(initial ? 'deploy' : 'restart')
  }
  start(cue?: 'deploy' | 'restart' | 'resume') {
    if (!cue || cue === 'resume') this.silence('pause')
    if (document.hidden) return
    const when = this.ctx.currentTime+.04
    this.loops.set('wind',{ name:'wind',...this.voice(this.buffer('wind'),.22,0,this.wind,when,true) })
    this.score.start()
    if (cue) this.play(cue)
  }
  update(sim: Mission, wind: Wind) {
    if (document.hidden) return
    const {units, recentFire:combat, approaching:threat, level} = sim
    const progress = level.id==='firstLight' ? sim.delivered/level.quota :
      level.id==='spiceWar' && sim.enemyIncome ? sim.enemyReserve/level.raid.cost : sim.korran?.music
    this.score.update(combat ? 'combat' : threat ? 'warning' : 'explore',units,progress)
    const breeze = this.loops.get('wind')
    if (breeze) {
      fade(breeze.gain,.29+.29*wind.gust,.18)
      fade(breeze.pan,wind.direction*(.08+.29*wind.gust),.35)
    }
    const quiet = this.ctx.currentTime < Math.max(this.alertEnd,this.speechEnd)
    const windLevel = quiet ? .23 : combat ? .5 : 1
    if (this.windLevel !== windLevel) {
      fade(this.wind,windLevel,windLevel < this.windLevel ? .035 : .55)
      this.windLevel = windLevel
    }
    const active = new Map<Entity,Loop>()
    for (const u of units) {
      if (u.job?.ticks && u.powered && !u.packed && !u.transition && !(u.job.kind==='sled' && sim.recruitLock('sled')))
        active.set(u,u.job.construction ? 'construction' : 'assembly')
      else if (u.next !== undefined && (u.kind==='lancer' || u.kind==='wagon' || u.kind==='escortRig')) active.set(u,'guard')
      else if (u.next !== undefined && (u.kind==='forge' || u.kind==='sled')) active.set(u,'rover')
      else if (u.next !== undefined && (u.kind === 'guard' || u.kind === 'raider' || u.kind === 'crawler' || u.kind === 'rover'))
        active.set(u,u.kind)
      else if (u.harvestActivity && units.some(site => site.kind === 'refinery' && site.hostile === u.hostile && site.operational && site.powered))
        active.set(u,u.harvestActivity)
    }
    const nearest = [...active.keys()].sort((a,b) => b.size-a.size || this.position(b).level-this.position(a).level).slice(0,7)
    for (const [key,v] of this.loops) {
      if (typeof key === 'string' || (nearest.includes(key) && active.get(key) === v.name)) continue
      this.stop(v)
      this.loops.delete(key)
    }
    for (const u of nearest) {
      const { level,pan } = this.position(u)
      const name = active.get(u)!
      const volume = level*(name === 'construction' || name === 'assembly' ? .34 : name === 'drill' || name === 'unload' ? .32 : .21)
      const v = this.loops.get(u)
      if (v) {
        fade(v.pan,pan)
        fade(v.gain,volume)
      } else {
        const voice = this.voice(this.buffer(name),volume,pan,this.fx,this.ctx.currentTime,true)
        if (name !== 'drill' && name !== 'unload') voice.source.playbackRate.value = .96+Math.random()*.08
        this.loops.set(u,{ name,...voice })
      }
    }
  }
}

const mute = document.querySelector<HTMLButtonElement>('#mute')!
const volume = document.querySelector<HTMLInputElement>('#volume')!
const status = document.querySelector<HTMLElement>('#audioStatus')!
const key = 'first-light.audio'
export let audio: Mixer | undefined
let muted = false
try {
  const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
  if (typeof saved?.muted === 'boolean') muted = saved.muted
  if (Number.isInteger(saved?.volume) && saved.volume >= 0 && saved.volume <= 100)
    volume.valueAsNumber = saved.volume
} catch (error) {
  console.warn('Unable to restore audio settings',error)
}
function apply(save: boolean) {
  mute.querySelector('span')!.textContent = muted ? 'Unmute' : 'Mute'
  mute.title = muted ? 'Unmute sound' : 'Mute sound'
  mute.setAttribute('aria-pressed',String(muted))
  audio?.volume(muted ? 0 : volume.valueAsNumber/100)
  if (save) {
    try {
      localStorage.setItem(key,JSON.stringify({ muted,volume: volume.valueAsNumber }))
    } catch (error) {
      console.warn('Audio settings apply to this session only',error)
    }
  }
}
mute.onclick = () => { muted = !muted; apply(true) }
volume.oninput = () => apply(true)
apply(false)

export async function unlock() {
  try {
    if (audio) {
      await audio.ctx.resume()
      return
    }
    const ctx = new AudioContext()
    const resume = ctx.resume()
    audio = new Mixer(ctx)
    apply(false)
    await resume
  } catch (error) {
    console.warn('Web Audio unavailable',error)
    void audio?.ctx.close()
    audio = undefined
    mute.hidden = volume.hidden = true
    status.textContent = 'Sound unavailable'
  }
}
