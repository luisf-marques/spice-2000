import { grid, type Level } from './rules'

type Finale = Extract<Level,{finale:true}>
function basin(ridge:(x:number,y:number)=>boolean, east=false) {
  const map = grid(56,36,(x,y)=>ridge(x,y) ? 'ridge' :
    ((x>=1 && x<=11 || east && x>=44 && x<=54) && y>=5+x%3 && y<=30-x%2) ||
    (!east && x>=45 && x<=53 && y>=4 && y<=30) ? 'rock' : 'sand')
  const c = map.cell
  const stock = new Map([[c(12,16),800],[c(18,8),1700],[c(19,27),1650],[c(40,24),1400]])
  return {
    operation:true,finale:true,grid:map,stock,fields:[...stock.keys()],guards:[],
    hq:c(4,15),camera:[12,17],spring:{p:c(12,16),amount:40,interval:10},
    routes:[[c(39,8),c(26,8),c(14,10)],[c(38,26),c(24,26),c(13,23)]]
  } satisfies Pick<Finale,'operation'|'finale'|'grid'|'stock'|'fields'|'guards'|'hq'|'camera'|'spring'|'routes'>
}

const split = basin((x,y)=>
  x>=21 && x<=26 && (y<5 || y>=12 && y<=22 || y>29) ||
  x>=32 && x<=41 && y>=13 && y<=21 || x>=12 && x<=16 && y>=19 && y<=21)
const c = split.grid.cell
const west: Finale['start'] = [['wind',c(2,9)],['refinery',c(8,13)],['crawler',c(10,14)],['light',c(3,21)]]
const base: Finale['start'] = [...west,['wind',c(2,12)],['barracks',c(7,21)],['mast',c(7,9)]]
export const longWithdrawal = {
  ...split,id:'longWithdrawal',credits:1600,wind:1,reserves:3,
  start:[...base,['heavy',c(3,25)],['lancer',c(12,10)],['lancer',c(12,24)],['rover',c(11,17)]],
  columns:[{start:c(28,9),destination:c(48,7),departure:35},
    {start:c(29,26),destination:c(48,27),departure:47}],
  decoy:c(26,25),depot:c(47,16),turrets:[c(43,10),c(43,24)],
  sentries:[['rocket',c(23,8)],['rocket',c(24,26)],['rocket',c(46,9)],['rocket',c(46,25)],['raider',c(44,17)]],
  patrol:{first:52,interval:40,roster:['raider','rocket','raider','rifle'],limit:10}
} satisfies Level

const gates = basin((x,y)=>
  x>=21 && x<=25 && (y<4 || y>=11 && y<=14 || y>=20 && y<=23 || y>30) ||
  x>=33 && x<=39 && (y>=10 && y<=12 || y>=22 && y<=24) || x>=14 && x<=17 && y>=13 && y<=17)
export const nineKeys = {
  ...gates,id:'nineKeys',credits:1850,wind:-1,
  start:[...base,['engineer',c(12,18)],['rifle',c(11,9)],['rifle',c(11,26)]],
  valves:[c(29,6),c(28,26),c(47,14)],transmitter:c(36,16),radio:c(8,26),
  depot:c(46,20),turrets:[c(33,15),c(38,19),c(45,11)],
  sentries:[['rifle',c(30,9)],['raider',c(31,26)],['rocket',c(39,17)],['raider',c(45,20)]],
  patrol:{first:55,interval:41,roster:['raider','rifle','rocket','raider'],limit:9}
} satisfies Level

const divide = basin((x,y)=>
  (x>=22 && x<=24 || x>=32 && x<=34) && (y<5 || y>=12 && y<=21 || y>29) ||
  x>=14 && x<=17 && y>=11 && y<=18 || x>=38 && x<=41 && y>=16 && y<=22,true)
export const commonMeasure = {
  ...divide,id:'commonMeasure',credits:1450,eastCredits:1150,wind:1,
  start:[...west,['lancer',c(12,10)],['lancer',c(12,24)],['wind',c(52,10)],['barracks',c(46,11)],
    ['mast',c(52,21)],['rifle',c(44,10)],['rifle',c(44,24)],['engineer',c(45,18)]],
  eastHQ:c(49,15),radio:c(47,26),link:c(27,24),works:c(27,14),depot:c(27,5),
  turrets:[c(25,9),c(31,9),c(30,17),c(26,21)],
  sentries:[['raider',c(22,26)],['rifle',c(33,24)],['rocket',c(27,11)],['raider',c(30,6)]],
  patrol:{first:42,interval:35,roster:['raider','rocket','rifle','raider','rocket','rifle'],limit:12}
} satisfies Level
