import { MathUtils, Vector2, WebGLRenderer } from 'three'
import { artScale } from './art'
import { BattlefieldView } from './three/battlefield'
import { setHouseArt, setupInterface } from './three/interface'
import { BattlefieldEffects } from './effects'
import { buildings, capacity, producer, recruits, siteSize, width as W, height as H, vehicles, type Building, type CampaignLevel, type Level } from './data/rules'
import { allLevels, campaignFor, veyra, korran, missionLabel, chapterTitles, campaignResult } from './campaign'
import { showTerritories } from './ui/territoryMap'
import { bindPanel, productionContext, renderPanel, type CommandMode } from './ui/panel'
import { Mission } from './sim/mission'
import { skirmishLevel } from './data/skirmish'
import { windAt } from './wind'
import { Entity, step, type Action, type Order } from './sim/entity'
import { audio, unlock } from './audio/mixer'
import { preloadScore } from './audio/score'

const get = (id: string) => document.getElementById(id)!
const button = (id: string) => document.querySelector<HTMLButtonElement>(`#${id}`)!
const radar = document.querySelector<HTMLCanvasElement>('#radar')!
const radarTerrain = document.createElement('canvas')
const radarWidth = radar.width, radarHeight = radar.height
radarTerrain.width = radar.width = radarWidth*artScale
radarTerrain.height = radar.height = radarHeight*artScale
radarTerrain.getContext('2d')!.scale(artScale,artScale)
radar.getContext('2d')!.scale(artScale,artScale)
const overlay = get('overlay')
const splash = document.querySelector<HTMLDialogElement>('#splash')!
const controls = get('audioControls')
let menuHouse: 'Veyra' | 'Korran' | undefined

function syncMenuMusic() {
  if (!document.body.classList.contains('in-menu')) return
  if (document.hidden) audio?.menu.stop(true)
  else if (audio) {
    const status = get('audioStatus')
    status.textContent = ''
    audio.menu.enter(menuHouse).catch(error => {
      console.warn('Unable to play the menu score',error)
      if (document.body.classList.contains('in-menu')) status.textContent = 'Music unavailable'
    })
  }
}

function startMenuAudio() {
  // A suspended context can stay pending until a trusted gesture.
  const gestures = new AbortController()
  const resume = async () => {
    if (audio?.ctx.state !== 'running') await unlock()
    if (!audio || audio.ctx.state === 'running') gestures.abort()
  }
  for (const event of ['pointerdown','click','keydown'])
    window.addEventListener(event,resume,{capture:true,signal:gestures.signal})
  void resume()
  document.addEventListener('visibilitychange',syncMenuMusic)
}

function revealHouses() {
  const focusHouse = () => button('veyra').focus({preventScroll:true})
  if (!splash.open) return focusHouse()
  splash.append(controls,get('fullscreenError'))
  let timer: number | undefined
  if (splash.hasAttribute('data-fullscreen') && document.fullscreenEnabled) {
    const launch = splash.querySelector('button')!
    launch.disabled = false
    launch.setAttribute('aria-label','Play Spice 2000 in fullscreen')
    splash.querySelector('small')!.textContent = 'Click or press Enter to play in fullscreen'
    launch.focus()
    launch.onclick = () => {
      if (!document.fullscreenElement) fullscreen.click()
    }
  } else {
    if (splash.hasAttribute('data-fullscreen')) {
      splash.querySelector('button')!.disabled = false
      splash.querySelector('small')!.textContent = 'Fullscreen unavailable · Continue in browser'
    }
    timer = window.setTimeout(() => {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) splash.close()
      else splash.animate([{opacity:1},{opacity:0}],{duration:600,fill:'forwards'}).onfinish = () => splash.close()
    },2200)
  }
  splash.addEventListener('close',() => {
    window.clearTimeout(timer)
    get('console').append(controls)
    document.body.append(get('fullscreenError'))
    splash.remove()
    focusHouse()
  },{once:true})
}
const dedication = document.querySelector<HTMLDialogElement>('#dedication')!
button('secretStar').onclick = () => dedication.showModal()
const fullscreen = button('fullscreen')
if (document.fullscreenEnabled) {
  const error = get('fullscreenError')
  let hideError: number | undefined
  const syncFullscreen = () => {
    const label = document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen'
    fullscreen.setAttribute('aria-label',label)
    fullscreen.title = `${label} [Alt+Enter]`
    error.hidden = true
  }
  fullscreen.hidden = false
  syncFullscreen()
  document.addEventListener('fullscreenchange',syncFullscreen)
  fullscreen.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch (reason) {
      console.warn('Fullscreen request failed',reason)
      error.textContent = 'Could not switch fullscreen mode. Check your browser permissions.'
      error.hidden = false
      window.clearTimeout(hideError)
      hideError = window.setTimeout(() => { error.hidden = true },4000)
    }
  }
  window.addEventListener('keydown',event => {
    if (event.key!=='Enter' || !event.altKey || event.repeat || dedication.open) return
    event.preventDefault()
    fullscreen.click()
    if (splash.open && splash.hasAttribute('data-fullscreen')) splash.close()
  })
}
const aqua = 0x78ffda, gold = 0xffda61, red = 0xff462b
const terrainColors = { sand: '#896448', rock: '#534947', ridge: '#392c2a' }
function mapView({grid:{cols,rows,x,y,cell,terrain}}: Level) {
  const radarX = radarWidth/cols, radarY = radarHeight/rows
  const background = radarTerrain.getContext('2d')!
  background.clearRect(0,0,radarWidth,radarHeight)
  for (let j=0;j<rows;j++) for (let i=0;i<cols;i++) {
    const kind = terrain(cell(i,j))
    background.fillStyle = terrainColors[kind]
    background.fillRect(i*radarX,j*radarY,Math.ceil(radarX),Math.ceil(radarY))
    if (kind==='ridge' && (!j || terrain(cell(i,j-1))!=='ridge')) {
      background.fillStyle = '#ce9464'
      background.fillRect(i*radarX,j*radarY,radarX,1)
    }
  }
  const point = (p: number) => ({ x: (x(p)+.5)*W, y: (y(p)+.5)*H })
  const tile = (px: number, py: number) => cell(MathUtils.clamp(Math.floor(px/W),0,cols-1), MathUtils.clamp(Math.floor(py/H),0,rows-1))
  return {radarX,radarY,worldW:cols*W,worldH:rows*H,point,tile}
}

