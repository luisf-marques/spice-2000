import type { Level } from '../data/rules'
import type { Entity } from './entity'
import type { Mission } from './mission'
import { Finale } from './finale'

type Chapter = Extract<Level,{operation:true}>
export type Spawn = (kind:Entity['kind'],p:number,hostile:boolean) => Entity
export type Goal = { label:string, value:string, text:string, done:boolean }

export class Operation {
  readonly finale?: Finale
  private objective: Entity
  private crew?: Entity
  private manifest?: Entity
  private column = false
  private nextShipment: number
  private lane = 0
  private freight?: Entity
  private escort?: Entity
  private alertUntil = 0
  private message = ''
  deliveries = 0
  discount = false

  constructor(readonly level:Chapter, private sim:Mission, private spawn:Spawn, private exits:(u:Entity)=>number[]) {
    for (const [kind,p] of level.start) spawn(kind,p,false)
    this.nextShipment = level.patrol.first
    if ('finale' in level) {
      this.finale = new Finale(level,sim,spawn,exits,text=>this.announce(text))
      this.objective = this.finale.primary
    } else if (level.id==='dryCrossing') {
      this.objective = spawn('shelter',level.shelter,false)
      for (const p of level.workshops) spawn('workshop',p,false)
    } else if (level.id==='brassGauge') {
      this.objective = spawn('pump',level.pump,true)
      this.manifest = spawn('manifest',level.manifest,true)
    } else this.objective = spawn('yard',level.yard,true)
    this.alertUntil = 10
    this.message = this.briefing.split('. ')[0] + ' · O for orders'
  }

  get briefing() {
    switch (this.level.id) {
      case 'dryCrossing': return 'Break the blockade at Reed Narrows. Destroy both guns, then drive a combat vehicle to the northeast shelter (S). Expect a counterattack from the south. Park vehicles by a powered Repair Bay to heal. Build a Signal Mast for radar.'
      case 'brassGauge': return 'Rescue the pump crews at Glass Wells. Select a Field Engineer and right-click the northeast pump (P). Keep siege fire away. The crew truck drives to the west gate (G); escort it or redirect it yourself. Train replacements at Barracks with a Signal Mast.'
      case 'emptyFreight': return 'Cut Meridian’s supply line at Salt Exchange. Intercept trucks between the northern yard (Y) and southeast depot (D). Each arrival funds a patrol. Destroy the yard or capture it with an Engineer. Your own Freight Yard sends paid reinforcements to its rally point.'
      default: return this.finale!.briefing
    }
  }

  private get guns() { return this.sim.units.filter(u => u.kind==='turret' && u.hostile && u.hp>0).length }
  private get relieved() {
    return this.sim.units.some(u => u.fighter && !u.infantry && u.hp>0 && this.objective.gap(u.cx,u.cy)<=3)
  }
  private get safe() {
    return this.level.id==='brassGauge' && !!this.crew && this.crew.hp>0 && this.level.grid.distance(this.crew.p,this.level.gate)<=1.5
  }
  get goals(): [Goal,Goal] {
    const site = this.objective
    const hp = (u:Entity) => `${Math.max(0,Math.ceil(u.hp/u.max*100))}%`
    switch (this.level.id) {
      case 'dryCrossing': return [
        {label:'Guns',value:`${this.guns} left`,text:'Destroy both checkpoint guns (north and south)',done:!this.guns},
        {label:'Shelter',value:hp(site),text:'Protect the shelter and bring a combat vehicle to S',done:this.relieved && site.hp>0}
      ]
      case 'brassGauge': return [
        {label:'Pump',value:site.captured?'Secured':hp(site),text:'Capture the pump intact with a Field Engineer',done:site.captured},
        {label:'Crew',value:this.safe?'Safe':this.crew?hp(this.crew):'Held',text:'Bring the crew truck to the west gate (G)',done:this.safe}
      ]
      case 'emptyFreight': {
        const depot = this.sim.find('depot')
        return [
          {label:'Yard',value:site.captured?'Captured':site.hp<=0?'Down':hp(site),text:'Destroy or capture the northern Freight Yard',done:site.captured || site.hp<=0},
          {label:'Depot',value:depot?hp(depot):'Down',text:'Destroy the southeast garrison depot',done:!depot}
        ]
      }
      default: return this.finale!.goals
    }
  }
  get optional() {
    if (this.finale) return this.finale.optional
    if (this.level.id==='dryCrossing') return `Workshops saved: ${this.sim.units.filter(u=>u.kind==='workshop').length}/2`
    if (this.level.id==='brassGauge') return this.manifest?.captured ? 'Manifest: first Salt Exchange convoy uses the west causeway' :
      this.sim.time>=120 || !this.manifest?.operational ? 'Manifest lost' : `Seize the southern manifest (M) before dispatch: ${Math.ceil(120-this.sim.time)}s`
    return this.objective.captured ? 'Yard captured · one half-price truck' : 'Capture the yard for one half-price truck'
  }
  get victory() {
    switch (this.level.id) {
      case 'dryCrossing': return 'The Reed Clans open their tunnels. Their missing pump crews were taken to Glass Wells.'
      case 'brassGauge': return 'The crews are safe. Their brass gauge proves the clans’ water rights. They identify Salt Exchange as Meridian’s supply hub.'
      case 'emptyFreight': return 'The last false tanker is off the road. Korran retreats toward Split Escarpment, leaving the exchange to the clans.'
      default: return this.finale!.victory
    }
  }
  get defeat() {
    if (this.finale) return this.finale.defeat
    if (this.sim.hq.hp<=0) return 'Korran overran your headquarters. The blockade holds.'
    if (this.level.id==='dryCrossing') return 'The shelter fell before the relief column arrived.'
    return this.crew ? 'The crew truck was lost before reaching the gate.' : 'The pumping station was destroyed with the crews inside.'
  }
  get alert() { return this.sim.time<this.alertUntil ? this.message : '' }
  get focus() {
    if (this.finale) return this.finale.focus
    if (this.sim.hq.hp<=0) return this.sim.hq
    if (this.level.id==='brassGauge') return this.crew ?? this.objective
    return this.level.id==='dryCrossing' ? this.objective : this.sim.lastTarget
  }
  private announce(text:string) {
    this.message = text
    this.alertUntil = this.sim.time+8
  }

