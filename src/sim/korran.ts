import type { Attacker, KorranLevel } from '../data/rules'
import { step, type Entity } from './entity'
import type { Mission } from './mission'
import type { Goal, Spawn } from './operation'

const orders = {
  redDust:'Restore refining at Cinder Wash. Build a Refinery by the near seam. Spend Spice or build a Vault before storage fills. Screen the crawler with Raiders. The Rolling Forge can redeploy on rock at the fork; production pauses in transit.',
  tollOfIron:'Silence both jammers (J) at Needle Cut. Roll the Forge between passes to replace Raiders. Once both trucks fall, hold a fighter within 3 tiles of the beacon (B) with no armed enemy that close for 25 straight seconds. A Forge cannot hold B.',
  lastTrain:'Get the tenders east along Ash Causeway. Trucks leave at 18, 24 and 30 seconds. Train a Spur Wagon at the Forge and face it northeast beside the road. Right-click a tender with a Rig to share damage within 2 tiles. Escort all three to E; two must arrive.',
  boneMarket:'Destroy the impound depot (D) at Scrapper’s Bowl. Also free both workshops (W), or earn 300 credits from the powered Mill. Keep a fighter within 3 tiles of each W without armed enemies that close for 10 continuous seconds. Columns keep coming if you need salvage.',
  twoReceipts:'Copy both pledges at Ledger Steps. Screen the rock between archives (A). Gantry tooling lets the Forge train Breach Sleds to remove guns without splash. Right-click each A with an Engineer; replace at Barracks with a Mast. Armed raiders within 3 tiles sabotage copies.',
  defaultDebt:'Break both batteries (X) at the Chainworks. Brace Sleds 3–7 tiles out. Move cover east for the reserves. Protect the shelter (S) and bring an Escort Rig within 3 tiles after both guns fall. Replace Rigs at the Convoy Pool. Reach patrols (P) with fighters.',
  rearGuard:'Keep Black Switchback open to the south. Transports leave at 20, 36, 52 and 68 seconds. Face one wagon north at the rear and the other east at the bend; pack to change arcs. Escort all four to E; three must arrive. You can redirect trucks.',
  witnessStones:'Broadcast the gauges from Salt Tribunal. Right-click relays (V) with Engineers. Hold two together for 45 straight seconds. Aim wagons down separate approaches. Stop reclaim Engineers (!) before their five-second breach; recapture lost relays.',
  charterGate:'Break the enforcement hub (H) at Charter Gate. Train Sleds at the Forge, then roll it east or reinforce from home. Escort the ledger truck (L) to the tribunal (T). A powered Convoy Pool replaces lost trucks. Protect T through the vote.'
}

const aftermath = {
  redDust:'Cinder Reach has fuel again. Meridian wants the promised tolls collected at Needle Cut.',
  tollOfIron:'The toll rolls are in. Veyra has opened the Water Road; pull the tenders out before the eastern refinery falls.',
  lastTrain:'The refinery is gone, but the pumps still run. Meridian has seized our workshops against the shortfall.',
  boneMarket:'The impound is broken. Two receipts for the same well point to Ledger Steps.',
  twoReceipts:'Both seals are genuine. Meridian pledged our draw twice, then sent its batteries to collect from the clans.',
  defaultDebt:'The clan crews have relief. They will hear our case if we bring the original gauges and the witnesses.',
  rearGuard:'Veyra chased the command posts. The witnesses took the southern road to Salt Tribunal.',
  witnessStones:'Every settlement heard the readings. Take the ledger to Charter Gate for the vote.',
  charterGate:'The clans grant Cinder Reach a water share and keep the wells in their own hands. The first entry in the new ledger is a delivery, not a debt.'
}

const alive = (u:Entity) => u.hp>0
const hp = (u:Entity) => `${Math.max(0,Math.ceil(100*u.hp/u.max))}%`
const count = (label:string,n:number,total:number,text:string):Goal =>
  ({label,value:`${n}/${total}`,done:n>=total,text})