function menu(data: {id?: Level['id']} = {}) {
  document.body.classList.add('in-menu')
  get('missionBar').hidden = true
  get('intro').hidden = false
  get('missionStatus').hidden = true
  overlay.hidden = false
  const demo = document.querySelector<HTMLInputElement>('#demoMode')!
  let selected = allLevels.find(level => level.id === data.id) ?? veyra.levels[0]
  const setup = document.querySelector<HTMLFormElement>('#skirmishSetup')!
  const select = (level: CampaignLevel) => {
    selected = level
    preloadScore(level.id)
    for (const {id} of campaignFor(level).levels) {
      button(id).classList.toggle('active',id === level.id)
      button(id).setAttribute('aria-pressed',String(id === level.id))
    }
    document.title = `Spice 2000 | ${missionLabel(level)}`
    get('title').textContent = `${missionLabel(level)} · ${chapterTitles[level.id]}`
    button('start').onclick = () => {
      void unlock()
      get('missionBar').hidden = false
      button('start').onclick = null
      new Battlefield().create(level,demo.checked)
    }
  }
  const refresh = () => {
    const {levels,unlocked,storageNotice,house} = campaignFor(selected)
    setHouseArt(house==='Korran')
    const badge = get('label').querySelector('img')!
    get('label').replaceChildren(badge,`House ${house}`)
    const buttons = get('campaign').querySelectorAll<HTMLButtonElement>('nav button')
    get('storage').textContent = demo.checked ? '' : storageNotice
    levels.forEach((level,i) => {
      const item = buttons[i]
      item.id = level.id
      item.disabled = !demo.checked && !unlocked.has(level)
      item.textContent = missionLabel(level)
      item.title = item.disabled ? `Complete ${missionLabel(levels[i-1])} to unlock` : missionLabel(level)
      item.onclick = () => select(level)
    })
    select(button(selected.id).disabled ? levels[0] : selected)
  }
  const showHouses = () => {
    setup.hidden = true
    get('skirmish').hidden = false
    menuHouse = undefined
    syncMenuMusic()
    document.title = 'Spice 2000'
    get('houses').hidden = false
    get('campaign').hidden = true
    revealHouses()
  }
  const showCampaign = (campaign:typeof veyra) => {
    setup.hidden = get('skirmish').hidden = true
    menuHouse = campaign.house
    syncMenuMusic()
    if (campaignFor(selected)!==campaign) selected = campaign.levels[0]
    get('houses').hidden = true
    get('campaign').hidden = false
    refresh()
    button('start').focus({preventScroll:true})
  }
  demo.onchange = refresh
  button('veyra').onclick = () => showCampaign(veyra)
  button('korran').onclick = () => showCampaign(korran)
  button('backToHouses').onclick = showHouses
  const settings = () => {
    const values = new FormData(setup)
    return skirmishLevel(values.get('house')==='Korran',values.get('arena')==='Twin Basins' ? 'Twin Basins' : 'Narrows',
      values.get('mode')==='survival',values.get('difficulty')==='Adaptive')
  }
  const intel = () => {
    const level = settings()
    menuHouse = 'korran' in level ? 'Korran' : 'Veyra'
    syncMenuMusic()
    get('battleIntel').textContent = [
      level.arena==='Narrows' ? 'Two narrow passes. Storms sweep east.' : 'Open center, southern bypass. Storms sweep west.',
      'korran' in level ? 'Recover parts from wrecks for your mobile Forge.' : 'Deliver Spice to supply Mast repair drones.',
      level.adaptive ? 'Enemy timing and troop mix respond to your army.' : 'Predictable waves every 38s after the first attack.',
      'No campaign progress.'
    ].join(' ')
  }
  const showSkirmish = () => {
    get('skirmish').hidden = get('houses').hidden = get('campaign').hidden = true
    setup.hidden = false
    document.title = 'Spice 2000 | Skirmish'
    intel()
    setup.querySelector('select')!.focus()
  }
  button('skirmish').onclick = showSkirmish
  button('cancelBattle').onclick = showHouses
  setup.onchange = intel
  setup.onsubmit = e => {
    e.preventDefault()
    void unlock()
    get('missionBar').hidden = false
    new Battlefield().create(settings(),false)
  }
  if (data.id==='skirmish') showSkirmish()
  else if (data.id) showCampaign(campaignFor(selected))
  else showHouses()
}

