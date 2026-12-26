import type { Grid } from '../data/rules'

export function navigation({cell,cols,rows,terrain,x,y,distance}: Grid) {
  const tiles = Array.from({ length: cols*rows }, (_,i) => i)
  const passable = (p: number) => Number.isInteger(p) && p >= 0 && p < tiles.length && terrain(p) !== 'ridge'
  const neighbors = tiles.map(p => [p-1,p+1,p-cols,p+cols].filter(q => passable(q) && distance(p,q) === 1))
  const edges = tiles.map(p => {
    const moves = [...neighbors[p]]
    for (const i of [-1,1]) for (const j of [-1,1]) {
      const q = cell(x(p)+i,y(p)+j)
      if (passable(q) && Math.abs(x(q)-x(p)) === 1 && corners(p,q).every(passable)) moves.push(q)
    }
    return moves
  })

  function corners(a: number, b: number) {
    return x(a) === x(b) || y(a) === y(b) ? [] : [cell(x(a),y(b)),cell(x(b),y(a))]
  }

  function openEdge(p: number, q: number, walls: Set<number>, busy: Set<number>) {
    return !walls.has(q) && !busy.has(q) && corners(p,q).every(c => !walls.has(c) && !busy.has(c))
  }

  function localSteps(p: number, walls: Set<number>, busy: Set<number>) {
    return edges[p].filter(q => openEdge(p,q,walls,busy))
  }

  function reachable(start: number, walls: Set<number>) {
    const seen = new Set([start])
    for (const p of seen) for (const q of neighbors[p]) if (!walls.has(q)) seen.add(q)
    return seen
  }

  // Strategic distances ignore temporary unit reservations. Movement still uses nextStep.
  function distances(start: number, walls: Set<number>, previous?: Map<number,number>) {
    const result = new Map([[start,0]])
    for (const [p,d] of result) for (const q of edges[p]) {
      if (!result.has(q) && !walls.has(q) && corners(p,q).every(c => !walls.has(c))) {
        result.set(q,d+1)
        previous?.set(q,p)
      }
    }
    return result
  }

  // Expand from the destination, not across a nearby ridge or building.
  function formation(center:number, count:number, walls:Set<number>, busy:Set<number>, dx=0, dy=0) {
    const slots:number[] = []
    const seen = new Set([center])
    for (const p of seen) {
      if (!walls.has(p) && !busy.has(p)) slots.push(p)
      if (slots.length===count) break
      const across = (q:number) => Math.abs((x(q)-x(p))*dx+(y(q)-y(p))*dy)
      const adjacent = [...edges[p]].sort((a,b)=>distance(a,p)-distance(b,p) || across(a)-across(b))
      for (const q of adjacent) {
        if (!walls.has(q) && corners(p,q).every(c=>!walls.has(c))) seen.add(q)
      }
    }
    return slots
  }

  // Only commit the first edge; replan from the next cell with fresh reservations.
  function nextStep(start: number, goals: number[], walls: Set<number>, busy: Set<number>, previous?: Map<number,number>) {
    const ends = goals.filter(p => !walls.has(p) && !busy.has(p))
    if (!ends.length || ends.includes(start)) return
    if (ends.length > 12) {
      const targets = new Set(ends), first = new Map([[start,start]])
      for (const [p,move] of first) for (const q of edges[p]) {
        if (first.has(q) || !openEdge(p,q,walls,busy)) continue
        const next = p === start ? q : move
        if (targets.has(q)) return next
        first.set(q,next)
      }
      return
    }
    const heuristic = (p: number) => Math.min(...ends.map(q => distance(p,q)))
    const frontier = new Map([[start,0]])
    const cost = new Map([[start,0]])
    const first = new Map<number,number>()
    while (frontier.size) {
      let p = start, best = Infinity
      for (const [q,f] of frontier) if (f < best) { p = q; best = f }
      if (ends.includes(p)) return first.get(p)
      frontier.delete(p)
      for (const q of edges[p]) {
        if (!openEdge(p,q,walls,busy)) continue
        const g = cost.get(p)! + distance(p,q)
        if (g >= (cost.get(q) ?? Infinity)) continue
        cost.set(q,g)
        previous?.set(q,p)
        first.set(q,first.get(p) ?? q)
        frontier.set(q,g+heuristic(q))
      }
    }
  }
  function route(start:number, end:number, walls:Set<number>) {
    const previous = new Map<number,number>()
    if (nextStep(start,[end],walls,new Set(),previous)===undefined) return []
    const path = []
    for (let p=end;p!==start;p=previous.get(p)!) path.push(p)
    return path.reverse()
  }
  return {neighbors,localSteps,passable,corners,reachable,distances,nextStep,formation,route}
}
