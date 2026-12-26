import { campaignFor, missionLabel, type campaignResult } from '../campaign'
import type { CampaignLevel as Level } from '../data/rules'

// Each border runs south or east. Neighbors trace it in opposite directions.
const borders = [
  [
    '130,0 151,43 135,69 166,100 149,135 154,157',
    '381,0 364,43 386,71 351,107 361,150',
    '558,0 595,47 579,84 602,124 582,160',
    '800,0 800,152'
  ], [
    '154,157 163,184 143,213 154,237 142,267 152,305',
    '361,150 344,186 367,219 346,260 376,304',
    '582,160 593,185 574,239 557,276 584,311',
    '800,152 800,291'
  ], [
    '152,305 142,328 158,342 138,374 140,413 121,460',
    '376,304 351,328 380,370 369,409 398,460',
    '584,311 569,350 597,393 580,420 588,460',
    '800,291 800,460'
  ]
]
const ridges = [
  [
    '154,157 193,140 226,150 266,139 304,156 337,142 361,150',
    '361,150 402,164 433,147 465,159 503,143 542,159 582,160',
    '582,160 603,140 642,151 677,142 714,153 757,141 800,152'
  ], [
    '152,305 174,282 205,295 238,287 285,305 333,290 376,304',
    '376,304 399,290 454,309 483,295 506,304 546,283 584,311',
    '584,311 614,299 635,307 687,281 727,296 768,275 800,291'
  ]
]
const reverse = (edge: string) => edge.split(' ').reverse().join(' ')
function outline(row: number, col: number) {
  const sides = borders[row]
  const top = row ? reverse(ridges[row-1][col]) : ''
  return `${sides[col]} ${ridges[row]?.[col] ?? ''} ${reverse(sides[col+1])} ${top}`
}
const home = {name:'Ilyen',x:75,y:197,outline:`0,0 ${borders.map(row => row[0]).join(' ')} 0,460`}
const regions = {
  firstLight: {name:'Harvest Flats',x:254,y:60,outline:outline(0,0)},
  brokenSignal: {name:'Water Road',x:470,y:67,outline:outline(0,1)},
  spiceWar: {name:'Eastern Spice Basin',x:690,y:48,outline:outline(0,2)},
  dryCrossing: {name:'Reed Narrows',x:688,y:208,outline:outline(1,2)},
  brassGauge: {name:'Glass Wells',x:469,y:217,outline:outline(1,1)},
  emptyFreight: {name:'Salt Exchange',x:253,y:209,outline:outline(1,0)},
  longWithdrawal: {name:'Split Escarpment',x:260,y:366,outline:outline(2,0)},
  nineKeys: {name:'Nine Gates',x:475,y:371,outline:outline(2,1)},
  commonMeasure: {name:'Headwaters',x:690,y:352,outline:outline(2,2)},
  redDust: {name:'Cinder Wash',x:254,y:60,outline:outline(0,0)},
  tollOfIron: {name:'Needle Cut',x:470,y:67,outline:outline(0,1)},
  lastTrain: {name:'Ash Causeway',x:690,y:48,outline:outline(0,2)},
  boneMarket: {name:"Scrapper's Bowl",x:688,y:208,outline:outline(1,2)},
  twoReceipts: {name:'Ledger Steps',x:469,y:217,outline:outline(1,1)},
  defaultDebt: {name:'Chainworks',x:253,y:209,outline:outline(1,0)},
  rearGuard: {name:'Black Switchback',x:260,y:366,outline:outline(2,0)},
  witnessStones: {name:'Salt Tribunal',x:475,y:371,outline:outline(2,1)},
  charterGate: {name:'Charter Gate',x:690,y:352,outline:outline(2,2)}
}

