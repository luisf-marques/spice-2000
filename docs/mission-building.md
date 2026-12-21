# Building a campaign mission

Read the task section and [Checks](#checks). Paths are relative to the project root. Use the matching chapter in the [Veyra](house-veyra-campaign.md) or [Korran](house-korran-campaign.md) guide for intent; proposals are not live rules.

| Task | Start here |
|---|---|
| New mission | [Map](#map) → [Objectives and AI](#objectives-and-ai) → [Campaign](#campaign) |
| Terrain, Spice, textures or light | [Surface](#surface) |
| New structure or unit | [Buildings](#buildings) or [Units](#units) → [Models](#models) → [Interface and audio](#interface-and-audio) |

## Map

- Pick one example: `src/data/firstLight.ts` for quota/waves, `src/data/brokenSignal.ts` for patrols, `src/data/spiceWar.ts` for a funded enemy economy. Reuse the shape, not the layout. Extend `Level` in `src/data/rules.ts` and export the mission with `satisfies Level`.
- Use `grid(cols,rows,surface)` and `cell(x,y)` for positions. Check bounds **before** flattening coordinates. Align `stock`, fields, replenishment, spawns and camera. Keep ridges impassable, rock buildable within mission restrictions and sand exposed to worms.
- Check `src/sim/navigation.ts` with actual footprints: leave HQ construction space, factory exits, crawler round trips and reachable firing positions. Test both passes with units occupying choke points; static reachability alone is insufficient.

## Objectives and AI

- In `src/sim/mission.ts`, follow initialization → dispatch → `tick()` → result. Define exact win/loss triggers and simultaneous outcomes (currently HQ loss wins ties). Match `showObjectives` and result text in `src/main.ts`. Never describe a story event as a required player action.
- `src/sim/strategy.ts` chooses routes, recalls and escorts; `src/sim/tactics.ts` handles local fighting. Audit mission-ID branches, lane coordinates, warnings, spawn caps and payment. Do not let a new ID silently inherit the last `else` branch.
- Give each threat a warning and a counter available **this** mission. Try a rush, entrenched defense, mixed push and recovery after losing the featured unit. Compare multiple seeds; do not compensate for a broken path with extra income.

## Surface

- Start with `ground` and `seeded` in `src/art.ts` and `noise` in `src/sandstone.ts`. Vary dune direction, rock wear and color with deterministic world coordinates. Preserve distinct silhouettes for ridges, buildable rock and open sand at maximum zoom-out.
- `src/three/terrain.ts`: `landscape` turns painted relief into an sRGB canvas texture and displaced terrain; `seam` builds Spice detail. Check rich, depleted and replenished deposits against simulation stock. Decoration must not imply a playable route through a ridge.
- Check `cols × width` and `rows × height` against `maxTextureSize` even at 1×. `src/three/battlefield.ts` owns sunlight, shadows, render density and disposal. Reuse those lights; check shadow contrast on both Houses. `src/three/interface.ts` lights previews separately.

## Buildings

- Trace **Wind Array** (`wind`) in `src/data/rules.ts`: `buildings`, `buildingNames`, `cost`, `durations`, `available`, `siteSize`, `prerequisite`, `limits`, `demand`. Example: a 2×2 generator supplies power rather than consuming it. Do not copy its generator behavior for a consumer.
- Set health and footprint behavior in `src/sim/entity.ts`. In `src/sim/mission.ts` check `buildError`, placement, construction, destruction and `updateGrid`. A new consumer needs a position in the power priority list, not just a demand value. Test blackout and recovery.
- For a producer, wire `producer` and its queue, rally and exit handling. Verify the starting budget can reach the first income source. Check the [tech ladder](house-veyra-campaign.md#territory-and-production) before adding a prerequisite.

## Units

- Korran's Forge and Spur Wagon change footprint without replacing the entity. Use `Mission.pack`, `deploymentError` and `deploy` rather than editing `blocked` directly. Check temporary reservations, paid queues, exit clearance and forward rock on both approaches. A wagon is a recruit even when deployed. Count queued wagons toward the limit.
- Resolve attacks through `Entity.weapon`, not the model name. A Korran Raider uses `burst`, hostile Raiders retain `raider`. Never tie chapter victory to optional wreck repairs. Check both liberation and salvage routes in Bone Market.

- **Lancer** (`lancer`): follow `recruits`, `producer`, `vehicles`, `damage`, price, duration and availability in `src/data/rules.ts`. It comes from a retrofitted Light Factory; enforce unlocks in the simulation as well as the panel. Give every weapon a role and an explicit weakness.
- **Rifle Squad** (`rifle`): use the Barracks path. Check health, `infantry`, armor, mobility, cover and overrun eligibility in `src/sim/entity.ts`. Review `src/sim/combat.ts` for targeting, damage and impacts. Keep noncombat units out of armed behavior.
- For enemy use, check `Attacker`, faction defaults, sentry versus mobile assignments and AI weapon handling. A player recruit is not automatically a legal enemy spawn.

## Models

- `src/three/models.ts`: extend `assemble` and its dispatch (`wind` structure, `lancer` vehicle, `rifle` squad). Use `Parts`, faction accents and `scouredPaint` wear. Make the role readable by shape, not color alone. Check footprint, barrel direction and selection at gameplay scale.
- `model` clones cached templates. Avoid mutating shared materials per unit. In `animateModel`, reset named parts on reuse, drive travel from displacement, and respect construction, power, recoil, detail level and reduced motion. Keep effects in `src/effects.ts`, not simulation state.

## Interface and audio

- Match `index.html` IDs to kinds (`lancer`, `lancerStatus`, `lancerCount`). Wire accessible labels, conflict-free shortcuts, costs, locked reasons and queue feedback in `src/ui/panel.ts` and `src/main.ts`. Check compact controls in `src/ui/style.css`, preview models, radar and objective markers.
- Match weapon cues in `src/audio/sounds.ts` and mix in `src/audio/mixer.ts`. Follow the [music brief](house-veyra-campaign.md#music-direction-for-mission-design). Check `src/audio/score.ts`, `tools/render_score.py` and `public/audio/` together: unique mission score, synchronized stereo loops, pause/resume and alert clarity. Render only changed themes, e.g. `python3 tools/render_score.py spiceWar`.

## Campaign

- Follow the [save migration note](house-veyra-campaign.md#implementation-handoff). Keep `src/campaign.ts` completion keys stable. Legacy `dune3000.complete` proves victory in 03 only, not completion of a longer campaign.
- Register the level in its house's ordered list and `chapterTitles`. `src/main.ts` assigns the nine menu slots by house. Update `regions` in `src/ui/territoryMap.ts`. Check house-local numbering, one gain per first win, no loss on defeat, replay, old saves, blocked storage and Demo without writes.
- For Korran, use `src/data/korran.ts` for tier, starting forces and routes, `src/sim/korran.ts` for events and objectives, and `tests/korran.test.mjs` for outcomes. Pass allegiance explicitly when spawning Raiders. Use `src/three/livery.ts` for paint, not for targeting. Check Mill power and salvage recovery independently of harvested Spice.
- `Mission.chapter` supplies story, optional status and alerts. See `src/sim/actOne.ts` and `tests/infrastructure.test.mjs` for optional tasks; `src/data/actTwo.ts`, `src/sim/operation.ts` and `tests/actTwo.test.mjs` for multi-stage objectives. Keep radar markers, checklist and victory predicates in sync.
- For mobile deployment, recapture or split commands, see `src/data/actThree.ts`, `src/sim/finale.ts` and `tests/actThree.test.mjs`. Use `Mission.activeHQ` for the surviving command and `budget(site.p)` for local production. Do not assume west HQ loss always ends play.

## Checks

Run the relevant files together: `node --test --test-concurrency=1 tests/models.test.mjs tests/camera.test.mjs` for rendering; substitute `tests/infrastructure.test.mjs` for production, `tests/combat.test.mjs` for combat/AI, `tests/campaign.test.mjs` for progression or `tests/audio.test.mjs` for sound. Add a focused regression for new behavior.

For a new mission, run `node --test --test-concurrency=1 tests/*.test.mjs` and `npm run build`. In `npm run dev`, check desktop and compact layouts, zoom/picking, objectives, pause, retry, both results and next unlock. Update the campaign chapter to distinguish what shipped from what remains proposed.
