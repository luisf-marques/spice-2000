import { grid, type SkirmishLevel } from './rules'

export function skirmishLevel(korran:boolean, arena:SkirmishLevel['arena'], survival:boolean, adaptive:boolean):SkirmishLevel {
  const narrow = arena==='Narrows'
  const map = grid(48,32,(x,y)=>{
    if (narrow) {
      if (x>=21 && x<=25 && Math.abs(y-8)>2 && Math.abs(y-23)>2) return 'ridge'
    } else if ((x-17)**2+(y-10)**2<=16 || (x-30)**2+(y-21)**2<=16) return 'ridge'
    if (x>=1 && x<=11 && y>=4 && y<=27 || x>=39 && x<=46 && y>=11 && y<=21 ||
        x>=16 && x<=34 && (narrow ? y===8 || y===9 || y===23 || y===24 : y>=14 && y<=17)) return 'rock'
    return 'sand'
  })
  const c = map.cell, home = c(12,15)
  const stock = new Map([[home,900],[c(14,22),1200],[c(26,8),1500],[c(35,24),1600]])
  const start:SkirmishLevel['start'] = [
    ['wind',c(2,7)],['wind',c(2,22)],['refinery',c(8,14)],['crawler',c(10,15)],
    ['barracks',c(7,21)],['mast',c(8,10)],['rocket',c(11,18)]
  ]
  if (korran) start.push(['forge',c(7,17)],['reclaimer',c(4,11)],['raider',c(11,12)],['raider',c(11,20)])
  else start.push(['light',c(7,17)],['guard',c(11,12)],['guard',c(11,20)])
  return {
    id:'skirmish',arena,survival,adaptive,start,grid:map,stock,fields:[...stock.keys()],
    ...korran ? {korran:true,tier:4} : {veyra:true},
    hq:c(3,15),guards:[],credits:1400,camera:[12,16],wind:narrow ? 1 : -1,
    spring:{p:home,amount:45,interval:10},depot:c(42,15),
    turrets:survival ? [] : [c(38,12),c(38,20)],
    sentries:survival ? [] : [['rocket',c(40,14)],['raider',c(40,18)]],
    routes:narrow ? [[c(33,8),c(23,8),c(13,10)],[c(33,23),c(23,23),c(13,22)]]
      : [[c(32,9),c(23,15),c(13,16)],[c(31,27),c(19,26),c(13,22)]],
    patrol:{first:40,interval:38,roster:['raider','rifle','rocket','raider'],limit:12}
  }
}
