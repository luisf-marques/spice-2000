import { grid, type Level } from './rules'

const map = grid(48,30,(i,j) => {
  if ((i>=21 && i<=26 && (j<5 || (j>=11 && j<=18) || j>=25)) ||
      (i>=15 && i<=20 && j>=13 && j<=16) ||
      (i>=27 && i<=32 && j>=12 && j<=15) ||
      (i>=34 && i<=37 && j>=17 && j<=19) ||
      (i>=11 && i<=14 && (j<6 || j>=24))) return 'ridge'
  if (i>=1 && i<=9 && j>=8+i%2 && j<=21-i%3) return 'rock'
  return i>=39 && i<=46 && j>=5+i%3 && j<=25-i%2 ? 'rock' : 'sand'
})
const {cell} = map
const home = cell(10,14), north = cell(22,8), south = cell(23,21), mine = cell(32,7)
const stock = new Map([[home,300],[north,1500],[south,1200],[mine,300]])

export const spiceWar = {
  id:'spiceWar',grid:map,stock,fields:[...stock.keys()],
  credits:1220,hq:cell(4,13),guards:[cell(8,11),cell(8,17)],camera:[10,15],wind:1,
  spring:{p:home,amount:25,interval:10},
  refinery:cell(41,8),crawler:cell(40,8),enemyFields:[mine,north,south],dispatch:cell(28,6),
  depot:cell(41,20),turrets:[cell(37,21),cell(40,17),cell(42,23)],
  sentries:[['raider',cell(30,9)],['rocket',cell(38,10)],['rifle',cell(36,22)],['raider',cell(39,23)]],
  routes:[
    [cell(38,15),cell(33,9),cell(22,9),cell(12,10)],
    [cell(32,22),cell(23,22),cell(12,19)]
  ],
  raid:{cost:300,count:3,limit:6}
} satisfies Level