const salvageQuota = 300
const liberationTicks = 10/step

export class Korran {
  private sites:Entity[] = []
  private guns:Entity[]
  private depot?:Entity
  private original?:Entity
  private raiders:Entity[] = []
  private lostRaider = false
  private trucks:Entity[] = []
  private departed = 0
  private escaped = 0
  private nextTruck = 0
  private ledger?:Entity
  private delivered = false
  private replacement = 0
  private sweeps:Entity[][] = []
  private explainedWrecks = false
  private liberation = [0,0]
  private lockedLost = false
  private waves = 0
  private nextWave:number
  private reserve = false
  private team?:{engineer:Entity,target:Entity,breach:number}
  private reclaim = 0
  private elapsed = 0
  private alertUntil = 0
  private message = ''

  constructor(readonly level:KorranLevel, private sim:Mission, private spawn:Spawn, private exits:(u:Entity)=>number[]) {
    for (const [kind,p] of level.start) spawn(kind,p,false)
    this.guns = level.turrets.map(p=>spawn('turret',p,true))
    for (const [kind,p] of level.sentries) spawn(kind,p,true).sentryPost = p
    this.nextWave = level.patrol.first
    const [first,...rest] = level.sites
    switch (level.id) {
      case 'redDust': break
      case 'tollOfIron':
        this.raiders = sim.units.filter(u=>!u.hostile && u.kind==='raider')
        this.sites = [spawn('radio',first,false),...rest.map(p=>spawn('truck',p,true))]
        break
      case 'lastTrain':
      case 'rearGuard':
        this.sites = [spawn('shelter',first,false)]
        this.trucks = rest.map(p=>spawn('truck',p,false))
        this.nextTruck = level.id==='lastTrain' ? 18 : 20
        break
      case 'boneMarket':
        this.depot = spawn('depot',level.depot,true)
        this.sites = level.sites.map(p=>spawn('workshop',p,false))
        break
      case 'twoReceipts':
      case 'witnessStones':
        this.original = sim.find('engineer')
        this.sites = level.sites.map(p=>spawn('valve',p,true))
        break
      case 'defaultDebt':
        this.sites = [spawn('shelter',first,false),...rest.map(p=>spawn('workshop',p,false))]
        break
      case 'charterGate':
        this.depot = spawn('bunker',level.depot,true)
        this.sites = [spawn('radio',first,false),...rest.slice(0,2).map(p=>spawn('workshop',p,false))]
        this.ledger = spawn('truck',rest[2],false)
    }
    this.announce(this.briefing.split('. ')[0]+' · O for orders')
  }