class Battlefield {
  private display!: BattlefieldView
  private get camera() { return this.display.camera }
  private shutdown!: () => void
  private keys = new Set<string>()
  private pan = new Vector2()
  private routes = new WeakMap<Order,{start:number,walls:string,path:number[]}>()
  private cursor = new Vector2()
  sim!: Mission
  level!: Level
  private demo = false
  view!: ReturnType<typeof mapView>
  selected: Entity[] = []
  groups = new Map<number,Entity[]>()
  lastGroup?: { id: number, at: number }
  lastClick?: { unit: Entity, at: number }
  mode: CommandMode = 'context'
  private facing = 0
  append = false
  effects!: BattlefieldEffects
  building?: Building
  drag?: Vector2
  paused = false
  private pendingDeployment?: 'deploy' | 'restart'
  private resumeFocus?: HTMLElement
  private outcomeTimer?: number
  elapsed = 0
  notice = ''
  until = 0
  marker?: { p: number, until: number, color:number }
  create(level:Level,demo:boolean) {
    const {id} = level
    this.demo = demo
    get('demoBadge').hidden = !demo
    this.level = level
    button('missions').textContent = id==='skirmish' ? 'Skirmish setup' : 'Missions'
    setHouseArt('korran' in this.level,'tier' in this.level ? this.level.tier : 1)
    this.view = mapView(this.level)
    const {worldW,worldH} = this.view
    const display = this.display = new BattlefieldView(renderer,get('map'),this.level)
    this.effects = new BattlefieldEffects(display.scene,this.level.grid)
    const events = new AbortController()
    const {signal} = events
    const canvas = display.overlay.canvas
    get('console').addEventListener('click',e => {
      if (e.detail && !this.paused && e.target instanceof Element && e.target.closest('button'))
        get('map').focus({preventScroll:true})
    },{signal})
    const move = (e:PointerEvent) => this.cursor.set(e.offsetX,e.offsetY)
    canvas.addEventListener('contextmenu',e => e.preventDefault(),{signal})
    canvas.addEventListener('pointermove',move,{signal})
    canvas.addEventListener('wheel',e=>{
      if (this.paused || this.sim.result || this.drag || document.fullscreenElement || e.ctrlKey || e.metaKey) return
      e.preventDefault()
      const delta = e.deltaY*(e.deltaMode===0 ? 1 : 16)
      this.cursor.set(e.offsetX,e.offsetY)
      this.camera.zoomAt(e.offsetX,e.offsetY,Math.exp(-MathUtils.clamp(delta,-160,160)*.002))
    },{signal,passive:false})
    canvas.addEventListener('pointerdown',e => { move(e); this.down(e) },{signal})
    canvas.addEventListener('pointerup',e => { move(e); this.up(e) },{signal})
    canvas.addEventListener('pointerleave',() => { this.drag = undefined },{signal})
    window.addEventListener('keydown',e => {
      if (this.paused || this.sim.result || (e.target instanceof HTMLInputElement && e.code.startsWith('Arrow'))) return
      if (e.code==='Space' && !(e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible'))) {
        e.preventDefault()
        document.body.classList.add('clear-map')
      }
      this.keys.add(e.code)
    },{signal})
    window.addEventListener('keyup',e => {
      this.keys.delete(e.code)
      if (e.code==='Space') document.body.classList.remove('clear-map')
    },{signal})
    window.addEventListener('blur',() => this.clearKeys(),{signal})
    const missionKeys = (event: KeyboardEvent) => {
      if (event.repeat || this.sim.result || dedication.open) return
      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.code==='KeyP') return this.toggle()
        if (event.code==='KeyO') return this.toggle(true)
      }
      if (event.key !== 'Escape') return
      if (!this.paused) audio?.play('cancel')
      this.lastClick = undefined
      if (this.paused) this.toggle()
      else if (this.mode !== 'context') this.mode = 'context'
      else if (this.building) this.building = undefined
      else { this.selected = []; this.drag = undefined }
    }
    window.addEventListener('keydown',missionKeys)
    const unbind = bindPanel((action,append) => {
      if (this.paused || this.sim.result) return
      this.lastClick = undefined
      this.building = this.drag = undefined
      if (action === 'advance' || action === 'escort' || action==='overrun') {
        if (!this.selected.some(u => u.fighter)) {
          audio?.play('reject')
          return this.notify('Select a combat unit')
        }
        this.mode = this.mode === action ? 'context' : action
        this.append = append
      } else {
        this.mode = 'context'
        this.issue(action,0,undefined,append)
      }
    },(id,assign) => this.group(id,assign),() => this.selectArmy(),()=>this.selected,stance=>{
      if (this.paused || this.sim.result) return
      this.sim.setStance(this.selected,stance)
      this.notify(stance==='aggressive' ? 'Aggressive · Pursue up to 3 tiles' :
        stance==='retaliate' ? 'Return fire · Respond to hits for 5s' : 'Defensive · Engage in range')
      audio?.play('group')
    })
    button('together').addEventListener('click',()=>{
      if (this.paused || this.sim.result) return
      this.sim.keepTogether = !this.sim.keepTogether
      this.notify(this.sim.keepTogether ? 'Next squad move: keep together' : 'Next squad move: individual speeds')
      audio?.play('group')
    },{signal})
    const resize = () => {
      display.resize()
      if (this.paused || this.sim.result) this.renderMap()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(get('map'))
    document.addEventListener('fullscreenchange',resize,{signal})
    radar.onclick = e => {
      if (!this.paused && !this.sim.result && this.sim.radarOnline) {
        this.lastClick = undefined
        this.camera.centerOn(e.offsetX / radar.clientWidth * worldW, e.offsetY / radar.clientHeight * worldH)
      }
    }
    for (const kind of buildings) {
      button(kind).onclick = () => {
        if (!this.paused && !this.sim.result && productionContext(this.selected) === 'hq') {
          const error = this.sim.buildError(kind)
          if (error) {
            this.notify(error)
            audio?.play('reject')
            return
          }
          this.mode = 'context'
          this.building = this.building === kind ? undefined : kind
          audio?.play(this.building ? 'site' : 'cancel')
        }
      }
    }
    button('patrol').onclick = () => {
      if (this.paused || this.sim.result || productionContext(this.selected)!=='lodge') return
      const error = this.sim.operation?.finale?.callPatrol()
      if (error) this.notify(error)
      audio?.play(error ? 'reject' : 'group')
    }
    button('retrofit').onclick = () => {
      if (this.paused || this.sim.result || productionContext(this.selected)!=='light') return
      const error = this.sim.retrofit()
      if (error) audio?.play('reject')
      this.notify(error)
    }
    for (const kind of recruits) {
      button(kind).onclick = () => {
        if (this.paused || this.sim.result || button(kind).hidden || productionContext(this.selected) !== producer[kind]) return
        const error = this.sim.train(kind)
        if (error) audio?.play('reject')
        else if (this.sim.find(producer[kind])?.waiting.length) audio?.play('select')
        this.notify(error)
      }
      button(kind).oncontextmenu = event => {
        event.preventDefault()
        if (this.paused || this.sim.result || button(kind).hidden || productionContext(this.selected) !== producer[kind]) return
        const error = this.sim.cancel(kind)
        audio?.play(error ? 'reject' : 'cancel')
        this.notify(error || `Removed one waiting ${kind}`)
      }
    }
    button('buildCrawler').onclick = () => {
      if (this.paused || this.sim.result || productionContext(this.selected) !== 'refinery') return
      const error = this.sim.buildCrawler()
      if (error) audio?.play('reject')
      this.notify(error || 'Crawler production started')
    }
    let lastCrawler:Entity | undefined
    button('selectCrawler').onclick = () => {
      if (this.paused || this.sim.result) return
      const selected = this.selected[0]
      const current = selected?.kind==='crawler' && !selected.hostile ? selected : lastCrawler
      const fleet = this.sim.crawlers
      if (!fleet.length) return this.notify('No crawler available')
      const crawler = fleet[current ? (fleet.indexOf(current)+1)%fleet.length : 0]
      lastCrawler = crawler
      this.mode = 'context'
      this.selected = [crawler]
      this.camera.centerOn(crawler.cx*W,crawler.cy*H)
      audio?.play('select')
    }
    button('rally').onclick = () => {
      if (this.paused || this.sim.result || !this.selected[0]?.canRally) return
      this.mode = this.mode === 'rally' ? 'context' : 'rally'
      audio?.play(this.mode === 'rally' ? 'select' : 'cancel')
    }
    button('transform').onclick = () => {
      const u = this.selected[0]
      if (!u?.convertible || this.paused || this.sim.result) return
      const choosing = this.mode==='deploy'
      this.mode = 'context'
      this.until = 0
      if (u.transition) this.sim.cancelTransition(u)
      else if (u.order?.type==='deploy') this.issue('stop',u.p)
      else if (!u.packed) this.notify(this.sim.pack(u))
      else if (!choosing) {
        this.mode = 'deploy'
        this.facing = u.facing
      }
    }
    button('rotate').onclick = () => {
      if (!this.paused && this.mode==='deploy') this.facing += Math.PI/4
    }
    button('repair').onclick = () => {
      if (!this.paused && !this.sim.result) {
        this.until = 0
        this.mode = this.mode==='repair' ? 'context' : 'repair'
      }
    }
    button('missions').onclick = () => {
      if (!this.sim.result && (!this.paused || !window.confirm('Leave this mission? Current progress will be lost.'))) return
      this.shutdown()
      menu({id})
    }
    button('pause').onclick = () => this.toggle()
    button('objectives').onclick = () => this.toggle(true)
    button('restart').onclick = () => this.reset()
    const visibility = () => {
      if (document.hidden) audio?.silence('pause')
      else if (!this.paused && !this.sim.result) audio?.start()
    }
    const preventExit = (event: BeforeUnloadEvent) => {
      if (this.sim.result) return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload',preventExit)
    document.addEventListener('visibilitychange',visibility)
    let last = performance.now()
    const frame = (now:number) => {
      this.update(Math.max(0,now-last))
      last = now
      animation = requestAnimationFrame(frame)
    }
    let animation = requestAnimationFrame(frame)
    this.shutdown = () => {
      cancelAnimationFrame(animation)
      this.clearKeys()
      events.abort()
      this.clearOutcome()
      radar.onclick = null
      for (const id of [...buildings,...recruits,'transform','rotate','repair','patrol','buildCrawler','selectCrawler','retrofit','rally','missions','pause','objectives','restart','continue']) {
        button(id).onclick = button(id).oncontextmenu = null
      }
      this.effects.dispose()
      display.dispose()
      observer.disconnect()
      unbind()
      window.removeEventListener('keydown',missionKeys)
      window.removeEventListener('beforeunload',preventExit)
      document.removeEventListener('visibilitychange',visibility)
      audio?.silence()
    }
    this.reset(true)
  }
  private clearKeys() {
    this.keys.clear()
    this.pan.set(0,0)
    document.body.classList.remove('clear-map')
  }
  reset(initial = false) {
    const {camera} = this.level
    this.clearOutcome()
    audio?.silence()
    this.pendingDeployment = initial ? 'deploy' : 'restart'
    this.resumeFocus = get('map')
    this.effects.reset()
    this.sim = new Mission(this.level,(event,source,producer,shot) => {
      if (event==='reject') this.notify(this.sim.feedback)
      if (source) this.effects.event(event,source,this.sim.time,producer,shot)
      audio?.play(event,source,shot?.weapon)
    })
    this.selected = []
    this.groups.clear()
    this.lastClick = undefined
    this.lastGroup = undefined
    this.mode = 'context'
    this.append = false
    this.building = this.drag = this.marker = undefined
    this.elapsed = this.until = 0
    this.paused = true
    this.camera.centerOn(camera[0]*W,camera[1]*H)
    this.renderMap()
    this.showOverlay(true)
  }
  toggle(objectives = false) {
    if (this.sim.result) return
    if (this.paused && objectives && get('checklist').hidden) {
      this.showOverlay(true)
      return
    }
    this.paused = !this.paused
    if (this.paused) {
      this.resumeFocus = document.activeElement instanceof HTMLElement && document.activeElement.matches(':focus-visible')
        ? document.activeElement : get('map')
      audio?.silence('pause')
      audio?.play('pause')
      this.showOverlay(objectives)
    } else {
      if (this.pendingDeployment) {
        document.body.classList.remove('in-menu')
        audio?.menu.stop(false)
        audio?.deploy(this.level.id==='skirmish' ? this.sim.industrial ? 'boneMarket' : 'dryCrossing' : this.level.id,this.pendingDeployment==='deploy')
        this.pendingDeployment = undefined
      } else audio?.start('resume')
      overlay.hidden = true
      this.resumeFocus?.focus({preventScroll:true})
    }
  }
  private clearOutcome() {
    get('territories').replaceChildren()
    clearTimeout(this.outcomeTimer)
    this.outcomeTimer = undefined
    get('outcome').hidden = true
    get('panel').inert = false
  }
  private highlightOutcome(result: 'lost' | 'won') {
    const {cx,cy,size} = this.sim.objectives?.focus ?? (result === 'won' && this.sim.lastTarget ? this.sim.lastTarget : this.sim.hq)
    const cam = this.camera
    cam.centerOn(cx*W,cy*H)
    const won = result === 'won'
    this.renderMap()
    this.display.overlay.lineStyle(4/cam.zoom,won ? aqua : red)
      .strokeRect((cx-size/2)*W,(cy-size/2)*H,size*W,size*H)
    get('tip').hidden = true
    get('banner').textContent = ''
    get('panel').inert = true
    const label = get('outcome')
    label.dataset.result = result
    const progress = this.level.id==='skirmish' ? undefined : campaignResult(this.level,won,this.demo)
    label.textContent = !won ? this.sim.activeHQ.hp<=0 ? 'HQ destroyed' : 'Objective lost' :
      this.sim.skirmish?.victory ?? (this.sim.objectives ? 'Mission accomplished' : this.level.id === 'spiceWar' ? 'Korran base destroyed' :
      this.sim.lastTarget ? 'Water road secured' : 'HQ secured')
    label.hidden = false
    this.outcomeTimer = window.setTimeout(() => {
      this.clearOutcome()
      if (progress) showTerritories(get('territories'),progress,level => {
        document.title = `Spice 2000 | ${missionLabel(level)}`
        this.shutdown()
        new Battlefield().create(level,this.demo)
      })
      this.showOverlay()
    },1800)
  }
  private showObjectives() {
    const {delivered,wave,underAttack,hq} = this.sim
    const spice = get('spiceGoal'), raids = get('raidGoal')
    get('hqGoal').dataset.done = String(this.sim.result === 'won')
    get('hqGoal').textContent = `Defend HQ: ${Math.max(0,hq.hp)} / ${hq.max} HP`
    if (this.level.id==='commonMeasure') get('hqGoal').textContent =
      `Keep at least one HQ: West ${Math.max(0,hq.hp)} HP · East ${this.sim.find('eastHQ')?.hp ?? 0} HP`
    if (this.level.id === 'spiceWar') {
      const refinery = this.sim.find('refinery',true), depot = this.sim.find('depot')
      spice.textContent = refinery ? 'Destroy the northeast Korran refinery (F)' : 'Korran refinery destroyed'
      raids.textContent = depot ? 'Destroy the southeast depot (D) to stop raids' : 'Depot destroyed / production stopped'
      spice.dataset.done = String(!refinery)
      raids.dataset.done = String(!depot)
      return
    }
    if (this.level.id === 'brokenSignal') {
      spice.textContent = this.sim.find('relay') ? 'Destroy the northeast relay to disable both guns' : 'Relay destroyed / guns offline'
      raids.textContent = this.sim.find('depot') ? 'Destroy the southeast depot to stop patrols' : 'Depot destroyed / no new patrols'
      spice.dataset.done = String(!this.sim.find('relay'))
      raids.dataset.done = String(!this.sim.find('depot'))
      return
    }
    if (this.level.id!=='firstLight') {
      const [first,second] = this.sim.goals!
      spice.textContent = first.text
      raids.textContent = second.text
      spice.dataset.done = String(first.done)
      raids.dataset.done = String(second.done)
      return
    }
    const {quota,waves} = this.level
    spice.textContent = `Deliver Spice: ${delivered.toLocaleString('en-US')} / ${quota.toLocaleString('en-US')}`
    spice.dataset.done = String(delivered >= quota)
    raids.textContent = underAttack
      ? `Repel all raids: raid ${wave} of ${waves.length} in progress`
      : `Repel all raids: ${wave} / ${waves.length} cleared`
    raids.dataset.done = String(wave === waves.length && !underAttack)
  }
  showOverlay(objectives = false) {
    this.clearKeys()
    this.lastClick = undefined
    get('tip').hidden = true
    this.drag = undefined
    const result = this.sim.result
    get('intro').hidden = true
    const simplePause = !result && !objectives
    get('missionStatus').classList.toggle('simple-pause',simplePause)
    get('missionStatus').classList.toggle('objective-card',objectives)
    button('secretStar').hidden = !simplePause
    get('statusLabel').hidden = !result
    get('missionStatus').hidden = false
    if (result) get('missionStatus').dataset.result = result
    else delete get('missionStatus').dataset.result
    get('statusLabel').textContent = this.level.id==='skirmish' ? this.sim.skirmish!.title :
      `${this.demo ? 'DEMO / ' : ''}${missionLabel(this.level)} · ${chapterTitles[this.level.id]}`
    get('checklist').hidden = simplePause
    if (!get('checklist').hidden) this.showObjectives()
    button('restart').hidden = !!result || objectives
    const title = get('statusTitle'), reason = get('statusReason'), action = button('continue')
    const chapter = this.sim.chapter
    const story = result==='won' ? chapter.victory : chapter.defeat
    const campaign = this.level.id==='skirmish' ? undefined : campaignFor(this.level)
    const notice = result==='won' && !this.demo ? campaign?.storageNotice ?? '' : ''
    reason.textContent = result ? `${story} Optional: ${chapter.optional}. ${notice}`.trim() : ''
    const briefing = document.querySelector<HTMLDetailsElement>('#briefing')!
    briefing.hidden = !objectives
    briefing.open = false
    if (objectives) get('briefingText').textContent = `${chapter.briefing} Optional: ${chapter.optional}.`
    action.setAttribute('aria-describedby',objectives ? 'statusTitle checklist' : 'statusTitle statusReason')
    if (result === 'lost') {
      title.textContent = 'Defeat'
      action.textContent = this.sim.skirmish ? 'Retry battle' : 'Retry mission'
      action.onclick = () => this.reset()
    } else if (result === 'won') {
      title.textContent = 'Victory'
      const next = campaign && this.level.id!=='skirmish' ? campaign.levels[campaign.levels.indexOf(this.level)+1] : undefined
      action.textContent = next ? `Continue to ${missionLabel(next)}` : this.sim.skirmish ? 'Replay battle' : 'Replay mission'
      action.onclick = () => {
        if (!next) return this.reset()
        this.shutdown()
        menu({id:next.id})
      }
    } else {
      title.textContent = objectives ? this.sim.skirmish?.title ?? 'Mission objectives' : 'Paused'
      action.textContent = this.pendingDeployment ? this.sim.skirmish ? 'Deploy' : 'Start mission' : 'Resume'
      action.onclick = () => this.toggle()
    }
    overlay.hidden = false
    overlay.scrollTop = 0
    action.focus({preventScroll:!!result})
  }
  notify(message: string) {
    this.notice = message
    this.until = this.sim.time + 2
  }
  selectArmy() {
    if (this.paused || this.sim.result) return
    this.lastClick = this.lastGroup = undefined
    const army = this.sim.units.filter(u => u.fighter && !u.hostile && u.hp > 0)
    if (!army.length) return this.notify('No combat units available')
    this.mode = 'context'
    this.building = this.drag = undefined
    this.selected = army
    audio?.play(army.length > 1 ? 'group' : 'select')
  }
  group(id: number, assign: boolean) {
    if (this.paused || this.sim.result) return
    this.lastClick = undefined
    this.mode = 'context'
    this.building = this.drag = undefined
    if (assign) {
      this.lastGroup = undefined
      const units = this.selected.filter(u => u.mobile && !u.hostile)
      if (units.length) this.groups.set(id,units)
      else this.groups.delete(id)
      this.notify(`Group ${id}: ${units.length} units`)
    } else {
      const units = this.groups.get(id)
      if (!units) return this.notify(`Group ${id} empty · Ctrl/Cmd + ${id} to assign`)
      this.selected = [...units]
      const at = performance.now()
      if (this.lastGroup?.id === id && at-this.lastGroup.at < 400) {
        this.camera.centerOn(
          units.reduce((sum,u) => sum+u.cx,0)*W/units.length,
          units.reduce((sum,u) => sum+u.cy,0)*H/units.length)
      }
      this.lastGroup = {id,at}
    }
    audio?.play('group')
  }
  issue(action: Action, p: number, target?: Entity, append = false) {
    const error = this.sim.command(this.selected,p,target,action,append)
    if (error) {
      this.marker = undefined
      audio?.play('reject')
    } else if (action === 'context' || action === 'advance' || action === 'escort' || action==='overrun') {
      const attack = action==='advance' || action==='overrun' || target?.hostile
      this.marker = {p,until:this.sim.time+.6,color:attack ? red : target ? gold : aqua}
    } else this.marker = undefined
    this.notify(error || this.sim.feedback)
  }
  pick(pos: Vector2) {
    return this.display.pick() ?? this.sim.units.filter(u => Math.abs(u.cx*W-pos.x) <= u.size*W/2 &&
      pos.y >= u.cy*H-u.size*H/2-9 && pos.y <= u.cy*H+u.size*H/2)
      .sort((a,b) => a.size-b.size || b.cy-a.cy)[0]
  }
  down(pointer: PointerEvent) {
    if (this.paused || this.sim.result) return
    const pos = this.camera.getWorldPoint(pointer.offsetX,pointer.offsetY)
    const p = this.view.tile(pos.x,pos.y)
    if (this.mode==='deploy' || this.mode==='repair') {
      if (pointer.button===2) { this.mode = 'context'; return }
      const error = this.mode==='deploy' ? this.sim.deploy(this.selected[0],p,this.facing) :
        this.sim.wrecks.some(w=>w.p===p) ? this.sim.command(this.selected,p) : 'Choose a marked wreck'
      if (error) { audio?.play('reject'); this.notify(error) }
      else { this.mode = 'context'; this.until = 0 }
      return
    }
    if (pointer.button===2 || this.mode !== 'context') {
      this.lastClick = undefined
      this.drag = undefined
      if (this.building) { this.building = undefined; audio?.play('cancel'); return }
      const target = this.pick(pos)
      this.issue(this.mode === 'rally' ? 'context' : this.mode,p,target && this.selected.includes(target) &&
        this.sim.wrecks.some(w=>w.p===p) ? undefined : target,pointer.shiftKey || (this.mode !== 'context' && this.append))
      this.mode = 'context'
    } else if (this.building) {
      this.lastClick = undefined
      const error = this.sim.build(this.building,p)
      if (!error) this.building = undefined
      else audio?.play('reject')
      this.notify(error)
    } else this.drag = pos
  }
  up(pointer: PointerEvent) {
    if (!this.drag || this.paused || this.sim.result) return
    const pos = this.camera.getWorldPoint(pointer.offsetX,pointer.offsetY)
    const start = this.drag
    this.drag = undefined
    const previous = this.lastClick
    this.lastClick = this.lastGroup = undefined
    const shift = pointer.shiftKey
    const friendly = (u: Entity) => u.mobile && !u.hostile && u.hp > 0
    if (start.distanceTo(pos) < 8) {
      const u = this.pick(pos)
      if (shift) {
        if (!u || !friendly(u)) return
        this.selected = this.selected.includes(u)
          ? this.selected.filter(unit => unit !== u)
          : [...this.selected.filter(friendly),u]
        audio?.play(this.selected.length > 1 ? 'group' : this.selected.length ? 'select' : 'cancel')
        return
      }
      if (u && friendly(u) && pointer.button === 0) {
        const at = performance.now()
        if (previous?.unit === u && at-previous.at < 400) {
          const view = this.camera.worldView
          this.selected = this.sim.units.filter(unit => unit === u ||
            (unit.kind === u.kind && friendly(unit) && view.contains(unit.cx*W,unit.cy*H)))
          audio?.play(this.selected.length > 1 ? 'group' : 'select')
          return
        }
        this.lastClick = {unit:u,at}
      }
      this.selected = u ? [u] : []
      const p = this.view.tile(pos.x,pos.y)
      const amount = this.sim.deposits.get(p)
      if (this.level.id !== 'firstLight' && this.sim.replenishes(p)) {
        const spring = this.level.spring
        this.notify(`${amount} Spice remaining / +${spring.amount} every ${spring.interval}s`)
      } else if (amount) this.notify(`${amount} Spice remaining`)
      audio?.play(u || amount ? 'select' : 'cancel')
    } else {
      const boxed = this.sim.units.filter(u => friendly(u) &&
        (u.cx*W-pos.x)*(u.cx*W-start.x) <= 0 && (u.cy*H-pos.y)*(u.cy*H-start.y) <= 0)
      if (shift && !boxed.length) return
      this.selected = shift ? [...new Set([...this.selected.filter(friendly),...boxed])] : boxed
      audio?.play(this.selected.length > 1 ? 'group' : this.selected.length ? 'select' : 'cancel')
    }
  }
  update(delta: number) {
    if (this.paused || this.sim.result) return
    this.display.adapt(delta)
    const cam = this.camera
    const speed = Math.min(delta,70)*.65/cam.zoom
    const held = (a:string,b:string) => Number(this.keys.has('Arrow'+a) || this.keys.has('Key'+b))
    const dx = held('Right','D')-held('Left','A'), dy = held('Down','S')-held('Up','W')
    const length = Math.hypot(dx,dy) || 1
    const blend = 1-Math.exp(-delta/55)
    this.pan.x += (dx/length-this.pan.x)*blend
    this.pan.y += (dy/length-this.pan.y)*blend
    if (!document.fullscreenElement && this.pan.lengthSq()>.0001)
      cam.centerOn(cam.worldView.centerX+speed*this.pan.x,cam.worldView.centerY+speed*this.pan.y)
    if (audio) audio.view = cam.worldView
    this.elapsed += Math.min(delta,250)/1000
    while (this.elapsed >= step) {
      this.sim.tick()
      this.effects.sample(this.sim.units,this.sim.time)
      this.elapsed -= step
    }
    this.selected = this.selected.filter(u => u.hp > 0)
    if (!this.selected.length) this.mode = 'context'
    for (const [id,units] of this.groups) {
      const alive = units.filter(u => u.hp > 0)
      if (!alive.length) this.groups.delete(id)
      else if (alive.length !== units.length) this.groups.set(id,alive)
    }
    const wind = windAt(this.sim.time,this.level.wind)
    this.renderMap()
    if (this.sim.result) {
      this.clearKeys()
      audio?.silence()
      if (this.sim.result === 'lost') audio?.play('collapse')
      audio?.play(this.sim.result)
      this.highlightOutcome(this.sim.result)
    } else audio?.update(this.sim,wind)
  }
  renderMap() {
    const sim = this.sim, g = this.display.overlay.clear(this.camera)
    const {zoom} = this.camera
    const {point,tile} = this.view
    const {grid:{x,y,cell,cols,rows,footprint}} = this.level
    const relay = sim.find('relay')
    const view = this.camera.worldView
    const pos = this.camera.getWorldPoint(this.cursor.x,this.cursor.y)
    const hover = tile(pos.x,pos.y)
    this.effects.render(sim,this.elapsed,this.display.quality)
    const deploying = this.mode==='deploy' ? this.selected[0] : undefined
    const deploymentError = this.display.draw(sim,this.building,hover,deploying,this.facing)
    const storm = sim.skirmish?.storm
    if (storm!==undefined) {
      for (let i=0;i<16;i++) {
        const opacity = .06+.2*Math.sin(Math.PI*(i+.5)/16)
        g.fillStyle(0xffb449,opacity).fillRect((storm-4+i/2)*W,0,W/2,rows*H)
      }
      for (let i=0;i<48;i++) {
        const a = (storm-4+((i*1.67+sim.time*3)%8))*W
        const b = (i*.71%1)*rows*H
        g.lineStyle(2/zoom,0xffdf98,.5).lineBetween(a,b,a+W*.6,b-4)
      }
    }
    let hoverHint = ''
    const arc = (a:number,b:number,angle:number,color:number) => {
      let prevX = a, prevY = b
      g.lineStyle(1.5/zoom,color,.85)
      for (let i=-12;i<=12;i++) {
        const theta = angle+i*Math.PI/36
        const dx = Math.cos(theta), dy = Math.sin(theta)
        const radius = vehicles.arc.range/Math.hypot(dx/W,dy/H)
        const nx = a+radius*dx, ny = b+radius*dy
        g.lineBetween(prevX,prevY,nx,ny)
        prevX = nx
        prevY = ny
      }
      g.lineBetween(prevX,prevY,a,b)
    }
    if (deploying) {
      const color = deploymentError ? red : aqua
      const size = deploying.kind==='forge' ? 2 : 1
      g.lineStyle(2/zoom,color).strokeRect(x(hover)*W,y(hover)*H,W*size,H*size)
      if (deploying.kind==='wagon') arc(point(hover).x,point(hover).y,this.facing,color)
      if (!deploymentError) {
        const exit = sim.deploymentExit(deploying,hover)
        if (exit!==undefined) g.fillStyle(aqua,.6).fillCircle(point(exit).x,point(exit).y,6/zoom)
      }
    }
    for (const wreck of sim.wrecks) {
      const {x:a,y:b} = point(wreck.p)
      g.marker('+',a,b,zoom)
      if (wreck.p===hover && this.mode!=='deploy')
        hoverHint = `Repair up to 25% · ${Math.ceil(wreck.expires-sim.time)}s left · ${wreck.claim ? 'Claimed' : 'Right-click with damaged vehicle'}`
    }
    const dispatch = sim.dispatchMarker
    if (dispatch!==undefined) {
      const marker = point(dispatch)
      g.lineStyle(3,gold).strokeEllipse(marker.x,marker.y,W,H)
      g.lineStyle(2,gold).strokeRect(marker.x-9,marker.y-6,18,12)
    }
    if (this.level.id==='brassGauge') {
      const gate = point(this.level.gate)
      g.lineStyle(3,gold).strokeEllipse(gate.x,gate.y,W*3,H*3)
    }
    if (!this.building && (sim.deposits.get(hover) || sim.replenishes(hover)))
      g.lineStyle(1,gold,.9).strokeRect(x(hover)*W,y(hover)*H,W,H)
    const lead = this.selected.find(u=>!u.hostile && u.order)
    const walls = lead ? [...sim.blocked].join(',') : ''
    for (const u of sim.units) {
      const a = u.cx*W, b = u.cy*H
      const top = b>=view.y ? Math.max(view.y+2,b-this.display.labelHeight(u)) : b-this.display.labelHeight(u)
      if (u.job) {
        g.fillStyle(0x142027).fillRect(a-24,top+7,48,5)
        g.fillStyle(u.job.ticks ? gold : red).fillRect(a-23,top+8,46*u.job.progress,3)
      }
      if (u.cargo) g.fillStyle(gold).fillRect(a-14,b+15,28*u.cargo/capacity,4)
      const selected = this.selected.includes(u)
      if (selected && u.weapon==='arc') arc(a,b,u.facing,u.powered ? aqua : red)
      if (u.transition || u.repairing) {
        const progress = u.transition ? 1-u.transition.ticks/80 : u.repairTicks/80
        g.fillStyle(0x142027).fillRect(a-24,top-7,48,5)
        g.fillStyle(aqua).fillRect(a-23,top-6,46*progress,3)
      }
      const symbol = sim.korran?.symbol(u) ?? (sim.skirmish && u.kind==='depot' ? 'D' : undefined)
      if (selected && sim.skirmish?.station===u && u.operational && u.powered) {
        const diameter = sim.skirmish.radius*2+u.size-1
        g.lineStyle(2/zoom,aqua,.65).strokeEllipse(a,b,diameter*W,diameter*H)
      }
      if (symbol) g.marker(symbol,a,Math.max(view.y+9/zoom,top-9/zoom),zoom)
      if (u.kind==='engineer' && u.hostile)
        g.lineStyle(3,red).strokeEllipse(a,b,W*1.5,H*1.5)
      if (sim.objectives?.canCapture(u) || ['shelter','truck','camp','link','works','bunker','valve'].includes(u.kind) || u.captured)
        g.lineStyle(2,u.captured ? aqua : gold).strokeEllipse(a,b,W*(u.size+.35),H*(u.size+.35))
      if (u.order?.type==='overrun') {
        const dest = point(u.order.p)
        g.lineStyle(u.charging ? 4 : 2,red).strokeRect(dest.x-W/2,dest.y-H/2,W,H)
          .lineBetween(dest.x-10,dest.y-10,dest.x+10,dest.y+10)
          .lineBetween(dest.x-10,dest.y+10,dest.x+10,dest.y-10)
      }
      if (u.covered) {
        g.lineStyle(2,gold).triangle(a-6,b-27,a+6,b-27,a,b-18)
      }
      if (u.kind === 'turret') {
        if (relay && u.hostile) g.lineStyle(2,red,.4).lineBetween(a,b,relay.cx*W,relay.cy*H)
        if (u.powered && u.operational) g.lineStyle(1,u.hostile ? red : aqua,selected ? 1 : .4).strokeEllipse(a,b,2*W*vehicles.turret.range,2*H*vehicles.turret.range)
      }
      if (selected) {
        g.lineStyle(2,u.hostile ? red : aqua).strokeEllipse(a,b,W*u.size,H*u.size)
        if (!u.hostile && u.kind==='crawler' && u.field!==undefined) {
          const field = point(u.field)
          g.lineStyle(2/zoom,gold).strokeEllipse(field.x,field.y,W,H)
          g.marker(String(this.level.fields.indexOf(u.field)+1),field.x,field.y,zoom)
        }
        if (u.combatVehicle) {
          g.lineStyle(3/zoom,0xff913c)
          for (let i=-4;i<4;i++) {
            const angle = u.angle+i*Math.PI/16
            const next = angle+Math.PI/16
            g.lineBetween(a-29*Math.cos(angle),b-29*Math.sin(angle),a-29*Math.cos(next),b-29*Math.sin(next))
          }
        }
        if (u.kind === 'rover' || u.kind==='sled') {
          const gun = u.kind==='sled' ? vehicles.bolt : vehicles.rover
          g.lineStyle(2,aqua,.7).strokeEllipse(a,b,2*W*gun.range,2*H*gun.range)
          g.lineStyle(2,red,.8).strokeEllipse(a,b,2*W*gun.minRange,2*H*gun.minRange)
        }
        let prev = {x:a,y:b}
        let start = u.next ?? u.p
        for (const [index,order] of u.orders.entries()) {
          const p = 'p' in order ? order.p : 'target' in order ? order.target.p : undefined
          if (p === undefined) continue
          const dest = point(p)
          const color = order.type === 'attack' || order.type === 'advance' || order.type==='overrun' ? red : aqua
          if (lead===u && (order.type==='move' || order.type==='advance') && !sim.blocked.has(p)) {
            let route = this.routes.get(order)
            if (!route || route.start!==start || route.walls!==walls) {
              route = {start,walls,path:sim.route(start,p)}
              this.routes.set(order,route)
            }
            g.lineStyle(1.5/zoom,color,.8)
            if (!index && u.next!==undefined) {
              const next = point(start)
              g.lineBetween(prev.x,prev.y,next.x,next.y)
              prev = next
            }
            for (const tile of route.path) {
              const next = point(tile)
              g.lineBetween(prev.x,prev.y,next.x,next.y)
              prev = next
            }
          } else if (lead===u || !lead) g.lineStyle(1/zoom,color,.65).lineBetween(prev.x,prev.y,dest.x,dest.y)
          if (lead===u && u.queue.length) g.marker(String(index+1),dest.x,dest.y,zoom)
          else g.fillStyle(color,.85).fillCircle(dest.x,dest.y,3/zoom)
          prev = dest
          start = p
        }
        if (u.rally !== undefined) {
          const dest = point(u.rally)
          g.lineStyle(2,aqua).lineBetween(dest.x,dest.y,dest.x,dest.y-25)
          g.fillStyle(aqua).triangle(dest.x,dest.y-25,dest.x+18,dest.y-20,dest.x,dest.y-14,true)
        }
      }
      if (selected || u.hp < u.max || u.hostile) {
        g.fillStyle(0x122328).fillRect(a-21,top,42,6)
        g.fillStyle(u.hostile && !u.captured ? red : aqua).fillRect(a-20,top+1,40*u.hp/u.max,4)
      }
    }
    if (this.mode==='overrun') {
      const target = this.pick(pos)
      const p = target?.centerTile ?? tile(pos.x,pos.y)
      g.lineStyle(2,target?.crushable ? aqua : red).strokeRect(x(p)*W,y(p)*H,W,H)
    }
    if (this.drag) {
      const { x:a,y:b } = this.drag
      g.fillStyle(aqua,.12).fillRect(a,b,pos.x-a,pos.y-b)
      g.lineStyle(1,aqua).strokeRect(a,b,pos.x-a,pos.y-b)
    }
    if (this.marker && this.marker.until > sim.time) {
      const dest = point(this.marker.p)
      const radius = (10+30*(this.marker.until-sim.time))/zoom
      g.lineStyle(2/zoom,this.marker.color).strokeEllipse(dest.x,dest.y,radius,radius*.65)
    }
    if (this.building) {
      const p = tile(pos.x,pos.y)
      for (let j=0;j<rows;j++) for (let i=0;i<cols;i++) if (sim.buildable(cell(i,j)))
        g.lineStyle(1,aqua,.5).strokeRect(i*W,j*H,W,H)
      const color = sim.invalid(this.building,p) ? red : aqua
      for (const q of footprint(p,siteSize(this.building))) {
        if (x(q)>=x(p) && y(q)<rows) g.fillStyle(color,.55).fillRect(x(q)*W,y(q)*H,W-1,H-1)
      }
    }
    this.hud(this.selected.length===1 && this.selected[0].fighter ? this.pick(pos) : undefined,hoverHint)
  }
  hud(hovered?: Entity,hoverHint='') {
    const s = this.sim
    const {radarX,radarY,worldW,worldH} = this.view
    const {x,y} = this.level.grid
    renderPanel(s,this.selected,this.building,this.until > s.time && this.notice ? this.notice : hoverHint,this.mode,this.groups,hovered)
    if (!s.radarOnline) return
    const ctx = radar.getContext('2d')!
    ctx.drawImage(radarTerrain,0,0,radarWidth,radarHeight)
    const storm = s.skirmish?.storm
    if (storm!==undefined) {
      ctx.fillStyle = '#ffbc5480'
      ctx.fillRect((storm-4)*radarX,0,8*radarX,radarHeight)
    }
    const finale = s.operation?.finale
    if (finale?.surveyed) {
      ctx.strokeStyle = '#ffe281'
      ctx.lineWidth = 1.5
      for (const {post,destination} of finale.routes) {
        ctx.beginPath()
        ctx.moveTo(post.cx*radarX,post.cy*radarY)
        ctx.lineTo(x(destination)*radarX,y(destination)*radarY)
        ctx.stroke()
      }
      for (const u of s.units) if (u.hostile && u.kind!=='truck' && (u.order?.type==='move' || u.order?.type==='advance')) {
        ctx.beginPath()
        ctx.moveTo(u.cx*radarX,u.cy*radarY)
        ctx.lineTo(x(u.order.p)*radarX,y(u.order.p)*radarY)
        ctx.stroke()
      }
    }
    for (const [p,n] of s.deposits) if (n || s.replenishes(p)) {
      ctx.fillStyle = '#ffce48'
      ctx.fillRect(x(p)*radarX,y(p)*radarY,radarX,radarY)
    }
    for (const u of s.units) {
      ctx.fillStyle = u.hostile && !u.captured ? '#ff5333' : '#80efdc'
      ctx.fillRect(x(u.p)*radarX,y(u.p)*radarY,u.size*radarX-1,u.size*radarY)
      const symbol = s.korran?.symbol(u) || finale?.symbol(u) || (u.kind==='forge' ? 'F' : u.kind==='wagon' ? (u.packed ? 'w' : 'W') :
        u.kind==='valve' ? 'V' : u.kind==='link' ? 'L' : u.kind==='works' ? 'W' :
        u.kind==='bunker' ? 'B' : u.kind==='eastHQ' ? 'E' : u.kind==='radio' ? 'A' :
        u.kind==='relay' ? 'R' : u.kind==='depot' ? 'D' : u.kind==='refinery' && u.hostile ? 'F' :
        u.kind==='shelter' ? 'S' : u.kind==='pump' ? 'P' : u.kind==='manifest' ? 'M' :
        u.kind==='yard' && u.hostile ? 'Y' : u.kind==='truck' ? 'T' :
        u.kind==='turret' && u.hostile && this.level.id==='dryCrossing' ? 'X' : '')
      if (symbol) {
        ctx.fillStyle = '#fff'
        ctx.font = 'bold 10px monospace'
        ctx.fillText(symbol,u.cx*radarX-3,u.cy*radarY+3)
      }
    }
    if (s.dispatchMarker!==undefined) {
      ctx.fillStyle = '#ffda61'
      ctx.font = 'bold 12px monospace'
      ctx.fillText('?',x(s.dispatchMarker)*radarX,y(s.dispatchMarker)*radarY+5)
    }
    if (this.level.id==='brassGauge') {
      ctx.fillStyle = '#ffda61'
      ctx.fillText('G',x(this.level.gate)*radarX,y(this.level.gate)*radarY)
    }
    ctx.lineWidth = 1
    ctx.strokeStyle = '#fff4cc'
    const view = this.camera.worldView
    ctx.strokeRect(view.x/worldW*radarWidth,view.y/worldH*radarHeight,view.width/worldW*radarWidth,view.height/worldH*radarHeight)
    for (const lane of s.raidLanes) {
      const p = this.level.id==='firstLight' ? this.level.grid.cell(28,lane ? 15 : 4)
        : this.level.routes[lane].at(-2)!
      const a = (x(p)+.5)*radarX, b = (y(p)+.5)*radarY
      ctx.beginPath()
      ctx.moveTo(a+5,b-5)
      ctx.lineTo(a-3,b)
      ctx.lineTo(a+5,b+5)
      ctx.strokeStyle = '#311515'
      ctx.lineWidth = 5
      ctx.stroke()
      ctx.strokeStyle = '#ff9955'
      ctx.lineWidth = 2
      ctx.stroke()
    }
    if (s.worm && s.time<s.worm.strike) {
      const p = s.worm.p
      ctx.beginPath()
      ctx.arc((x(p)+.5)*radarX,(y(p)+.5)*radarY,6,0,Math.PI*2)
      ctx.strokeStyle = '#30150b'
      ctx.lineWidth = 4
      ctx.stroke()
      ctx.strokeStyle = '#ffb942'
      ctx.lineWidth = 2
      ctx.stroke()
    }
  }
}

let renderer: WebGLRenderer
const canvas = document.createElement('canvas')
const context = canvas.getContext('webgl2',{antialias:true,alpha:false})
if (!context) {
  const message = document.createElement('p')
  message.setAttribute('role','alert')
  message.textContent = 'Spice 2000 requires WebGL 2. Enable hardware acceleration or use a WebGL 2 compatible browser and reload.'
  message.style.cssText = 'grid-area:1/1/-1/-1;align-self:center;text-align:center;padding:2rem;color:white'
  document.body.replaceChildren(message)
} else {
  startMenuAudio()
  renderer = new WebGLRenderer({canvas,context,antialias:true})
  setupInterface()
  menu()
}
