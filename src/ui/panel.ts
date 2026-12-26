import { available, buildingNames, buildings, capacity, cost, coverReduction, crawlerLimit, demand, durations, generation, isRecruit, limits, producer, productionLimit, recruits, vaultStorage, type Building } from '../data/rules'
import type { Mission } from '../sim/mission'
import { directDamage, shielding } from '../sim/combat'
import type { Action, Entity, SiteJob, Stance } from '../sim/entity'

const get = (id: string) => document.getElementById(id)!
const tip = get('tip')
const panel = get('panel')
const toggle = get('collapse')
const actions = { f:'advance', e:'escort', c:'overrun', x:'stop', v:'hold', t:'return' } as const
const stances = ['defensive','aggressive','retaliate'] as const
const names = { ...buildingNames, wagon:'Spur Wagon', sled:'Breach Sled', escortRig:'Escort Rig', carrier:'Shield Carrier', engineer:'Field Engineer', truck:'Truck',
  camp:'Fortified Command',eastHQ:'East HQ',radio:'Clan Radio',valve:'Valve House',bunker:'Command Bunker',link:'Central Link',works:'Headworks',
  pump:'Pumping Station', manifest:'Freight Manifest', shelter:'Clan Shelter', workshop:'Workshop',
  lancer:'Lancer', hq:'HQ', rifle:'Rifle Squad', rocket:'Rocket Troops', guard:'Scout Car', crawler:'Crawler', raider:'Raider', rover:'Siege Rover', relay:'Relay', depot:'Depot' }
const roles = {
  escortRig:'Escort a truck within 2 tiles to absorb 40% of a direct hit (max 25).',
  wagon:'Deploy on rock for a 120-degree firing arc. Pack to turn. Limit two.',
  sled:'Brace for one second to fire a precision bolt at range 3-7. No splash.',
  carrier:'Heavy armor, short range. Screen rockets and siege vehicles.',
  engineer:'Right-click a marked structure to capture it intact.',
  truck:'Set a rally point. Deploys rifle and rocket teams on arrival.',
  lancer:'Fast anti-vehicle skirmisher. Weak against infantry and structures.',
  rifle:'Counters infantry. Weak against armor and buildings.',
  rocket:'Counters armor and buildings. Weak against infantry and within 2 tiles.',
  guard:'Hunts infantry and light cars. Weak against armor.',
  rover:'Blast vs groups and buildings. Weak against heavy armor.',
  raider:'Generalist. Vulnerable to rockets.',
  turret:'Counters infantry and light cars. Vulnerable to siege fire.'
}
const health = document.querySelector<HTMLProgressElement>('#health')!
const delivered = document.querySelector<HTMLProgressElement>('#delivered')!
const number = new Intl.NumberFormat('en-US')
export type CommandMode = Action | 'rally' | 'deploy' | 'repair'

export function productionContext(selected: Entity[]) {
  if (!selected.length) return 'hq'
  const site = selected[0]
  if (selected.length !== 1 || site.hostile || site.hp <= 0) return
  if (site.kind==='eastHQ') return 'hq'
  if (site.kind==='lodge') return 'lodge'
  if (site.kind === 'hq' || site.canRally) return site.kind
}

function text(id: string, value: string) {
  const el = get(id)
  if (el.textContent !== value) el.textContent = value
}

function setHint(id:string, value:string) {
  const el = get(id)
  if (el.dataset.tip === value) return
  el.dataset.tip = value
  el.setAttribute('aria-label',value)
  if (!tip.hidden && el.matches(':hover,:focus-visible')) tip.textContent = value
}

function tactics(selected:Entity[]) {
  const fighters = selected.some(u=>u.fighter)
  const miner = selected.some(u=>u.kind==='crawler' && !u.hostile)
  return {
    advance:fighters, escort:fighters, overrun:selected.some(u=>u.kind==='rover' && u.fighter),
    return:miner, stop:fighters || miner, hold:fighters || miner,
    together:selected.filter(u=>u.mobile && !u.hostile && !u.transition).length>1
  }
}