  get briefing() { return orders[this.level.id] }
  get victory() {
    const route = this.level.id!=='boneMarket' ? '' : this.freed===2 ? 'Both workshops won their freedom. ' : 'The Mill paid the debt. '
    return route+aftermath[this.level.id]
  }
  get defeat() {
    if (!alive(this.sim.hq)) return 'Headquarters fell. The pumps at Cinder Reach have lost their command.'
    switch (this.level.id) {
      case 'tollOfIron': return 'The beacon went dark. Needle Cut is beyond our reach.'
      case 'lastTrain': return 'Too few tenders survived to keep the pumps running.'
      case 'twoReceipts': return 'An archive was destroyed. One receipt cannot prove the double pledge.'
      case 'defaultDebt': return 'The shelter fell before relief arrived.'
      case 'rearGuard': return 'Too few witnesses escaped the switchback.'
      case 'witnessStones': return 'Only one gauge remains. The clans cannot verify the claim.'
      case 'charterGate': return 'The tribunal fell before the water share could be ratified.'
      default: return 'The supply line to Cinder Reach is broken.'
    }
  }
  get focus() {
    if (!alive(this.sim.hq)) return this.sim.hq
    if (this.sim.result==='lost') return this.sites.find(u=>!alive(u)) ?? this.trucks.find(u=>!alive(u))
    if (this.level.id==='boneMarket') return this.depot
    return this.sites[0] ?? this.original
  }
  get alert() { return this.sim.time<this.alertUntil ? this.message : '' }
  private announce(text:string) {
    this.message = text
    this.alertUntil = this.sim.time+8
  }
  private get held() { return this.sites.filter(u=>alive(u) && u.captured) }
  private get jammers() { return this.sites.slice(1).filter(alive).length }
  private get batteries() { return this.guns.filter(alive).length }
  private get needed() { return this.trucks.length-1 }
  waiting(u:Entity) {
    const index = this.trucks.indexOf(u)
    return index>=0 && index<this.departed && alive(u) && (!u.order || u.order.type==='stop' || u.order.type==='hold')
  }
  private get freed() { return this.liberation.filter(n=>n===liberationTicks).length }
  private get debtPaid() { return this.freed===2 || this.sim.salvage>=salvageQuota }
  private get relieved() {
    return !this.batteries && alive(this.sites[0]) && this.near(this.sites[0]).some(u=>u.kind==='escortRig' && !u.hostile)
  }
  private near(site:Entity) {
    return this.sim.units.filter(u=>alive(u) && site.gap(u.cx,u.cy)<=3)
  }
  private controls(site:Entity) {
    const nearby = this.near(site)
    return nearby.some(u=>u.fighter) && !nearby.some(u=>u.hostile && u.weapon)
  }
  get music() {
    switch (this.level.id) {
      case 'redDust': return Math.min(1,this.sim.delivered/700)
      case 'tollOfIron': return 1-this.jammers/2
      case 'lastTrain': return this.escaped/3
      case 'boneMarket': return Math.min(1,Math.max(this.freed/2,this.sim.salvage/salvageQuota))
      case 'twoReceipts': return this.held.length/2
      case 'defaultDebt': return 1-this.batteries/2
      case 'rearGuard': return this.departed/4
      case 'witnessStones': return this.held.length/3
      case 'charterGate': return this.depot!.hp>0 ? 0 : !this.delivered ? .35 : this.reserve ? 1 : .65
    }
  }
  get optional() {
    switch (this.level.id) {
      case 'redDust': return `Keep the first crawler · ${this.original ? hp(this.original) : 'awaiting Refinery'}`
      case 'tollOfIron': return `Lose no Raiders · ${this.lostRaider ? 'missed' : 'intact'}`
      case 'lastTrain':
      case 'rearGuard': return `Save all transports · ${this.escaped}/${this.trucks.length} safe · ${this.trucks.length-this.escaped-this.trucks.filter(alive).length} lost`
      case 'boneMarket': return `Keep both workshops intact · ${this.sites.filter(alive).length}/2`
      case 'twoReceipts': return `Keep the original Engineer · ${hp(this.original!)}`
      case 'defaultDebt': return `Reach both stranded patrols · ${this.held.length}/2`
      case 'witnessStones': return `Hold all gauge relays · ${this.held.length}/3`
      case 'charterGate': return `Retain gate outposts · ${this.sites.slice(1).filter(alive).length}/2`
    }
  }
  get goals():[Goal,Goal] {
    const timer = (label:string,seconds:number,text:string) => ({
      label,value:`${Math.ceil(Math.max(0,seconds-this.elapsed*step))}s`,text,done:this.elapsed*step>=seconds
    })
    const depot = (label:string,text:string) => ({label,text,value:hp(this.depot!),done:!alive(this.depot!)})
    switch (this.level.id) {
      case 'redDust': return [
        count('Spice',this.sim.delivered,700,'Deliver 700 Spice; spend or expand storage'),
        count('Sweeps',this.sweeps.filter(group=>!group.some(alive)).length,2,'Clear both Veyra sweeps')
      ]
      case 'tollOfIron': return [
        count('Jammers',2-this.jammers,2,'Destroy both jamming trucks (J)'),
        timer('Beacon',25,'Keep B intact and uncontested with a fighter for 25s')
      ]
      case 'lastTrain':
      case 'rearGuard': {
        const waiting = this.trucks.filter(u=>this.waiting(u)).length
        const scheduled = this.departed<this.trucks.length
        const status = scheduled ? `${Math.ceil(this.nextTruck-this.sim.time)}s` : String(this.trucks.filter(alive).length)
        return [
          count('Safe',Math.min(this.escaped,this.needed),this.needed,`Escort at least ${this.needed} transports to E`),
          {label:scheduled ? 'Next' : 'Remaining',value:waiting ? `${status} · ${waiting} waiting` : status,
            done:!this.trucks.some(alive),text:waiting ? 'Send waiting transports (!) to E' : 'Account for every truck at the exit or in battle'}
        ]
      }
      case 'boneMarket': {
        const status = this.sites.map((site,i)=>this.liberation[i]===liberationTicks ? 'free' :
          !alive(site) ? 'lost' : `${Math.ceil((liberationTicks-this.liberation[i])*step)}s`)
        const salvage = `${this.sim.salvage}/${salvageQuota}`
        return [{
          label:this.lockedLost ? 'Salvage' : 'W or Mill',
          value:this.lockedLost ? salvage : `${this.freed}/2 · ${this.sim.salvage}`,
          done:this.debtPaid,
          text:`Workshops: N ${status[0]}, S ${status[1]} ${this.lockedLost ? '· must earn' : 'or earn'} ${salvage} salvage`
        },depot('Impound','Destroy the impound depot (D)')]
      }
      case 'twoReceipts': return [count('Archives',this.held.length,2,'Capture both archives intact (A)'),
        timer('Copy',30,'Protect both archives for 30s of clear transmission')]
      case 'defaultDebt': return [
        count('Batteries',2-this.batteries,2,'Break both collection batteries (X)'),
        {label:'Shelter',value:hp(this.sites[0]),text:'Protect S and bring an Escort Rig within 3 tiles',done:this.relieved}
      ]
      case 'witnessStones': return [count('Relays',Math.min(2,this.held.length),2,'Take two intact relays (V) with Engineers'),
        timer('Signal',45,'Hold two together for 45s; stop reclaim teams (!)')]
      case 'charterGate': return [
        depot('Hub','Destroy the enforcement hub (H)'),
        this.delivered ? timer('Vote',40,'Protect the tribunal (T) for 40s') :
          {label:'Ledger',value:this.ledger ? hp(this.ledger) : 'Refit',done:false,text:'Protect T and bring the ledger truck (L) within 3 tiles'}
      ]
    }
  }
  symbol(u:Entity) {
    if (this.level.id==='boneMarket' && u.kind==='wagon') return u.packed ? 'g' : 'G'
    if (u===this.team?.engineer) return '!'
    if (u===this.ledger) return 'L'
    if (u===this.depot) return u.kind==='bunker' ? 'H' : 'D'
    if (this.guns.includes(u) && this.level.id==='defaultDebt') return 'X'
    if (this.trucks.includes(u)) return this.waiting(u) ? '!' : 'T'
    if (!this.sites.includes(u)) return ''
    switch (this.level.id) {
      case 'tollOfIron': return u.hostile ? 'J' : 'B'
      case 'lastTrain':
      case 'rearGuard': return 'E'
      case 'twoReceipts': return 'A'
      case 'witnessStones': return 'V'
      case 'boneMarket': return 'W'
      case 'defaultDebt': return u.kind==='shelter' ? 'S' : u.captured ? '✓' : 'P'
      case 'charterGate': return u.kind==='radio' ? 'T' : 'O'
      default: return ''
    }
  }
  canCapture(u:Entity) { return this.sites.includes(u) && u.kind==='valve' && alive(u) && !u.captured }
  capture(u:Entity) {
    if (!this.canCapture(u)) return false
    u.captured = true
    this.sim.lastTarget = u
    this.announce(this.level.id==='twoReceipts' ? 'Archive secured · keep enemy saboteurs back' : 'Relay live · watch for reclaim teams (!)')
    return true
  }

