import { grid, type KorranLevel } from './rules'

const cols = 54, rows = 36
const c = (x:number,y:number) => y*cols+x
type Belt = [number,number,number,number]
function landscape(ridges:Belt[], shelves:Belt[]) {
  const inside = (x:number,y:number) => ([left,top,right,bottom]:Belt) =>
    x>=left && x<=right && y>=top && y<=bottom
  const map = grid(cols,rows,(x,y)=>{
    if (ridges.some(inside(x,y))) return 'ridge'
    return (x>=1 && x<=11 && y>=5+x%3 && y<=30-x%2) || shelves.some(inside(x,y)) ? 'rock' : 'sand'
  })
  const home = c(12,15)
  const stock = new Map([[home,900],[c(17,7),1200],[c(17,27),1400],[c(42,18),1800]])
  return {
    korran:true, grid:map, fields:[...stock.keys()], stock, spring:{p:home,amount:35,interval:10},
    hq:c(4,16), guards:[], camera:[12,18], depot:c(47,15), turrets:[], sentries:[]
  } satisfies Partial<KorranLevel>
}

type Start = KorranLevel['start']
const wash:Start = [['wind',c(2,9)],['reclaimer',c(3,21)],['raider',c(12,12)],['raider',c(12,21)]]
const camp = (forge=c(3,25)):Start => [...wash,['refinery',c(8,14)],['crawler',c(10,15)],['barracks',c(7,21)],['forge',forge]]
const column = (forge?:number):Start => [...camp(forge),['wind',c(2,12)],['motorPool',c(7,25)],['mast',c(7,9)],['escortRig',c(13,17)]]
const field:Start = [...column(),['rocket',c(12,10)],['rifle',c(13,23)]]