export function bindPanel(issue: (action: Action, append: boolean) => void, group: (id: number, assign: boolean) => void,
  selectArmy: () => void, selection:()=>Entity[], setStance:(stance:Stance)=>void) {
  for (const stance of stances) get(stance).onclick = ()=>setStance(stance)
  for (const [key,id] of Object.entries(actions)) {
    const el = get(id)
    el.setAttribute('aria-keyshortcuts',key.toUpperCase())
    el.onclick = e => issue(id,e.shiftKey)
  }
  get('groups').replaceChildren()
  for (let n=1;n<=9;n++) {
    const el = document.createElement('button')
    el.id = `group${n}`
    el.textContent = String(n)
    el.dataset.tip = `Group ${n} · Shift-click to assign, click to recall, double-click to center`
    el.onclick = e => group(n,e.shiftKey || e.ctrlKey || e.metaKey)
    get('groups').append(el)
  }
  const stats = document.querySelectorAll<HTMLElement>('#missionBar div')
  for (const el of stats) {
    el.tabIndex = 0
    if (el.title) {
      el.dataset.tip = el.title
      el.setAttribute('aria-label',el.title)
      el.removeAttribute('title')
    }
  }
  const hide = () => { tip.hidden = true }
  for (const el of [...panel.querySelectorAll('button'),get('unitInfo'),...stats]) {
    const show = () => {
      if (!get('overlay').hidden) return
      tip.textContent = el.dataset.tip ?? ''
      tip.hidden = false
      const rect = el.getBoundingClientRect()
      const stat = el.parentElement?.id==='missionBar'
      const top = stat ? rect.bottom+10 : rect.top
      const left = stat ? rect.left : get('console').getBoundingClientRect().left-tip.offsetWidth-8
      tip.style.left = `${Math.max(4,Math.min(left,innerWidth-tip.offsetWidth-4))}px`
      tip.style.top = `${Math.max(4,Math.min(top,innerHeight-tip.offsetHeight-4))}px`
    }
    el.onmouseenter = show
    el.onmouseleave = hide
    el.onfocus = show
    el.onblur = hide
    el.onpointerdown = hide
  }
  panel.parentElement!.onscroll = hide
  get('commandList').onscroll = hide
  toggle.onclick = () => {
    const compact = document.body.classList.toggle('compact')
    toggle.setAttribute('aria-expanded',String(!compact))
    const action = compact ? 'Expand panel' : 'Collapse panel'
    toggle.setAttribute('aria-label',action)
    toggle.dataset.tip = `${action} [H] · Hold Space to hide HUD`
    hide()
  }
  const shortcut = (event: KeyboardEvent) => {
    if (!get('overlay').hidden || event.repeat || event.altKey || event.isComposing) return
    if (/^[1-9]$/.test(event.key)) {
      event.preventDefault()
      group(Number(event.key),event.ctrlKey || event.metaKey)
      return
    }
    if (event.ctrlKey || event.metaKey) return
    const key = event.key.toLowerCase()
    const action = Object.entries(actions).find(([k]) => key === k)?.[1]
    const allowed = tactics(selection())
    if (action && allowed[action]) {
      hide()
      issue(action,event.shiftKey)
      return
    }
    if (event.shiftKey) return
    const stance = stances.find(id=>get(id).getAttribute('aria-keyshortcuts')?.toLowerCase()===key)
    if (stance && allowed.advance) {
      hide()
      setStance(stance)
      return
    }
    if (key==='g' && allowed.together) {
      get('together').click()
      return
    }
    if (event.key === 'F2') {
      event.preventDefault()
      hide()
      selectArmy()
      return
    }
    const control = key==='h' ? toggle : [...buildings,...recruits,'retrofit','patrol','transform','rotate','repair'].map(get)
      .find(el => !el.hidden && el.getAttribute('aria-keyshortcuts')?.toLowerCase()===key)
    if (control) {
      hide()
      control.click()
    }
  }
  window.addEventListener('keydown',shortcut)
  return () => window.removeEventListener('keydown',shortcut)
}

