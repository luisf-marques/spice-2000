# Spice 2000

<h2 align="center"><a href="https://luisf-marques.github.io/spice-2000/">▶ Play in your browser</a> · <a href="https://luisf-marques.github.io/spice-2000/?fullscreen=1">⛶ Play in fullscreen</a></h2>
<p align="center"><strong>Two playable houses · Two campaigns · 18 missions</strong><br>Choose a house and play its nine missions in order, or jump to any mission in Demo mode.</p>
<p align="center"><a href="https://github.com/sponsors/luisf-marques"><strong>♥ Sponsor Spice 2000 on GitHub</strong></a></p>

Spice 2000 is a single-player, real-time strategy game about two cities fighting to keep their pumps running. House Veyra needs the Water Road open to save Ilyen. House Korran needs the tolls to buy fuel for Cinder Reach. Command either side of the same conflict.

![Veyra’s crawler crosses the sand as a red raiding party approaches the defenders on Harvest Flats](docs/screenshots/veyra-first-light.jpg)

[First mission](#your-first-mission) · [Veyra](#the-water-road) · [Korran](#the-iron-ledger) · [Controls](#controls) · [Run locally](#run-locally)

## Crawler fleets

Select a powered **Refinery → Build Crawler** to buy another harvester for **150 credits**. Production takes eight seconds, one at a time. Both houses can field **2** Crawlers in missions 1–3, **3** in 4–6 and **4** in 7–9 or skirmish. The first is free. If all are lost, the Refinery replaces one free unless a paid Crawler is already being built.

The first Crawler works the home spring. Extras seek separate stocked fields. Use **Next Crawler** to cycle through them, right-click a field to redirect one, or press `T` to return cargo. If storage fills, spend credits or add a Vault. In **Broken Signal**, screen the southern field with Scouts and rally Rocket Troops nearby before advancing on the depot.

## Skirmish (Beta 5)

Choose **Skirmish** below the house cards. Either house can play **Assault** (destroy the eastern depot marked D) or **Survival** (clear six waves). Losing HQ ends either battle. Skirmishes never write campaign progress.

**Narrows** funnels attacks through two rock passes. **Twin Basins** has an open center and a southern bypass. A moving amber band on the map and radar marks a sandstorm. On sand inside the band, both armies move 40% slower and take twice as long to reload. Take shelter on rock.

Each army starts with 60 repair parts and can store 180. Select the support building to see its reach. Each part restores one HP to a damaged vehicle.

| House | Field support | Supply line |
|---|---|---|
| Veyra | Powered Mast drones repair one vehicle, even in motion, within 8 tiles at 8 HP/s. | Deliver 100 Spice for 20 parts. Keep storage free. |
| Korran | A powered, deployed Forge repairs one parked vehicle within 4 tiles at 16 HP/s. Pack and move it to the front. | Keep the Mill powered to recover 40 parts per destroyed enemy vehicle. |

The first attack comes at 40 seconds. **Fixed** uses a 38-second interval. **Adaptive** (default) allows 50 seconds when HQ is badly damaged or fewer than three fighters remain, and cuts the interval to 30 seconds against eight or more fighters. It can swap rifles and rockets to counter your army. Both settings send four units per wave, with at most 12 active attackers.

## Houses of the Water Road

| House | Campaign | How you hold the road |
| --- | --- | --- |
| **Veyra** | [The Water Road](#the-water-road) | Build permanent factories on rock. Rally reinforcements to the front while protecting the harvest that pays for them. |
| **Korran** | [The Iron Ledger](#the-iron-ledger) | Pack up the factory and follow the convoy. Decide when to stop producing vehicles so the next wave can roll out closer to the fight. |

Two other factions shape the conflict. **Meridian** offers fuel in exchange for future tolls. The **Reed Clans** keep the wells running and hold the original gauges that show how much water is available. Neither is a playable house.

## Your first mission

Use a desktop browser with **WebGL 2**, a mouse and a keyboard. Both houses are available from the start. For a first game, choose **House Veyra → Mission 01 → Play**. Expand **Briefing** for field advice and the optional objective, then select **Start mission**.

With **Play in fullscreen**, click the title screen or press `Enter` to activate fullscreen. Use `Alt` + `Enter` to toggle it later.

1. **Build on rock.** Place a Wind Array, then a Refinery. Its crawler starts harvesting automatically. Leave room for it to unload.
2. **Protect the harvest.** The nearest field won’t cover the quota. Send your Scout Cars to cover the crawler and train Rifle Squads at the Barracks. Stationary infantry take less direct damage on rock.
3. **Deliver 1,000 Spice and repel three raids.** Keep HQ standing. Spend credits as you go: purchases free up storage without reducing your delivery total.

| Harvest Flats | Reed Narrows |
|:---:|:---:|
| ![A selected crawler at the edge of the refinery beside a copper Spice field](docs/screenshots/harvest-flats.jpg) | ![A checkpoint gun firing on Veyra vehicles while infantry approach along the ridge](docs/screenshots/reed-narrows.jpg) |
| Keep the refinery route clear. | Screen your rocket troops with armor. |

## The Water Road

**House Veyra · Playable now.** You start by guarding a single crawler. By the final mission, you’re running two bases that can’t share a power grid or a bank account. Each mission has its own adaptive score. Listen for a second voice after your first delivery, or for the marching beat to stop when an enemy depot falls.

![Veyra’s column rounds a ridge above the retreat route in The Long Withdrawal](docs/screenshots/veyra-withdrawal.jpg)

*The Long Withdrawal · A ridge splits the pursuit. Pick the wrong target and the real command posts slip away.*

<details>
<summary>All nine missions and field orders (minor spoilers)</summary>

| Mission | Region | Field orders |
| --- | --- | --- |
| **Act I** | **Water for Ilyen** | |
| 01 · First Light | Harvest Flats | Fund emergency repairs while defending the harvest. |
| 02 · Broken Signal | Water Road | Open a convoy route through a network of guns and patrols. |
| 03 · Spice War | Eastern Spice Basin | Disrupt the enemy economy before it funds another raid. |
| **Act II** | **The price of passage** | |
| 04 · The Dry Crossing | Reed Narrows | Break through two checkpoints to reach a clan shelter. |
| 05 · The Brass Gauge | Glass Wells | Capture a pumping station intact and escort its crew home. |
| 06 · Empty Freight | Salt Exchange | Intercept supply trucks between the freight yard and the depot. |
| **Act III** | **Who owns the wells?** | |
| 07 · The Long Withdrawal | Split Escarpment | Spot the decoy and intercept two mobile command posts. |
| 08 · Nine Keys | Nine Gates | Divide your forces to hold multiple valve houses at once. |
| 09 · A Common Measure | Headwaters | Coordinate two isolated commands with separate power and credits. |

</details>

![House Veyra’s base on the western rock shelf, with troops pursuing a retreating column through Split Escarpment](docs/screenshots/split-escarpment.jpg)

### Campaign saves and Demo mode

**Campaign** saves completed missions separately for each house in this browser, not battles in progress. A victory unlocks the next mission for that house. Replay any unlocked mission without risking progress. If browser storage is unavailable, progress lasts only in the current tab.

**Demo mode** lets you jump to any mission. The territory map previews that point in the campaign without changing your save.

![The territory map after First Light, with Ilyen and Harvest Flats held and Water Road available next](docs/screenshots/territory-map.jpg)

## The Iron Ledger

**House Korran · Playable now.** Start with **Red Dust** at Cinder Wash. In return for Meridian’s fuel, Korran agrees to collect tolls on the very road Veyra needs to reopen. Across nine missions, the rear guard uncovers two claims on the same water. The crews who once held the checkpoints must now get witnesses through them.

![Korran’s Rolling Forge deployed on the causeway between the home base and the fighting](docs/screenshots/korran-forge-preview.jpg)

**03 · Last Train East.** The HQ and Refinery stay home. The Rolling Forge moves onto the causeway, pausing its queue until it deploys again. Now Raiders can join the convoy without crossing half the map.

![Korran’s selected Spur Wagon covers the bend at Black Switchback](docs/screenshots/korran-rear-guard-preview.jpg)

**07 · Rear Guard.** A Spur Wagon covers a 120° arc, so facing matters. Aim it down the approach, screen its flanks and send Escort Rigs with the transports to absorb part of each direct hit.

<details>
<summary>Korran field controls and salvage</summary>

- **Relocate:** Select a Forge or Spur Wagon. Press `B` to pack, then `B` and click open rock to deploy. `R` rotates the wagon’s firing arc before placement. `B` cancels a transition.
- **Repair:** With a damaged vehicle selected, right-click a `+` wreck or press `Y` and click it. Stay out of fire for four seconds to restore up to 25% of maximum health.
- **Recover credits:** A powered Reclamation Mill pays 50 credits per enemy vehicle destroyed, up to 600 per mission. Field repairs work without the Mill.

</details>

## Controls

| Action | Input |
| --- | --- |
| Select units | Click or drag a box. Shift-click toggles a unit; Shift-drag adds to the selection. |
| Select matching units on screen | Double-click a friendly mobile unit |
| Select all combat units | `F2` |
| Move, attack, harvest or capture | Right-click a destination or target with the appropriate unit selected |
| Queue orders | Hold `Shift` while issuing orders. Numbered waypoints show the lead unit’s route. |
| Keep together | `G` with multiple mobile units selected. New moves and attack-moves match the slowest active member. Off by default. |
| Assign / recall a group | `Ctrl` or `Cmd` + `1`–`9` / press the number alone. Double-tap to center. |
| Attack-move / escort / stop / hold | `F` / `E` / `X` / `V` with fighters selected |
| Combat stance | `K` Defensive (default): engage in range. `J` Aggressive: idle fighters pursue armed enemies up to three tiles, then return when contact ends. |
| Hold / Return fire | `V` cancels orders and fires in place until given a new order. `L` only fires at enemies that hit the unit in the last five seconds, unless you explicitly order an attack. |
| Pan | `WASD`, arrow keys or click the powered radar |
| Zoom | Scroll over the map to zoom around the pointer. Fullscreen always fits the entire map. |
| Objectives / pause / cancel | `O` / `P` / `Esc` |
| Collapse panel / hide HUD / fullscreen | `H` / hold `Space` / `Alt` + `Enter` |

**Watch the orange arc** behind selected combat vehicles. Direct hits through that 90-degree arc deal 25% more damage. Splash, infantry, unarmed transports and structures are unaffected. Enemy squads can flank isolated vehicles, and patrols can switch approaches to avoid turrets and deployed wagon guns. Keep a second unit nearby and cover both roads.

Shortcuts depend on the selection. Select HQ to build, a Barracks to train infantry, or a factory to produce vehicles. Right-click open ground with a production building selected to set its rally point.

## Run locally

Use a current Node.js 22 release (22.12 or newer) and npm, matching the [GitHub Pages workflow](.github/workflows/pages.yml).

```sh
git clone https://github.com/luisf-marques/spice-2000.git
cd spice-2000
npm ci
npm run dev
```

Open the local URL printed by Vite. Live reload is off by default so edits won’t interrupt a battle. To enable it, use `npm run dev -- --mode live`.

### Test and build

```sh
node --test --test-concurrency=1 tests/*.test.mjs
npm run build
npm run preview
```

The build type-checks TypeScript and writes the static site to `dist/`. The Pages workflow sets the `/spice-2000/` base path for deployment.

## Contributing

Start with the [mission-building checklist](docs/mission-building.md). The [House Veyra](docs/house-veyra-campaign.md) and [House Korran](docs/house-korran-campaign.md) guides cover story continuity, technology, tactics and music **with spoilers**.

| Area | Where to start |
| --- | --- |
| Maps, units and technology | [Mission data and rules](src/data/) |
| Combat, navigation and enemy decisions | [Simulation](src/sim/) |
| Campaign progress and territory selection | [Campaign state](src/campaign.ts) and [territory map](src/ui/territoryMap.ts) |
| Three.js rendering and controls | [Battlefield and models](src/three/), [game entry point](src/main.ts) and [HUD](src/ui/) |
| Adaptive music and effects | [Audio engine](src/audio/) and [score renderer](tools/render_score.py) |
| Regression scenarios | [Tests](tests/) |
