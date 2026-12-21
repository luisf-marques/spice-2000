import type { Level } from '../data/rules'
import type { Entity } from './entity'
import type { Mission } from './mission'
import type { Goal, Spawn } from './operation'

type Chapter = Extract<Level,{finale:true}>
type Column = {post:Entity, destination:number, departure:number, moving:boolean}

export class Finale {
  readonly primary:Entity
  private columns:Column[] = []
  private valves:Entity[] = []
  private patrol:Entity[] = []
  private nextPatrol = 0
  private nextRecapture = 0
  private team?: {engineer:Entity, target:Entity, started?:number}
  private decoy?:Entity
  private deployed = false
  private loss?:Entity

  constructor(private level:Chapter, private sim:Mission, private spawn:Spawn,
      private exits:(u:Entity)=>number[], private announce:(message:string)=>void) {
    if (level.id==='longWithdrawal') {
      this.columns = level.columns.map(({start,destination,departure})=>{
        const post = spawn('truck',start,true)
        post.hp = post.max = 300
        for (const kind of ['raider','rifle'] as const) {
          const escort = spawn(kind,this.exits(post)[0],true)
          escort.setOrder({type:'escort',target:post})
        }
        return {post,destination,departure,moving:false}
      })
      this.primary = this.columns[0].post
      this.decoy = spawn('truck',level.decoy,true)
      this.decoy.setOrder({type:'move',p:level.grid.cell(42,27)})
    } else {
      spawn('radio',level.radio,false)
      if (level.id==='nineKeys') {
        this.primary = spawn('relay',level.transmitter,true)
        this.valves = level.valves.map(p=>spawn('valve',p,true))
      } else {
        spawn('eastHQ',level.eastHQ,false)
        spawn('link',level.link,true)
        this.primary = spawn('works',level.works,true)
      }
    }
  }

