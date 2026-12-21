import { grid, type Level } from './rules'

const map = grid(44,28,(i,j) => {
  if ((i>=19 && i<=24 && (j<7 || (j>=13 && j<=18))) ||
      (i>=25 && i<=30 && j>=15 && j<=17) ||
      (i>=13 && i<=16 && j>=15 && j<=18) ||
      (i>=34 && i<=36 && j<5) ||
      (i>=22 && i<=26 && j>=25)) return 'ridge'
  return i>=1 && i<=9 && j>=6+i%2 && j<=19-i%3 ? 'rock' : 'sand'
})
const {cell} = map
const home = cell(10,12)
const stock = new Map([[home,200],[cell(17,21),900],[cell(29,22),900]])

export const brokenSignal = {
  id:'brokenSignal',grid:map,stock,fields:[...stock.keys()],
  credits:1070,hq:cell(4,11),guards:[cell(8,11),cell(8,14)],camera:[10,13],wind:-1,
  relay:cell(37,7),depot:cell(37,19),turrets:[cell(28,10),cell(33,13)],
  sentries:[['rifle',cell(35,9)],['raider',cell(35,20)],['rocket',cell(39,22)]],
  routes:[
    [cell(32,10),cell(21,9),cell(14,10)],
    [cell(29,22),cell(17,21),cell(10,18)]
  ],
  patrol:{first:50,interval:45,roster:['raider','rifle','raider','rocket'],limit:8},
  spring:{p:home,amount:15,interval:10}
} satisfies Level
