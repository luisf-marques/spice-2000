import { grid, type Level, type Terrain, type Wave } from './rules'

const waves: Wave[] = [
  { at:55, lanes:[4], roster:['raider','raider','raider'] },
  { at:108, lanes:[15], roster:['raider','rifle','raider','raider','rifle','raider'] },
  { at:170, lanes:[4,15], roster:['raider','rifle','raider','rifle','raider',
    'raider','rifle','raider','rifle','raider'] }
]
const map = grid(32,20,surface)
const {cell} = map
const stock = new Map([
  [cell(11, 7), 300], [cell(19, 12), 900], [cell(21, 6), 900]
])
export const firstLight = {
  id:'firstLight',grid:map,stock,fields:[...stock.keys()],quota:1000,waves,
  credits:860,hq:cell(3,8),guards:[cell(7,8),cell(7,11)],camera:[9,10],wind:1
} satisfies Level

function surface(i: number,j: number): Terrain {
  if ((i >= 23 && i <= 26 && j >= 7 + i % 2 && j <= 12) ||
      (i >= 13 && i <= 15 && (j < 4 || j > 15)) ||
      (i === 14 && j >= 8 && j <= 10)) return 'ridge'
  return i >= 1 && i <= 9 && j >= 3 + i % 2 && j <= 16 - i % 3 ? 'rock' : 'sand'
}