  canCapture(target:Entity) {
    if (this.finale) return this.finale.canCapture(target)
    return target.hp>0 && !target.captured && ((target===this.objective && target.hostile) ||
      (target===this.manifest && this.sim.time<120))
  }
  capture(target:Entity) {
    if (!this.canCapture(target)) return false
    if (this.finale) return this.finale.capture(target)
    const level = this.level
    if (level.id==='brassGauge') {
      const exits = this.exits(target)
      if (target===this.manifest) {
        for (const p of exits.slice(0,2)) this.spawn('raider',p,true)
        this.announce('Manifest seized · first convoy runs west · Meridian guards inbound')
      } else {
        if (!exits.length) {
          this.announce('Clear the pump exits to release the crew')
          return false
        }
        this.crew = this.spawn('truck',exits[0],false)
        this.crew.setOrder({type:'move',p:level.gate})
        this.announce('Escort the crew truck to the west gate (G)')
      }
    } else {
      this.discount = true
      this.announce('Freight cut · next supply truck costs 120 credits')
    }
    target.captured = true
    this.sim.lastTarget = target
    return true
  }

  private repair() {
    const bay = this.sim.find('bay')
    if (!bay?.operational || !bay.powered) return
    for (const u of this.sim.units) {
      if (!u.hostile && u.mobile && !u.infantry && !u.progress && bay.gap(u.cx,u.cy)<=2)
        u.hp = Math.min(u.max,u.hp+12)
    }
  }

  private crossing() {
    if (this.objective.hp<=0) return 'lost'
    if (!this.guns && this.relieved) return 'won'
    if (!this.column && this.guns<2) {
      const {cell} = this.level.grid
      const busy = new Set(this.sim.units.flatMap(u=>[u.p,u.next]))
      const entry = [44,45,46,47,48,49,50].map(x=>cell(x,33)).filter(p=>!busy.has(p))
      if (entry.length<4) return
      this.column = true
      this.announce('Southern column advancing on the clan shelter!')
      for (const [i,p] of entry.slice(0,4).entries()) {
        const u = this.spawn(i===3?'rocket':'raider',p,true)
        const workshop = this.sim.find('workshop')
        if (i===0 && workshop) u.setOrder({type:'attack',target:workshop})
        else u.setOrder({type:'advance',p:cell(47,13)})
        u.queue.push({type:'attack',target:this.objective})
      }
    }
  }

  private convoy() {
    const level = this.level
    if (level.id!=='emptyFreight') return
    const depot = this.sim.find('depot')
    const yard = this.objective
    const truck = this.freight
    if (truck && (truck.hp<=0 || !depot || depot.gap(truck.cx,truck.cy)<=1.5)) {
      if (truck.hp<=0) {
        this.lane = 1-this.lane
        this.announce('Freight intercepted · next convoy changes route')
      } else {
        if (depot) this.deliveries++
        truck.hp = 0
        this.sim.units = this.sim.units.filter(u=>u!==truck)
      }
      this.escort?.setOrder()
      this.escort = undefined
      this.freight = undefined
    }
    if (!depot || yard.hp<=0 || yard.captured || this.freight || this.sim.time<this.nextShipment) return
    const exits = this.exits(yard)
    if (exits.length<2 || this.sim.units.filter(u=>u.attacker).length>=level.patrol.limit) return
    const next = this.freight = this.spawn('truck',exits[0],true)
    next.queue = [...level.roads[this.lane],depot.p].map(p=>({type:'move',p}))
    next.finish()
    const escort = this.spawn('raider',exits[1],true)
    escort.setOrder({type:'escort',target:next})
    this.escort = escort
    this.nextShipment = this.sim.time+level.patrol.interval
    this.announce(`Meridian freight moving down the ${this.lane?'east':'west'} causeway`)
  }
  private unload() {
    for (const truck of this.sim.units.filter(u=>u.kind==='truck' && !u.hostile && !u.order && !u.progress)) {
      const exits = this.exits(truck)
      if (exits.length<2) continue
      this.spawn('rocket',exits[0],false)
      this.spawn('rifle',exits[1],false)
      truck.hp = 0
      this.sim.units = this.sim.units.filter(u=>u!==truck)
      this.announce('Supplies delivered · rifle and rocket teams ready')
    }
  }
  update(ticks:number): Mission['result'] {
    if (ticks%20===0) this.repair()
    if (this.finale) {
      if (ticks%5===0) this.unload()
      return this.finale.update()
    }
    switch (this.level.id) {
      case 'dryCrossing': return this.crossing()
      case 'brassGauge':
        if (this.objective.hp<=0 || (this.crew && this.crew.hp<=0)) return 'lost'
        if (this.safe) return 'won'
        break
      case 'emptyFreight':
        if ((this.objective.captured || this.objective.hp<=0) && !this.sim.find('depot')) return 'won'
        this.convoy()
        if (ticks%5===0) this.unload()
    }
  }
}