function command(id: string, status: string, explanation: string, unavailable: boolean) {
  const el = get(id)
  text(`${id}Status`,status.startsWith('Requires') ? '' : status.split(' · ')[0].replace(/ cr$| left$/,''))
  const description = `${el.getAttribute('aria-label')} [${el.getAttribute('aria-keyshortcuts')}] · ${explanation}`
  if (el.dataset.tip !== description) {
    el.dataset.tip = description
    el.setAttribute('aria-description',explanation)
    el.setAttribute('aria-disabled',String(unavailable))
    if (!tip.hidden && (el.matches(':hover') || el === document.activeElement && !panel.querySelector('button:hover')))
      tip.textContent = description
  }
}

function queueLabel(queue: Entity['production']) {
  const groups: string[] = []
  for (let start = 0; start < queue.length;) {
    const kind = queue[start]
    let end = start + 1
    while (queue[end] === kind) end++
    const name = names[kind].split(' ')[0]
    const count = end - start
    groups.push(count === 1 ? name : `${name} ×${count}`)
    start = end
  }
  return groups.join(' → ')
}

function progress(id: string, job?: SiteJob) {
  const el = get(id)
  el.classList.toggle('training',!!job)
  if (!job) return ''
  el.style.setProperty('--done',`${job.progress*100}%`)
  return job.ticks ? `${job.remaining}s left` : 'Exit blocked'
}