export function showTerritories(root: HTMLElement, progress: ReturnType<typeof campaignResult>, launch: (level: Level) => void) {
  const {level,won,demo,before,after} = progress
  const {levels,unlocked,house} = campaignFor(level)
  const routes = house==='Korran'
  const ownerOf = (held:boolean) => routes ? held ? 'Secured' : 'Contested' : held ? 'Veyra' : 'Korran'
  const gained = after>before
  const crest = (owner: string) => document.querySelector<HTMLImageElement>(`#${owner.toLowerCase()} img`)!.src
  const outcome = !won ? routes ? 'Route unchanged' : 'No territory changed' : !gained ? 'Already secured' :
    routes ? after===levels.length ? 'Charter ratified' : 'Route secured' :
    after===levels.length ? 'Full control' : 'Territory secured'
  root.innerHTML = `
    <div class="atlas-head"><img src="${crest(house)}" width="36" alt=""> House ${house}
      <strong>${routes ? `${after}/${levels.length} routes` : `${after+1}/${levels.length+1} held`}</strong></div>
    <svg class="atlas" viewBox="0 0 800 460" aria-label="Select a mission region">
      <g aria-hidden="true" fill="none" stroke-linejoin="round">
        <path id="escarpment" d="M166 464L177 430 165 397 194 354 191 333 216 311
          M282 461L299 433 331 415 320 394 347 366 329 352 364 310
          M410 455L391 422 400 398 393 376 415 345 408 325"
          stroke="#321608" stroke-width="19" opacity=".65"/>
        <use href="#escarpment" x="-6" y="-3" stroke="#ffda86" stroke-width="12"/>
        <use href="#escarpment" x="-10" y="-5" stroke="#fff6ca" stroke-width="3"/>
        <path id="spillway" d="M810 316 Q765 301 733 342 T665 366 Q619 349 586 379 T507 396
          M795 413 Q751 365 709 365 M622 361 Q648 335 624 310"
          stroke="#402313" stroke-width="16"/>
        <use href="#spillway" y="4" stroke="#f7db93" stroke-width="9"/>
        <use href="#spillway" y="1" stroke="#8db5ae" stroke-width="4"/>
      </g>
      <path d="M75 197 Q135 48 254 60 T470 67 Q570 78 690 48 C808 46 801 185 688 208 Q584 235 469 217 T253 209
        C171 209 166 360 260 366 Q358 350 475 371 T690 352"
        fill="none" stroke="#fff2ac" stroke-dasharray="5 11" stroke-linecap="round" stroke-width="6" />
      ${[undefined,...levels].map((mission,i) => {
        const held = i<=after
        const active = mission===level
        const available = mission && (demo || unlocked.has(mission))
        const {name,x,y,outline} = mission ? regions[mission.id] : routes ? {...home,name:'Cinder Reach'} : home
        const owner = ownerOf(held)
        const label = mission ? `${name}, ${owner}, ${missionLabel(mission)}${available ? '' : ', locked'}` : `${name}, ${house} home`
        return `<g class="province ${held ? 'held' : ''} ${active && gained ? 'capture' : ''}"
          aria-label="${label}" ${mission ? `role="button" data-id="${mission.id}" aria-disabled="${!available}" tabindex="${available ? 0 : -1}"` : 'role="img"'}>
          <polygon points="${outline}" pathLength="1"/>
          <g transform="translate(${x} ${y})">
            <circle r="36" fill="#12181bf2" stroke="${held ? '#86f6da' : '#ff9163'}" stroke-width="4"/>
            ${routes && !held ? '<path d="M0 -20L18 0 0 20 -18 0Z" fill="none" stroke="#ff9163" stroke-width="5"/>' :
              `<image href="${crest(routes ? house : owner)}" x="-28" y="-25" width="56" height="50"/>`}
            ${mission ? `<text x="-49" y="-19">0${i}</text>` : ''}
            ${active && !won ? '<path d="M23 -42l23 23m0 -23L23 -19" stroke="#ffad80" stroke-width="8"/>' : ''}
            ${mission && !available ? '<path d="M23 16V8a10 10 0 0 1 20 0v8" fill="none" stroke="white" stroke-width="5"/><rect x="18" y="15" width="30" height="22" rx="3" fill="white"/>' : ''}
            <text y="60">${mission?.id==='spiceWar' ? 'Eastern Spice<tspan x="0" dy="24">Basin</tspan>' : name}</text>
          </g>
        </g>`
      }).join('')}
    </svg>
    <div class="atlas-key"><span>${ownerOf(true)}</span><span>${ownerOf(false)}</span><span>Selected</span></div>
    <div class="claim">${demo ? 'Demo preview · Not saved · ' : ''}${regions[level.id].name} · ${outcome}</div>
    <div class="dispatch"><span aria-live="polite"></span><button type="button"></button></div>`

  const choices = root.querySelectorAll<SVGGElement>('[data-id]')
  const detail = root.querySelector<HTMLElement>('.dispatch span')!
  const action = root.querySelector('button')!
  function select(target: Level) {
    if (!demo && !unlocked.has(target)) return
    for (const choice of choices) choice.setAttribute('aria-pressed',String(choice.dataset.id===target.id))
    const held = levels.indexOf(target)<after
    detail.textContent = `${regions[target.id].name} · ${ownerOf(held)}`
    action.textContent = `${held ? 'Replay' : 'Play'} ${missionLabel(target)}`
    action.onclick = () => launch(target)
  }
  for (const choice of choices) {
    const target = levels.find(m => m.id===choice.dataset.id)!
    if (!demo && !unlocked.has(target)) continue
    choice.onclick = () => select(target)
    choice.onkeydown = event => {
      if (event.key==='Enter' || event.key===' ') {
        event.preventDefault()
        select(target)
      }
    }
  }
  select(gained && levels[after] ? levels[after] : level)
}