export const korranLevels:KorranLevel[] = [
  {
    ...landscape([[19,12,27,21],[28,15,38,18],[31,0,35,5],[32,27,35,35]],[[14,15,17,18],[15,10,20,11],[15,22,20,23]]),
    id:'redDust', tier:1, wind:1, credits:1000, start:wash, sites:[],
    routes:[[c(48,8),c(21,9),c(14,13)],[c(48,27),c(23,25),c(14,21)]],
    patrol:{first:30,interval:42,roster:['raider','rifle','raider'],limit:6}
  },
  {
    ...landscape([[20,0,23,6],[20,12,23,24],[20,30,23,35],[35,6,39,14],[35,21,39,30]],
      [[15,14,18,20],[25,15,33,20],[30,4,33,8],[27,26,31,31]]),
    id:'tollOfIron', tier:2, wind:-1, credits:1150,
    start:[...camp(),['rocket',c(13,19)],['rifle',c(13,11)]], sites:[c(28,17),c(31,7),c(29,28)],
    sentries:[['rifle',c(29,8)],['raider',c(31,27)]],
    routes:[[c(43,3),c(33,4)],[c(43,32),c(33,31)]],
    patrol:{first:55,interval:48,roster:['raider','rocket','rifle'],limit:7}
  },
  {
    ...landscape([[19,0,25,13],[19,22,25,35],[32,7,39,14],[35,21,41,31]],
      [[14,16,50,19],[23,14,30,15],[26,20,31,22]]),
    id:'lastTrain', tier:3, wind:1, credits:1200,
    start:[...column(c(9,19)),['rifle',c(14,21)],['rocket',c(15,14)]],
    sites:[c(50,17),c(12,17),c(12,18),c(12,19)],
    sentries:[['rifle',c(36,16)],['raider',c(37,19)]],
    routes:[[c(29,5),c(29,16)],[c(32,32),c(32,19)]],
    patrol:{first:21,interval:13,roster:['raider','rocket'],limit:6}
  },
  {
    ...landscape([[23,0,29,8],[23,27,29,35],[34,13,38,22],[15,14,18,20]],
      [[18,9,23,12],[18,23,23,26],[26,15,31,20],[43,13,51,22]]),
    id:'boneMarket', tier:4, wind:-1, credits:1420, start:field, sites:[c(20,10),c(20,24)],
    turrets:[c(43,13),c(43,22)], sentries:[['raider',c(40,10)],['raider',c(40,26)],['rocket',c(47,20)]],
    routes:[[c(50,8),c(36,10)],[c(50,28),c(36,25)]],
    patrol:{first:18,interval:32,roster:['raider','raider','rifle','raider'],limit:9}
  },
  {
    ...landscape([[19,11,22,23],[28,17,33,21],[35,8,38,15],[40,24,43,35]],
      [[24,5,31,10],[23,14,27,20],[31,24,38,28]]),
    id:'twoReceipts', tier:5, wind:1, credits:1550, start:[...field,['engineer',c(12,19)]],
    sites:[c(27,7),c(35,25)], turrets:[c(30,11),c(37,22)],
    sentries:[['rocket',c(25,9)],['rifle',c(32,27)],['raider',c(33,23)]],
    routes:[[c(49,4),c(32,5)],[c(49,21),c(39,21)]],
    patrol:{first:42,interval:34,roster:['rocket','rifle','raider'],limit:9}
  },
  {
    ...landscape([[20,5,23,16],[25,21,29,32],[32,3,36,14],[38,21,41,35]],
      [[17,17,40,19],[30,20,33,23],[44,7,51,12],[15,30,21,32]]),
    id:'defaultDebt', tier:6, wind:-1, credits:1650, start:[...field,['rocket',c(14,21)]],
    sites:[c(47,9),c(27,7),c(19,30)], turrets:[c(27,15),c(35,20)],
    sentries:[['rifle',c(26,14)],['raider',c(34,17)],['rocket',c(36,21)]],
    routes:[[c(50,31),c(45,19)],[c(50,2),c(48,6)]],
    patrol:{first:60,interval:40,roster:['raider','rocket','rifle'],limit:8}
  },
  {
    ...landscape([[16,11,28,22],[32,0,36,18],[38,25,42,35],[24,29,30,35]],
      [[12,20,15,23],[12,24,37,26],[27,23,36,23],[31,27,35,34]]),
    id:'rearGuard', tier:7, wind:1, credits:1750,
    start:[...field,['escortRig',c(15,25)],['wagon',c(14,21)],['wagon',c(16,24)]],
    sites:[c(33,33),c(12,24),c(12,25),c(12,26),c(12,27)],
    sentries:[['raider',c(31,23)],['rocket',c(34,29)]],
    routes:[[c(14,5),c(14,22)],[c(48,21),c(34,22)]],
    patrol:{first:15,interval:16,roster:['raider','rifle','rocket'],limit:9}
  },
  {
    ...landscape([[18,10,27,13],[18,22,27,25],[36,5,39,13],[36,22,39,30]],
      [[20,4,30,8],[30,15,37,20],[20,28,30,32]]),
    id:'witnessStones', tier:8, wind:-1, credits:1820,
    start:[...field,['engineer',c(12,18)],['engineer',c(12,23)]],
    sites:[c(24,6),c(33,17),c(24,29)], turrets:[c(30,16),c(42,20)],
    sentries:[['rifle',c(25,8)],['rocket',c(27,29)],['raider',c(32,19)]],
    routes:[[c(49,4),c(34,4)],[c(49,32),c(34,31)]],
    patrol:{first:38,interval:35,roster:['rocket','rifle','raider'],limit:9}
  },
  {
    ...landscape([[18,0,21,11],[18,22,21,35],[27,12,34,21],[39,0,41,8],[39,22,42,30]],
      [[22,8,26,13],[22,22,26,27],[36,13,50,19],[29,5,35,10]]),
    id:'charterGate', tier:9, wind:1, credits:1950, start:[...field,['rocket',c(14,19)],['gantry',c(3,28)]],
    depot:c(31,6), sites:[c(47,15),c(23,10),c(23,23),c(12,17)],
    turrets:[c(28,9),c(35,8),c(38,19)],
    sentries:[['rifle',c(31,10)],['rocket',c(35,11)],['raider',c(37,22)],['rocket',c(36,25)]],
    routes:[[c(51,3),c(38,10)],[c(49,32),c(36,26)]],
    patrol:{first:40,interval:36,roster:['raider','rocket','raider','rifle'],limit:10}
  }
]
