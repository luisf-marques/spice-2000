import { grid, type Level } from './rules'

type Operation = Extract<Level,{operation:true}>
function basin(ridge: (x:number,y:number)=>boolean, shelf: (x:number,y:number)=>boolean) {
  const map = grid(52,34,(x,y) => ridge(x,y) ? 'ridge' :
    (x>=1 && x<=11 && y>=6+x%3 && y<=27-x%2) || shelf(x,y) ? 'rock' : 'sand')
  const c = map.cell
  const home = c(12,16)
  const stock = new Map([[home,600],[c(18,8),1400],[c(19,25),1600],[c(35,24),1300]])
  return {
    operation:true, grid:map, stock, fields:[...stock.keys()], hq:c(4,15), camera:[12,17],
    spring:{p:home,amount:30,interval:10}, depot:c(45,24),
    routes:[[c(38,9),c(25,8),c(14,10)],[c(34,26),c(24,25),c(13,23)]]
  } satisfies Pick<Operation,'operation'|'grid'|'stock'|'fields'|'hq'|'camera'|'spring'|'depot'|'routes'>
}

const narrows = basin((x,y) =>
  (x>=22 && x<=27 && (y<5 || y>=12 && y<=21 || y>28)) ||
  (x>=31 && x<=35 && y>=14 && y<=19) || (x>=40 && x<=43 && y>=12 && y<=17),
  (x,y) => x>=29 && x<44 && y>=6 && y<=10)
const c = narrows.grid.cell
const base: Operation['start'] = [['wind',c(2,9)],['refinery',c(8,13)],['crawler',c(10,14)]]
export const dryCrossing = {
  ...narrows,id:'dryCrossing',wind:1,credits:1200,guards:[c(11,11),c(11,21)],
  start:[...base,['light',c(3,20)],['carrier',c(13,17)],['rifle',c(12,12)],['rifle',c(12,20)]],
  shelter:c(45,7),workshops:[c(36,6),c(38,12)],turrets:[c(26,8),c(27,25)],
  sentries:[['rifle',c(28,9)],['raider',c(29,24)],['rocket',c(42,24)]],
  patrol:{first:65,interval:55,roster:['rifle','raider','rocket'],limit:7}
} satisfies Level

const wells = basin((x,y) =>
  (x>=20 && x<24 && y>=10 && y<=22) || (x>=30 && x<=34 && (y<4 || y>8 && y<=18)) ||
  (x>=39 && x<=41 && y>=14 && y<=22) || (x>=13 && x<=17 && y>=26),
  (x,y) => x>14 && x<47 && y>=5 && y<=7)
export const brassGauge = {
  ...wells,id:'brassGauge',wind:-1,credits:1460,guards:[c(11,11),c(11,21)],
  start:[...base,['barracks',c(3,20)],['mast',c(7,9)],['rifle',c(12,12)],['engineer',c(12,18)]],
  pump:c(44,6),manifest:c(29,27),gate:c(2,17),
  turrets:[c(26,10),c(38,10),c(43,22)],
  sentries:[['rifle',c(40,6)],['raider',c(36,8)],['rocket',c(46,10)],['raider',c(43,25)]],
  patrol:{first:60,interval:52,roster:['raider','rifle','rocket','raider'],limit:8}
} satisfies Level

const salt = basin((x,y) =>
  (x>=21 && x<=28 && (y<5 || y>=11 && y<=21 || y>28)) ||
  (x>=37 && x<=42 && y>=12 && y<=21) || (x>=14 && x<=17 && y>=13 && y<=18),
  (x,y) => x>=29 && x<=33 && y>=12 && y<=15)
export const emptyFreight = {
  ...salt,id:'emptyFreight',wind:1,credits:1550,guards:[],
  start:[...base,['wind',c(2,12)],['barracks',c(3,20)],['mast',c(7,9)],['light',c(7,21)],
    ['lancer',c(12,11)],['lancer',c(12,20)],['rifle',c(11,17)],['rifle',c(11,18)]],
  yard:c(33,6),roads:[[c(35,10),c(35,22)],[c(45,8),c(46,20)]],
  turrets:[c(30,8),c(36,5),c(41,24),c(47,22)],
  sentries:[['rocket',c(33,10)],['raider',c(35,8)],['rifle',c(40,26)],['rocket',c(44,27)]],
  patrol:{first:35,interval:38,roster:['raider','rocket','rifle','raider'],limit:10}
} satisfies Level