  get briefing() {
    switch (this.level.id) {
      case 'longWithdrawal': return 'Stop Korran at Split Escarpment. A powered Survey Hangar identifies the two command trucks (C) and the decoy (X). Intercept with Lancers or siege the camps later. Meridian cut off Korran’s credit: the depot has only three patrols left.'
      case 'nineKeys': return 'End Meridian’s toll at Nine Gates. Right-click valve houses (V) with an Engineer. Hold two together and destroy the central transmitter (R). Protect captured valves from enemy Engineers. Select a Council Lodge to call a clan patrol. Avoid siege fire near valves.'
      case 'commonMeasure': return 'Reunite Veyra at Headwaters. West and east spend separate credits and power until a combat unit reaches the southern link (L). Destroy the northern bunker (B), then right-click the intact headworks (W) with an Engineer. Keep at least one HQ alive. Avoid shelling the works.'
    }
  }
  get victory() {
    switch (this.level.id) {
      case 'longWithdrawal': return 'Korran cannot regroup. Orders left on the plateau show Meridian buying exclusive pumping rights at Nine Gates.'
      case 'nineKeys': return 'The clans vote to share the draw. Meridian’s last guards have joined Korran at the headworks.'
      case 'commonMeasure': return 'The clans open the headworks. The first convoy carries a gauge from every well. Ilyen takes its chartered share and sends the rest onward. House Veyra’s campaign is complete.'
    }
  }
  get defeat() {
    if (this.level.id==='longWithdrawal') return 'HQ fell. Korran has a rally point on the plateau.'
    if (this.level.id==='nineKeys') return this.sim.hq.hp<=0 ? 'HQ fell. Meridian keeps its toll rights.' : 'Too few intact valve houses remain to restore the charter.'
    return this.primary.hp<=0 ? 'The headworks were destroyed. The clans cannot open the wells.' : 'Both commands fell. The headworks remain contested.'
  }
  get focus() { return this.loss ?? this.sim.lastTarget ?? this.primary }
  private get held() { return this.valves.filter(u=>u.hp>0 && u.captured) }
  get linked() { return !!this.sim.find('link')?.captured }
  get surveyed() {
    const site = this.sim.find('hangar')
    return !!site?.operational && site.powered && this.sim.radarOnline
  }
  get routes() { return this.surveyed ? this.columns.filter(c=>c.post.hp>0 && c.post.kind==='truck') : [] }
  warnRaid() {
    this.announce(this.sim.hq.hp>0 && this.sim.find('eastHQ') ? 'Bunker mobilizing · Both commands under attack!' :
      'Bunker mobilizing · Defend the remaining HQ!')
  }
  symbol(u:Entity) {
    if (u===this.decoy) return this.surveyed ? 'X' : '?'
    if (this.columns.some(c=>c.post===u)) return u.kind==='camp' || this.surveyed ? 'C' : '?'
    if (u===this.team?.engineer) return '!'
    return ''
  }
  get optional() {
    if (this.level.id==='longWithdrawal') return this.deployed ? 'Interception missed · A command post deployed' :
      this.columns.every(c=>c.post.hp<=0) ? 'Both posts intercepted' : 'Intercept both before either deploys'
    if (this.level.id==='nineKeys') return `Restore all three valves (${this.held.length}/3)`
    return `Preserve both commands (${Number(this.sim.hq.hp>0)+Number(!!this.sim.find('eastHQ'))}/2)`
  }
  get goals():[Goal,Goal] {
    if (this.level.id==='longWithdrawal') {
      const goal = (c:Column,label:string) => ({
        label,done:c.post.hp<=0,text:`Disable the ${label.toLowerCase()} command post or its camp`,
        value:c.post.hp<=0?'Down':c.post.kind==='camp'?'Fortified':c.moving?'Moving':`${Math.ceil(c.departure-this.sim.time)}s`
      })
      return [goal(this.columns[0],'North'),goal(this.columns[1],'South')]
    }
    if (this.level.id==='nineKeys') return [
      {label:'Valves',value:`${this.held.length}/3`,text:'Hold at least two intact valve houses together',done:this.held.length>=2},
      {label:'Toll',value:this.primary.hp>0?'Online':'Down',text:'Destroy the toll transmitter',done:this.primary.hp<=0}
    ]
    const bunker = this.sim.find('bunker')
    return [
      {label:'Link',value:this.linked?'United':'Split',text:'Bring a combat unit to the southern link',done:this.linked},
      {label:bunker?'Bunker':'Works',value:bunker?'Online':this.primary.captured?'Shared':'Transfer',
        text:bunker?'Destroy the bunker, then hand over the headworks':'Transfer the intact headworks with an Engineer',done:this.primary.captured}
    ]
  }
  canCapture(u:Entity) {
    return u.hp>0 && !u.captured && (this.valves.includes(u) ||
      (u.kind==='works' && this.linked && !this.sim.find('bunker')))
  }
  capture(u:Entity) {
    if (!this.canCapture(u)) return false
    u.captured = true
    this.sim.lastTarget = u
    if (u.kind==='valve') {
      this.nextRecapture = Math.max(this.nextRecapture,this.sim.time+8)
      this.announce(`Valve secured · ${this.held.length}/3 held · Watch for recapture teams`)
    }
    return true
  }
  get patrolError() {
    const lodge = this.sim.find('lodge')
    if (!lodge?.operational || !lodge.powered || !this.sim.radarOnline) return 'Needs powered Lodge and Mast'
    if (!this.sim.find('radio')) return 'Clan radio lost'
    if (this.patrol.some(u=>u.hp>0)) return 'Patrol active'
    if (this.sim.time<this.nextPatrol) return `Ready in ${Math.ceil(this.nextPatrol-this.sim.time)}s`
    return ''
  }
  callPatrol() {
    if (this.patrolError) return this.patrolError
    const exits = this.exits(this.sim.find('radio')!)
    if (exits.length<3) return 'Clear the clan radio exits'
    this.patrol = (['rifle','rocket','guard'] as const).map((kind,i)=>this.spawn(kind,exits[i],false))
    this.nextPatrol = this.sim.time+75
    this.announce('Clan patrol ready at the radio (A) · F2 selects all fighters')
    return ''
  }
  private withdrawal() {
    for (const c of this.columns) {
      const u = c.post
      if (u.hp<=0 || u.kind==='camp' || this.sim.time<c.departure) continue
      if (!c.moving) {
        c.moving = true
        this.announce(`${c===this.columns[0]?'North':'South'} column moving east!`)
      }
      if (u.order || u.next!==undefined) continue
      if (this.level.grid.distance(u.p,c.destination)>2) {
        u.setOrder({type:'move',p:c.destination})
        continue
      }
      const site = [u.p,...this.exits(u)].find(p=>this.sim.canDeploy(p,u))
      if (site===undefined) continue
      this.deployed = true
      u.hp = 0
      this.sim.units = this.sim.units.filter(v=>v!==u)
      c.post = this.spawn('camp',site,true)
      for (const guard of this.sim.units) {
        if (guard.order?.type==='escort' && guard.order.target===u)
          guard.setOrder({type:'escort',target:c.post})
      }
      const gun = this.exits(c.post)[0]
      if (gun!==undefined) this.spawn('turret',gun,true)
      this.announce('Command post fortified · Bring siege weapons to the plateau')
    }
    if (this.columns.every(c=>c.post.hp<=0)) {
      this.sim.lastTarget = this.columns.find(c=>!this.sim.units.includes(c.post) && c.post.hit>0)?.post ?? this.primary
      return 'won'
    }
  }
  private recapture() {
    const depot = this.sim.find('depot')
    if (this.team) {
      const {engineer,target} = this.team
      if (engineer.hp<=0 || target.hp<=0) this.team = undefined
      else if (target.gap(engineer.cx,engineer.cy)<=1.5) {
        if (this.team.started===undefined) {
          this.team.started = this.sim.time
          engineer.setOrder({type:'hold'})
          this.announce('Valve breach · Stop the marked Engineer within 5 seconds!')
        }
        if (this.sim.time-this.team.started<5) return
        target.captured = false
        engineer.hp = 0
        this.sim.units = this.sim.units.filter(u=>u!==engineer)
        this.team = undefined
        this.announce('Valve retaken by Meridian · Send an Engineer to reclaim it')
      } else if (!engineer.order) engineer.setOrder({type:'move',p:target.p})
      return
    }
    if (!depot || this.sim.time<this.nextRecapture || !this.held.length) return
    const exits = this.exits(depot)
    if (exits.length<3) return
    const cover = (v:Entity)=>this.sim.units.filter(u=>u.fighter && v.gap(u.cx,u.cy)<6).length
    const target = this.held.sort((a,b)=>cover(a)-cover(b))[0]
    const engineer = this.spawn('engineer',exits[0],true)
    engineer.setOrder({type:'move',p:target.p})
    for (const p of exits.slice(1,3)) this.spawn('raider',p,true).setOrder({type:'escort',target:engineer})
    this.team = {engineer,target}
    this.nextRecapture = this.sim.time+38
    this.announce(`Meridian Engineer (!) heading to the ${['north','south','east'][this.valves.indexOf(target)]} valve`)
  }
  update():Mission['result'] {
    if (this.sim.hq.hp<=0 && !this.sim.find('eastHQ')) {
      this.loss = this.sim.hq
      return 'lost'
    }
    if (this.level.id==='longWithdrawal') return this.withdrawal()
    if (this.level.id==='nineKeys') {
      if (this.valves.filter(u=>u.hp>0).length<2) {
        this.loss = this.valves.find(u=>u.hp<=0)
        return 'lost'
      }
      this.recapture()
      if (this.held.length>=2 && this.primary.hp<=0) return 'won'
      return
    }
    if (this.primary.hp<=0) {
      this.loss = this.primary
      return 'lost'
    }
    const link = this.sim.find('link')!
    if (!link.captured && this.sim.units.some(u=>u.fighter && link.gap(u.cx,u.cy)<=2)) {
      link.captured = true
      this.announce('Link restored · Both commands now share power and credits')
    }
    if (this.primary.captured && link.captured && !this.sim.find('bunker')) return 'won'
  }
}