  // Spawn on the approach, never on a building or a reserved movement edge.
  private wave(lane:number,roster:Attacker[],target?:Entity,engineer=false) {
    const [entry,...via] = this.level.routes[lane]
    const {cell,x,y,cols,rows,terrain} = this.level.grid
    const busy = new Set(this.sim.blocked)
    for (const u of this.sim.units) {
      busy.add(u.p)
      if (u.next!==undefined) {
        busy.add(u.next)
        busy.add(cell(x(u.p),y(u.next)))
        busy.add(cell(x(u.next),y(u.p)))
      }
    }
    const spots:number[] = []
    for (let dx=-2;dx<=2;dx++) for (let dy=-2;dy<=2;dy++) {
      if (x(entry)+dx<0 || x(entry)+dx>=cols || y(entry)+dy<0 || y(entry)+dy>=rows) continue
      const p = cell(x(entry)+dx,y(entry)+dy)
      if (!busy.has(p) && terrain(p)!=='ridge') spots.push(p)
    }
    if (spots.length<roster.length+Number(engineer)) return
    if (engineer && target) {
      const tech = this.spawn('engineer',spots.pop()!,true)
      tech.setOrder({type:'move',p:target.p})
      this.team = {engineer:tech,target,breach:0}
    }
    return roster.map((kind,i)=>{
      const u = this.spawn(kind,spots[i],true)
      u.queue = via.map(p=>({type:'advance',p}))
      if (target) u.queue.push({type:'advance',p:target.p})
      u.finish()
      return u
    })
  }

