import type { Attacker, SkirmishLevel } from '../data/rules'
import type { Entity } from './entity'
import type { Mission } from './mission'
import type { Goal } from './operation'

const waves = 6
const stormPeriod = 90

export class Skirmish {
  nextWave:number
  parts = 60
  private message = ''
  private until = 0
  private readonly industrial:boolean
  constructor(readonly level:SkirmishLevel, private sim:Mission) {
    this.industrial = 'korran' in level
    this.nextWave = level.patrol.first
  }
  get title() {
    return `${this.level.arena} · ${this.level.survival ? 'Survival' : 'Assault'} · ${this.level.adaptive ? 'Adaptive' : 'Fixed'}`
  }
  get tech() { return this.industrial ? 'Forge mechanics' : 'Repair drones' }
  get station() { return this.sim.find(this.industrial ? 'forge' : 'mast') }
  get radius() { return this.industrial ? 4 : 8 }
  get supplyHint() {
    return this.industrial ? 'Powered, deployed Forge repairs parked vehicles within 4 tiles. A powered Mill recovers 40 parts per enemy vehicle.' :
      'Powered Mast sends repair drones to vehicles within 8 tiles. Every 100 Spice delivered provides 20 parts.'
  }
  get briefing() {
    return `${this.supplyHint} One part restores one HP. Sandstorms slow both sides on sand by 40% and halve their firing rate. Rock is safe. Skirmish never changes campaign progress.`
  }
  get optional() { return `finish with HQ above half health${this.sim.hq.hp>this.sim.hq.max/2 ? ' (met)' : ''}` }
  get victory() { return this.level.survival ? 'All six waves repelled.' : 'Enemy depot destroyed.' }
  get defeat() { return 'Your command post fell.' }
  get goals():[Goal,Goal] {
    const {wave,time,units} = this.sim
    const depot = this.sim.find('depot')
    const left = units.filter(u=>u.attacker).length
    const last = this.level.survival && wave>=waves
    return [
      this.level.survival ? {label:'Waves launched',value:`${wave}/${waves}`,text:`Survive ${waves} waves and eliminate all attackers (${left} active)`,done:last && !left} :
        {label:'Enemy depot',value:depot ? `${Math.ceil(100*depot.hp/depot.max)}%` : 'Down',text:'Destroy the eastern depot (D) to win',done:!depot},
      {label:last ? 'Attackers' : 'Next attack',value:last ? `${left} left` : `${Math.max(0,Math.ceil(this.nextWave-time))}s`,
        text:this.supplyHint,done:false}
    ]
  }
  get storm() {
    const t = this.sim.time%stormPeriod-55
    if (t<0 || t>=30) return
    const cols = this.level.grid.cols
    const center = t/30*(cols+8)-4
    return this.level.wind===1 ? center : cols-center
  }
  exposed(u:Entity) {
    const center = this.storm
    return center!==undefined && Math.abs(u.cx-center)<=4 && this.level.grid.terrain(u.centerTile)==='sand'
  }
  get alert() {
    if (this.sim.time<this.until) return this.message
    const warning = 55-this.sim.time%stormPeriod
    if (warning>0 && warning<=8) return `Sandstorm in ${Math.ceil(warning)}s · Move onto rock`
    if (this.storm!==undefined) return 'Sandstorm · Slower movement and fire on sand'
    return this.sim.time<8 ? this.title : ''
  }
  supply(amount:number) { this.parts = Math.min(180,this.parts+amount) }
  repair() {
    const station = this.station
    if (!station?.operational || !station.powered || !this.parts) return
    const target = this.sim.units.filter(u=>!u.hostile && u.mobile && !u.infantry && u.hp>0 && u.hp<u.max &&
      (!this.industrial || u.next===undefined) && station.gap(u.cx,u.cy)<=this.radius)
      .sort((a,b)=>a.hp/a.max-b.hp/b.max)[0]
    if (!target) return
    const hp = Math.min(this.parts,this.industrial ? 16 : 8,target.max-target.hp)
    target.hp += hp
    this.parts -= hp
  }
  get won() {
    return this.level.survival ? this.sim.wave>=waves && !this.sim.approaching : !this.sim.find('depot')
  }
  get ready() {
    return this.sim.time>=this.nextWave && (!this.level.survival || this.sim.wave<waves)
  }
  dispatch():Attacker[] {
    const {patrol,adaptive} = this.level
    const {hq,units,time} = this.sim
    const fighters = units.filter(u=>u.fighter)
    const delay = !adaptive ? 0 : hq.hp<hq.max*.55 || fighters.length<3 ? 12 : fighters.length>=8 ? -8 : 0
    this.nextWave = time+patrol.interval+delay
    const roster = [...patrol.roster]
    if (adaptive && fighters.length>=4) {
      const infantry = fighters.filter(u=>u.infantry).length
      if (infantry*3>=fighters.length*2) roster[2] = 'rifle'
      else if (infantry*3<=fighters.length) roster[1] = 'rocket'
    }
    this.message = `Wave ${this.sim.wave+1} · ${adaptive ? delay>0 ? 'Regrouping' : delay<0 ? 'High pressure' : 'Adaptive' : 'Fixed'} · Next interval ${patrol.interval+delay}s`
    if (this.level.survival && this.sim.wave===waves-1) this.message = 'Final wave · Clear all attackers'
    this.until = time+5
    return roster
  }
}
