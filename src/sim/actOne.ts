import type { CampaignLevel as Level } from '../data/rules'
import type { Mission } from './mission'

type Chapter = Exclude<Level,{operation:true}|{korran:true}>

export class ActOne {
  private signal: 'waiting' | 'holding' | 'lost' = 'waiting'
  private recovered = false
  private firstShipment = false
  private message = ''
  private until = 0

  constructor(private level:Chapter, private sim:Mission) {
    this.announce(this.briefing.split('. ')[0] + ' · O for orders',10)
  }

  private announce(message:string, duration = 6) {
    this.message = message
    this.until = this.sim.time+duration
  }
  get alert() { return this.sim.time<this.until ? this.message : '' }
  get dispatch() {
    if (this.level.id==='spiceWar' && !this.recovered && this.sim.find('depot')) return this.level.dispatch
  }

  update() {
    const s = this.sim
    switch (this.level.id) {
      case 'firstLight':
        if (s.delivered && !this.firstShipment) {
          this.firstShipment = true
          this.announce('First shipment sold · Ilyen’s repair crews are at work')
        }
        break
      case 'brokenSignal':
        if (this.signal==='lost' || (s.find('relay') && s.find('depot'))) return
        if (!s.radarOnline) {
          this.signal = 'lost'
          this.announce('Radar contact lost · Finish clearing the Water Road')
        } else if (this.signal==='waiting') {
          this.signal = 'holding'
          this.announce('Convoy in contact · Keep radar powered until the road is clear')
        }
        break
      case 'spiceWar': {
        const p = this.dispatch
        if (p!==undefined && s.units.some(u=>u.fighter && u.centerTile===p)) {
          this.recovered = true
          this.announce('Dispatch recovered · Meridian paid Korran to cut water to Reed Narrows',9)
        }
      }
    }
  }

  get briefing() {
    switch (this.level.id) {
      case 'firstLight': return 'Fund emergency repairs at Harvest Flats. A storm wrecked Ilyen’s condensers. Build a Wind Array and Refinery, then harvest beyond the home field. Spend credits or add a Spice Vault when full. Spending never reduces deliveries. Cover the crawler with rifles on rock and watch both passes in the last raid.'
      case 'brokenSignal': return 'Open the Water Road for Ilyen’s convoy. Korran’s relay directs both guns. The depot sends patrols. Strike either first; troops already deployed will keep fighting. Select the Refinery to build a second Crawler for 150 credits. Escort it to the rich southern field. Screen Rocket Troops with Scouts. Build a Wind Array, Barracks and Signal Mast for radar.'
      case 'spiceWar': return 'Break Korran’s supply line in the Eastern Spice Basin. Every 300 Spice buys three Raiders, up to six active. Intercept their only crawler in the north to cut income; the depot can still spend reserves. Retrofit the Light Factory for Lancers. Power heavy production with a second Wind Array. Siege Rovers overrun infantry on sand [C].'
    }
  }
  get optional() {
    const s = this.sim
    if (s.result==='lost' && !this.recovered) return 'Not completed'
    switch (this.level.id) {
      case 'firstLight': {
        const scouts = s.units.filter(u=>u.kind==='guard' && !u.hostile).length
        if (scouts<2) return `Scout commendation missed (${scouts}/2 surviving)`
        return s.result==='won' ? 'Scout commendation earned · Both crews survived' : 'Keep both Scout Cars alive (2/2)'
      }
      case 'brokenSignal':
        if (this.signal==='lost') return 'Convoy commendation missed · Radar went offline or was unavailable'
        if (this.signal==='holding' && s.result==='won') return 'Convoy commendation earned · Unbroken radar contact'
        return this.signal==='holding' ? 'Radar linked · Keep it powered until victory' :
          'Keep radar online from the first target’s destruction through the second'
      case 'spiceWar':
        if (this.recovered) return 'Dispatch recovered · Meridian ordered the blockade of Reed Narrows'
        return this.dispatch===undefined ? 'Dispatch missed' :
          'Move a combat unit onto the gold marker north of the crossing (? on radar) before the depot falls'
    }
  }
  get victory() {
    switch (this.level.id) {
      case 'firstLight': return `You repelled ${this.level.waves.length} raids. Your ${this.sim.delivered.toLocaleString('en-US')} Spice paid for the last set of condenser fins. Ilyen still needs its water convoy.`
      case 'brokenSignal': return 'The convoy reached Ilyen. Its drivers saw Korran paying troops with Spice from the eastern basin.'
      case 'spiceWar': return this.recovered ? 'Depot records confirm the dispatch. The Reed Clans are calling for help at the Narrows.' :
        'The eastern basin is secure. Depot records reveal that the Meridian Cartel paid Korran to cut off the Reed Clans at Reed Narrows.'
    }
  }
  get defeat() {
    switch (this.level.id) {
      case 'firstLight': return 'Korran destroyed your HQ. The repair crews withdrew. Ilyen is rationing water.'
      case 'brokenSignal': return 'Korran destroyed your HQ. The convoy turned back before it reached the pass.'
      case 'spiceWar': return 'Korran destroyed your HQ. Veyra’s scouts withdrew without the depot records. The Water Road remains in Veyra hands.'
    }
  }
}