  private dispatch() {
    const {id,patrol} = this.level
    const n = this.waves
    if (id==='redDust' && n>=2 || id==='lastTrain' && n>=3 || id==='rearGuard' && n>=5 ||
        id==='charterGate' && !alive(this.depot!)) return
    if (this.sim.time<this.nextWave || this.sim.units.filter(u=>u.attacker).length+patrol.roster.length>patrol.limit) return
    let lane = n%2
    if (id==='rearGuard' || id==='twoReceipts' || id==='defaultDebt' || id==='witnessStones') {
      const routes = this.level.routes
      if (this.sim.routeDefenses(routes[lane])>this.sim.routeDefenses(routes[1-lane]) &&
          routes[1-lane].every(p=>!this.sim.blocked.has(p))) lane = 1-lane
    }
    let target:Entity | undefined
    let message = ''
    switch (id) {
      case 'redDust': message = `Veyra sweep ${n+1} · screen your crawler`; break
      case 'tollOfIron': {
        const strength = this.level.routes.map(route=>this.sim.units.filter(u=>u.fighter &&
          this.level.grid.distance(route[1],u.p)<10).length)
        if (strength[0]!==strength[1]) lane = strength[0]<strength[1] ? 0 : 1
        target = this.sites[0]
        message = 'Counterattack on the beacon'
        break
      }
      case 'lastTrain':
      case 'rearGuard':
        target = this.trucks.find(alive)
        message = id==='rearGuard' && !lane ? 'Rear attack · shield departing transports' : 'Ambush on the road'
        break
      case 'boneMarket':
        target = alive(this.sites[lane]) ? this.sites[lane] : this.sites.find(alive) ?? this.sim.hq
        message = this.debtPaid ? 'Repossession column · finish D' :
          this.lockedLost ? 'Recovery column · power the Mill' : 'Repossession column · defend W'
        break
      case 'twoReceipts': target = this.held[0] ?? this.sites[lane]; message = 'Archive saboteurs inbound'; break
      case 'defaultDebt': target = this.sites[0]; message = 'Collectors advancing on S'; break
      case 'witnessStones': target = this.held[lane] ?? this.sites[lane]; message = 'Meridian moving on the relays'; break
      case 'charterGate': target = this.sites[lane+1]; message = 'Meridian moving on the gate'; break
    }
    const group = this.wave(lane,patrol.roster,target)
    if (group) {
      this.waves++
      if (id==='redDust') this.sweeps.push(group)
      this.nextWave = this.sim.time+patrol.interval
      const direction = id==='rearGuard' ? ['north','east'] : id==='defaultDebt' ? ['south','north'] : ['north','south']
      this.announce(`${message} · ${direction[lane]}`)
    }
  }