export function renderPanel(s: Mission, selected: Entity[], building: Building | undefined, notice: string,
  mode: CommandMode, groups: Map<number,Entity[]>, hovered?: Entity) {
  const fleet = s.crawlers
  const siege = s.level.id !== 'firstLight', war = s.level.id === 'spiceWar'
  const goals = s.goals
  const targetDown = goals ? goals[0].done : siege && !s.find(war ? 'refinery' : 'relay',true)
  const depotDown = goals ? goals[1].done : siege && !s.find('depot')
  get('reserve').hidden = !war && !s.korran && !s.skirmish
  setHint('reserve',s.skirmish?.supplyHint ?? (s.korran ? 'Salvage earned · 50 per vehicle with powered Mill' : 'Korran Spice'))
  if (s.skirmish) text('funding',`Parts ${s.skirmish.parts}/180`)
  if (s.korran) text('funding',`${s.salvage}/600`)
  if (s.level.id === 'spiceWar') {
    text('funding',depotDown ? 'Production stopped' :
      `${s.enemyReserve}/${s.level.raid.cost}${s.enemyIncome ? '' : ' · Income cut'}`)
  }
  delivered.hidden = siege
  get('missionBar').classList.toggle('siege',siege)
  get('resource').classList.toggle('destroyed',targetDown)
  get('raid').classList.toggle('destroyed',depotDown)
  setHint('resource',goals?.[0].label ?? (!siege ? 'Spice delivered' : war ? 'Korran refinery' : 'Relay'))
  setHint('raid',goals?.[1].label ?? (!siege ? 'Raids cleared' : 'Depot'))
  if (goals) {
    text('quota',goals[0].value)
    text('wave',goals[1].value)
  } else if (s.level.id === 'firstLight') {
    const {waves,quota} = s.level
    const cleared = s.wave - (s.underAttack ? 1 : 0)
    text('wave',`${cleared}/${waves.length}`)
    text('quota',`${number.format(s.delivered)}/${number.format(quota)}`)
    delivered.max = quota
    delivered.value = s.delivered
  } else {
    text('quota',targetDown ? 'Destroyed' : 'Online')
    text('wave',depotDown ? 'Destroyed' : 'Online')
  }
  text('credits',s.split && s.level.id==='commonMeasure' ? `W ${s.credits} · E ${s.budget(s.level.eastHQ)}` : String(s.credits))
  text('power',s.split ? `W ${s.load}/${s.supply} · E ${s.eastLoad}/${s.eastSupply}` : `${s.load}/${s.supply}`)
  get('power').classList.toggle('shortage',s.load>s.supply || s.eastLoad>s.eastSupply)
  const full = s.storage>0 && s.stored>=s.storage
  text('stored',`${s.stored}/${s.storage}${full ? ' FULL' : ''}`)
  text('storageLoss',s.storageLoss ? `Storage destroyed: ${s.storageLoss} credits lost` : '')
  get('stored').classList.toggle('shortage',full)
  get('radar').hidden = !s.radarOnline
  get('radarStatus').hidden = s.radarOnline
  text('radarStatus',!available(s.level,'mast') ? 'Radar unavailable' : s.find('mast')?.operational ? 'Radar offline · Needs power' : 'Radar offline · Build Signal Mast')
  const percent = Math.ceil(100*s.hq.hp/s.hq.max)
  const east = s.find('eastHQ')
  text('hqHealth',s.level.id==='commonMeasure' ? `W ${Math.max(0,percent)}% · E ${east?Math.ceil(100*east.hp/east.max):0}%` : `${Math.max(0,Math.min(100,percent))}%`)
  const seconds = Math.floor(s.time)
  text('elapsed',`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`)
  const units = selected.length ? selected : [s.activeHQ]
  const first = units[0]
  const hp = units.reduce((sum,u) => sum+u.hp,0)
  health.max = units.reduce((sum,u) => sum+u.max,0)
  health.value = hp
  const sheltered = units.filter(u => u.covered).length
  const cover = sheltered ? `${sheltered} in cover · −${coverReduction*100}% direct fire` : ''
  const armor = units.length===1 ? `${first.armor.toUpperCase()}${cover ? ` · ${cover}` : ''}` : cover
  let matchup = units.length===1 && (isRecruit(first.kind) || first.kind==='turret') ? roles[first.kind] : ''
  if (first.weapon==='burst') matchup = 'Twin burst, then reload. Flank rockets from close range.'
  if (s.korran && first.kind==='truck') matchup = 'Unarmed transport. Guard with an Escort Rig.'
  if (hovered?.hostile && first.weapon && mode==='context') {
    const distance = hovered.gap(first.cx,first.cy)
    const damage = directDamage(first.weapon,hovered,distance,first)
    matchup = `${names[hovered.kind]} · ${damage} per direct hit${hovered.covered ? ' (cover)' :
      hovered.rearHit(first.cx,first.cy) ? ' (rear +25%)' : ''}`
  }
  const symbol = s.operation?.finale?.symbol(first)
  const name = s.korran?.symbol(first) ? `${s.korran.symbol(first)} · ${names[first.kind]}` :
    symbol==='X' ? 'Decoy' : symbol==='C' && first.mobile ? 'Mobile Command' :
    first.kind==='relay' && s.level.id==='nineKeys' ? 'Toll Transmitter' : names[first.kind]
  text('selection',`${first.captured ? 'Secured ' : first.hostile ? 'Enemy ' : ''}${units.length > 1 ? `${units.length} units` : name} / ${hp} HP`)
  const context = productionContext(selected)
  const isFactory = recruits.some(k => producer[k]===context)
  const isRefinery = context === 'refinery'
  const construction = first.job?.construction ? first.job : undefined
  const crawlerJob = isRefinery && first.job?.kind === 'crawler' ? first.job : undefined
  const cycling = units.length===1 && first.kind==='crawler' && !first.hostile && fleet.length>1
  const fleetSize = `${fleet.length}/${crawlerLimit(s.level)}`
  get('buildCrawler').hidden = !isRefinery
  if (isRefinery) {
    const error = s.crawlerError()
    const work = progress('buildCrawler',crawlerJob)
    const price = `${cost.crawler} cr · ${durations.crawler}s`
    const status = crawlerJob ? `${crawlerJob.paidCrawler ? 'Paid' : 'Free'} · ${work}` : price
    text('buildCrawlerStatus',!first.powered ? 'No power' : crawlerJob ? status :
      fleet.length>=crawlerLimit(s.level) ? 'Full' : `${cost.crawler} cr`)
    get('buildCrawler').setAttribute('aria-disabled',String(!!error))
    setHint('buildCrawler',`Build Crawler · ${status} · Fleet ${fleetSize}${error ? ` · ${error}` : ''}`)
  }
  const activity = s.skirmish?.station===first && first.operational ?
    `${s.skirmish.tech} · ${!first.powered ? 'No power' : !s.skirmish.parts ? 'No parts' : `${s.skirmish.radius} tiles`}` :
    first.kind==='escortRig' && first.order?.type==='escort' && first.order.target.kind==='truck' ?
    (shielding(first,first.order.target) ? 'Shielding truck' : 'Closing on truck') :
    s.korran?.waiting(first) ? 'Waiting · Send to E' :
    first.transition ? `${first.transition.toPacked ? 'Packing' : 'Deploying'} · ${Math.ceil(first.transition.ticks/20)}s` :
    first.order?.type==='repair' ? `Repair · ${Math.ceil((80-first.repairTicks)/20)}s · +${Math.floor(first.max/4)} HP max` :
    first.packed ? 'Packed · Production and weapons offline' :
    first.kind==='sled' && first.brace>0 ? first.brace>=1 ? 'Braced' : 'Bracing...' : ''
  get('cargo').hidden = !activity && !construction && !isRefinery && first.kind !== 'crawler'
  const field = first.field===undefined ? '' : ` · Field ${s.level.fields.indexOf(first.field)+1}`
  const cargo = isRefinery ? `Fleet ${fleetSize} · Cargo ${fleet.reduce((total,u)=>total+u.cargo,0)}/${fleet.length*capacity}` :
    `Cargo ${first.cargo}/${capacity}${field}`
  text('cargo',activity || (construction ? `Building: ${construction.remaining}s left` :
    cargo+(full && !first.hostile ? ' · Storage full: spend or build a Vault' : '')))
  const own = s.industrial && units.length===1 && !first.hostile
  const convert = own && first.convertible && !construction
  const repair = own && first.mobile && !first.infantry && !first.transition && first.hp<first.max
  get('commands').hidden = !context && !convert && !repair && !cycling
  get('transform').hidden = !convert
  get('repair').hidden = !repair
  get('rotate').hidden = mode!=='deploy' || first.kind!=='wagon'
  const action = first.transition || first.order?.type==='deploy' ? 'Cancel' : first.packed ? 'Deploy' : 'Pack'
  text('transform',action)
  setHint('transform',`${action} [B] · 4s on rock · ${first.kind==='wagon' ? '15 power' : '25 power · preserves queue'}`)
  get('transform').classList.toggle('active',mode==='deploy')
  get('repair').classList.toggle('active',mode==='repair')
  get('patrol').hidden = context!=='lodge'
  if (context==='lodge' && s.operation?.finale) {
    const error = s.operation.finale.patrolError
    command('patrol',error || 'Ready','Call three clan fighters at the radio · One active patrol',!!error)
  }
  get('selectCrawler').hidden = !isRefinery && !cycling
  get('selectCrawler').toggleAttribute('disabled',!fleet.length)
  get('rally').hidden = !isRefinery && !isFactory
  get('rally').classList.toggle('active',mode === 'rally')
  get('rally').setAttribute('aria-pressed',String(mode === 'rally'))
  for (const kind of buildings) {
    get(kind).hidden = context !== 'hq' || !available(s.level,kind)
    if (get(kind).hidden) continue
    const site = s.find(kind,false), price = s.price(kind,first.p)
    const error = s.buildError(kind)
    const work = progress(kind,site?.job?.construction || site?.job?.kind==='crawler' ? site.job : undefined)
    const count = s.units.filter(u => u.kind===kind && !u.hostile).length
    const limit = limits[kind]
    const status = limit ? `${price ? `${price} cr` : 'Emergency'} · ${count}/${limit}` :
      work || (site ? site.powered ? 'Online' : 'No power' : price ? `${price} cr` : 'Emergency')
    const output = kind==='wind' ? `Supply ${generation} power` : kind==='vault' ? `Store ${vaultStorage} extra Spice` :
      kind==='barrier' ? 'Block enemy movement on rock' : kind==='mast' ? 'Activate radar and camera navigation' :
      kind==='refinery' ? 'Deploy a crawler' : kind==='turret' ? 'Automatic defense' :
      kind==='reclaimer' ? 'Earn 50 credits per enemy vehicle wreck, up to 600' :
      kind==='gantry' ? 'Power siege tooling for Breach Sleds at the Forge' :
      kind==='forge' ? 'Build vehicles here or pack and redeploy on forward rock' :
      kind==='bay' ? 'Repair parked vehicles within two tiles · Unlock Shield Carriers' :
      kind==='hangar' ? 'Recon kites identify posts and trace routes on radar' :
      kind==='lodge' ? 'Request clan patrols at the radio' :
      recruits.filter(k => producer[k]===kind && available(s.level,k)).map(k => names[k]).join(' / ')
    const power = demand[kind] ? ` · ${demand[kind]} power` : ''
    command(kind,error.startsWith('Requires') ? error : status,`${output}${power} · ${error || status}`,!!error)
    get(kind).classList.toggle('active',building === kind)
    get(kind).setAttribute('aria-pressed',String(building === kind))
  }
  const factory = isFactory ? first : undefined
  get('retrofit').hidden = !available(s.level,'lancer') || context!=='light' || first.upgraded
  if (!get('retrofit').hidden) {
    const error = s.retrofitError()
    const work = progress('retrofit',first.job?.kind==='retrofit' ? first.job : undefined)
    command('retrofit',work || `${cost.retrofit} cr`, `Unlock Lancers · ${error || `${cost.retrofit} credits`}`,!!error)
  }
  const queue = factory?.production ?? (convert ? first.production : [])
  const hint = `${queue.length}/${productionLimit}`
  get('queue').hidden = !queue.length
  const pause = first.packed || first.transition ? 'Deploy to resume' : !first.powered ? 'No power' :
    queue[0]==='sled' ? s.recruitLock('sled') : ''
  text('queue',`${hint} ${queueLabel(queue)}${pause ? ` · ${pause}` : ''}`)
  const blocked = factory && !factory.operational ? `${names[factory.kind]} under construction` : ''
  for (const kind of recruits) {
    const visible = producer[kind]===context && available(s.level,kind)
    get(kind).hidden = !visible
    if (!visible) continue
    const training = progress(kind,factory?.job?.kind === kind ? factory.job : undefined)
    const count = queue.filter(k => k === kind).length
    const credits = s.recruitPrice(kind)
    const waiting = queue[0] === kind && !training && !factory?.job ? `Need ${credits-s.budget(first.p)} cr` : ''
    const lock = kind==='wagon' && s.wagonLimit() ? 'Limit: 2' : s.recruitLock(kind)
    const cancel = factory?.waiting.includes(kind) ? ` · Right-click to remove newest waiting ${kind}` : ''
    get(`${kind}Count`).hidden = !count
    text(`${kind}Count`,String(count))
    const price = queue.length >= productionLimit ? 'Queue full' : `${credits} credits at start`
    command(kind,lock || (!factory?.powered ? 'No power' : training || waiting || `${credits} cr`),
      blocked || lock || `${roles[kind]} ${hint} · ${price}${cancel}`,!!blocked || !!lock || queue.length >= productionLimit)
  }
  const allowed = tactics(selected)
  get('tactics').hidden = !allowed.stop && !allowed.together
  get('groups').hidden = get('tactics').hidden && !groups.size
  for (const [id,enabled] of Object.entries(allowed)) get(id).hidden = !enabled
  for (const id of ['advance','escort','overrun']) get(id).classList.toggle('active',mode===id)
  get('together').setAttribute('aria-pressed',String(s.keepTogether))
  const fighters = selected.filter(u=>u.fighter)
  for (const id of stances) get(id).hidden = !fighters.length
  for (const id of [...stances,'hold']) {
    const count = fighters.filter(u=>u.stance===id).length
    get(id).setAttribute('aria-pressed',count && count< fighters.length ? 'mixed' : String(count>0))
  }
  for (let n=1;n<=9;n++) get(`group${n}`).classList.toggle('active',groups.has(n))
  const placement = building ? `Place ${names[building]} on rock · ${building==='wind' ? `+${generation} power` : `${demand[building]} power`}${demand[building] && s.load+demand[building]>s.supply ? ' · Grid overload' : ''}` :
    mode === 'deploy' ? `Click rock to deploy · ${first.kind==='wagon' ? '15 power · R rotates arc' : '25 power · 2x2'} · Esc cancels` :
    mode === 'repair' ? 'Select a wreck (+) · Stay still for 4s · Damage interrupts' :
    mode === 'rally' ? 'Click a rally point or press Esc to cancel.' :
    mode === 'overrun' ? 'Overrun: choose enemy infantry on sand.' :
    mode === 'advance' ? 'Attack-move: choose ground' : mode === 'escort' ? 'Guard: choose an ally' : ''
  get('map').classList.toggle('aiming',mode !== 'context')
  const current = first.order ? `${first.order.type.toUpperCase()} · ${first.queue.length} queued` : ''
  const close = selected.some(u => u.tooClose) ? 'Too close · Pull back' : ''
  const controls = placement || close || current || (first.captured ? 'Secured' :
    first.kind==='link' ? 'Move a combat unit here to unite both grids.' :
    first.kind==='works' && !s.operation?.canCapture(first) ? 'Restore link and destroy bunker first.' :
    first.kind==='hangar' ? 'Powered kites track enemy routes on radar.' :
    first.kind==='engineer' || s.objectives?.canCapture(first) ? roles.engineer :
    first.hostile ? first.powered ? 'Enemy target' : 'Gun disabled' :
    !first.powered ? 'Offline. Build a Wind Array at HQ.' :
    !s.find('wind') ? 'Build a Wind Array on western rock first.' :
    full ? 'Spend credits or build a Spice Vault to unload more.' :
    first.kind==='light' && available(s.level,'lancer') && !first.upgraded ? 'Retrofit an idle factory to unlock Lancers.' :
    first.kind === 'rover' ? 'Range 2–7 · C to overrun infantry on sand.' :
    first.canRally ? 'Right-click to set rally point.' :
    first.kind === 'turret' ? 'Automatically fires on enemies in range.' :
    first.infantry ? 'Stand still on rock for cover.' :
    first.kind === 'guard' ? 'Right-click to move or attack. Shift queues orders. Shift-select to edit squad. Double-click for same type. F2: army.' :
    first.kind === 'crawler' ? 'Right-click a Spice field to harvest.' :
    !s.find('refinery') ? 'Place a refinery on the dark western shelf.' :
    !s.find('barracks') ? 'Build Barracks to train infantry.' :
    s.level.id === 'firstLight' && s.delivered >= s.level.quota ? 'Quota met. Defend the HQ.' :
    siege ? 'Select Barracks for infantry or a factory for vehicles.' : 'Protect your two Scout Cars. Only Rifle Squads can be trained here.')
  setHint('unitInfo',[armor,matchup,controls].filter(Boolean).join(' · '))
  text('banner',notice || placement || close || s.chapter.alert || s.crawlerWarning)
  const worm = s.worm
  const victim = worm?.victim
  text('wormAlert',!worm ? '' : s.time < worm.strike
    ? `Sandworm detected! Move off the disturbed sand · ${Math.ceil(worm.strike-s.time)}s`
    : victim ? `Sandworm swallowed ${victim.hostile ? 'an enemy' : 'your'} ${names[victim.kind]}.`
      : 'Sandworm missed. The sand is clear.')
}