  private impound() {
    for (const [i,site] of this.sites.entries()) {
      // A freed workshop can still be destroyed, costing only the commendation.
      if (this.liberation[i]===liberationTicks) continue
      if (!alive(site) && !this.lockedLost) {
        this.lockedLost = true
        if (!this.debtPaid) this.announce('Workshop lost · power the Mill to earn 300 salvage instead')
      }
      this.liberation[i] = alive(site) && this.controls(site) ? this.liberation[i]+1 : 0
      if (this.liberation[i]===liberationTicks) this.announce(`${i ? 'South' : 'North'} workshop free · ${this.freed}/2`)
    }
    if (!alive(this.depot!) && this.debtPaid) return 'won'
    this.dispatch()
  }

  private convoy() {
    const exit = this.sites[0]
    if (this.departed<this.trucks.length && this.sim.time>=this.nextTruck) {
      const u = this.trucks[this.departed++]
      if (alive(u) && exit.gap(u.cx,u.cy)>2) {
        if (!u.order) {
          u.setOrder({type:'move',p:exit.p})
          this.announce('Transport departing · escort to E')
        } else if (this.waiting(u)) this.announce('Transport waiting (!) · send to E')
      }
      this.nextTruck += this.level.id==='lastTrain' ? 6 : 16
    }
    for (const u of this.trucks) if (alive(u) && exit.gap(u.cx,u.cy)<=2) {
      this.escaped++
      u.hp = 0
      this.sim.units = this.sim.units.filter(v=>v!==u)
      this.announce(`Transport clear · ${this.escaped} safe`)
    }
    if (this.escaped+this.trucks.filter(alive).length<this.needed) return 'lost'
    if (!this.trucks.some(alive)) return 'won'
  }

  private archives(ticks:number) {
    if (!this.sites.every(alive)) return 'lost'
    const held = this.held
    const breached = held.filter(site=>this.near(site).some(u=>u.hostile && u.mobile && u.weapon))
    if (breached.length) {
      if (ticks%20===0) {
        for (const site of breached) site.hp -= 16
        this.announce('Sabotage! Clear enemies within 3 tiles of A')
        if (!this.sites.every(alive)) return 'lost'
      }
    } else if (held.length===2 && ++this.elapsed*step>=30) return 'won'
  }

  private broadcast() {
    if (this.sites.filter(alive).length<2) return 'lost'
    if (this.team) {
      const {engineer,target} = this.team
      if (!alive(engineer) || !alive(target)) this.team = undefined
      else if (target.gap(engineer.cx,engineer.cy)<=2) {
        if (++this.team.breach*step>=5) {
          target.captured = false
          this.team = undefined
          this.sim.units = this.sim.units.filter(u=>u!==engineer)
          engineer.hp = 0
          this.announce('Relay reclaimed · send another Engineer')
        } else this.announce(`Stop the breach (!) · ${Math.ceil(5-this.team.breach*step)}s`)
      } else if (!engineer.order) engineer.setOrder({type:'move',p:target.p})
    }
    const held = this.held
    if (!this.team && held.length && this.sim.time>=this.reclaim &&
        this.sim.units.filter(u=>u.attacker).length+2<=this.level.patrol.limit) {
      const defenders = (site:Entity) => this.near(site).filter(u=>u.fighter).length
      const target = held.sort((a,b)=>defenders(a)-defenders(b))[0]
      if (this.wave(this.level.grid.y(target.p)<18 ? 0 : 1,['raider','rifle'],target,true)) {
        this.reclaim = this.sim.time+28
        this.announce('Reclaim Engineer (!) heading for the weakest relay')
      }
    }
    this.elapsed = held.length>=2 ? this.elapsed+1 : 0
    if (this.elapsed*step>=45) return 'won'
  }

  private relief() {
    const [shelter,...posts] = this.sites
    if (!alive(shelter)) return 'lost'
    for (const post of posts) if (alive(post) && !post.captured && this.near(post).some(u=>u.fighter)) {
      const exit = this.exits(post)[0]
      if (exit===undefined) continue
      post.captured = true
      this.spawn('raider',exit,false)
      this.announce('Stranded patrol recovered · Raider ready')
    }
    if (this.batteries<2 && !this.reserve) {
      this.reserve = !!this.wave(0,['raider','raider','rocket'],shelter)
      if (this.reserve) this.announce('Reserve column from the southeast · cover S')
    }
    if (this.relieved) return 'won'
  }

  private ratify() {
    const tribunal = this.sites[0]
    if (!alive(tribunal)) return 'lost'
    if (!this.delivered) {
      if (this.ledger && !alive(this.ledger)) {
        this.ledger = undefined
        this.replacement = this.sim.time+15
        this.announce('Ledger truck lost · power the Convoy Pool for a replacement')
      }
      if (!this.ledger && this.sim.time>=this.replacement) {
        const pool = this.sim.find('motorPool')
        const exit = pool?.operational && pool.powered ? this.exits(pool)[0] : undefined
        if (exit!==undefined) {
          this.ledger = this.spawn('truck',exit,false)
          this.announce('Replacement ledger truck ready at the Convoy Pool')
        }
      }
      if (alive(this.depot!) || !this.ledger || tribunal.gap(this.ledger.cx,this.ledger.cy)>3) return
      this.delivered = true
      this.announce('Ledger lodged · Meridian attacks from both ends in 10s!')
    }
    this.elapsed++
    if (!this.reserve && this.elapsed*step>=10) {
      for (const lane of [0,1]) {
        const group = this.wave(lane,['rocket','raider','rifle','rocket'])
        for (const u of group ?? []) {
          u.queue = []
          u.setOrder({type:'attack',target:tribunal})
        }
      }
      this.reserve = true
      this.announce('Last attack · intercept the rockets before they reach T')
    }
    if (this.elapsed*step>=40) return 'won'
  }

  update(ticks:number):Mission['result'] {
    if (!alive(this.sim.hq)) return 'lost'
    if (this.level.id==='boneMarket') return this.impound()
    this.dispatch()
    switch (this.level.id) {
      case 'redDust':
        this.original ??= this.sim.find('crawler')
        if (!this.explainedWrecks && this.sweeps.length && !this.sweeps[0].some(alive)) {
          this.explainedWrecks = true
          this.announce('Powered Mill pays 50 per vehicle automatically · right-click a wreck with a damaged Raider for repair')
        }
        if (this.sim.delivered>=700 && this.sweeps.length===2 && this.sweeps.every(group=>!group.some(alive))) return 'won'
        break
      case 'tollOfIron': {
        const beacon = this.sites[0]
        if (!alive(beacon)) return 'lost'
        if (!this.lostRaider) {
          this.lostRaider = this.raiders.some(u=>!alive(u))
          this.raiders = this.sim.units.filter(u=>u.kind==='raider' && !u.hostile)
        }
        if (this.jammers) return
        if (!this.reserve) {
          this.reserve = true
          this.nextWave = this.sim.time
        }
        this.elapsed = this.controls(beacon) ? this.elapsed+1 : 0
        if (this.elapsed*step>=25) return 'won'
        break
      }
      case 'lastTrain':
      case 'rearGuard': return this.convoy()
      case 'twoReceipts': return this.archives(ticks)
      case 'defaultDebt': return this.relief()
      case 'witnessStones': return this.broadcast()
      case 'charterGate': return this.ratify()
    }
  }
}
