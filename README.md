# Spice 2000

<h2 align="center"><a href="https://luisf-marques.github.io/spice-2000/">▶ Play in your browser</a> · <a href="https://luisf-marques.github.io/spice-2000/?fullscreen=1">⛶ Play in fullscreen</a></h2>
<p align="center">No installation needed. Try all nine missions in Demo mode.</p>

[Campaign](#the-water-road) · [Controls](#controls) · [Run locally](#run-locally)

Spice 2000 is a single-player, real-time strategy game set on a desert trade route. A storm has crippled Ilyen’s water supply. As commander of House Veyra, you need Spice to pay for repairs and an army to keep the road open.

![House Veyra’s base on the western rock shelf, with troops pursuing a retreating column through Split Escarpment](docs/screenshots/split-escarpment.jpg)

## Your first mission

Use a desktop browser with **WebGL 2**, a mouse and a keyboard. Choose **House Veyra → Mission 01 → Play**. Expand **Briefing** for field advice and the optional objective, then select **Start mission**.

With **Play in fullscreen**, click the title screen or press `Enter` to activate fullscreen. Use `Alt` + `Enter` to toggle it later.

1. **Build on rock.** Place a Wind Array, then a Refinery. Its crawler starts harvesting automatically. Leave room for it to unload.
2. **Protect the harvest.** The nearest field won’t cover the quota. Send your Scout Cars to cover the crawler and train Rifle Squads at the Barracks. Stationary infantry take less direct damage on rock.
3. **Deliver 1,000 Spice and repel three raids.** Keep HQ standing. Spend credits as you go: purchases free up storage without reducing your delivery total.

| Harvest Flats | Reed Narrows |
|:---:|:---:|
| ![A selected crawler at the edge of the refinery beside a copper Spice field](docs/screenshots/harvest-flats.jpg) | ![A checkpoint gun firing on Veyra vehicles while infantry approach along the ridge](docs/screenshots/reed-narrows.jpg) |
| Keep the refinery route clear. | Screen your rocket troops with armor. |

## The Water Road

The campaign spans **nine missions in three acts**. Each has its own adaptive score. Listen for a second voice after your first delivery, or for the marching beat to stop when an enemy depot falls.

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

**Campaign** saves completed missions in this browser, not battles in progress. A victory secures a region and unlocks the next mission. Replay any unlocked mission without risking territory. If browser storage is unavailable, progress lasts only in the current tab.

**Demo mode** lets you jump to any mission. The territory map previews that point in the campaign without changing your save.

![The territory map after First Light, with Ilyen and Harvest Flats held and Water Road available next](docs/screenshots/territory-map.jpg)

## Controls

| Action | Input |
| --- | --- |
| Select units | Click or drag a box. Shift-click toggles a unit; Shift-drag adds to the selection. |
| Select matching units on screen | Double-click a friendly mobile unit |
| Select all combat units | `F2` |
| Move, attack, harvest or capture | Right-click a destination or target with the appropriate unit selected |
| Queue orders | Hold `Shift` while issuing orders |
| Assign / recall a group | `Ctrl` or `Cmd` + `1`–`9` / press the number alone |
| Attack-move / escort / stop / hold | `F` / `E` / `X` / `V` with fighters selected |
| Pan | `WASD`, arrow keys or click the powered radar |
| Objectives / pause / cancel | `O` / `P` / `Esc` |
| Collapse panel / hide HUD / fullscreen | `H` / hold `Space` / `Alt` + `Enter` |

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

Start with the [mission-building checklist](docs/mission-building.md). The [House Veyra campaign guide](docs/house-veyra-campaign.md) covers story continuity, technology, tactics and music **with spoilers**.

| Area | Where to start |
| --- | --- |
| Maps, units and technology | [Mission data and rules](src/data/) |
| Combat, navigation and enemy decisions | [Simulation](src/sim/) |
| Campaign progress and territory selection | [Campaign state](src/campaign.ts) and [territory map](src/ui/territoryMap.ts) |
| Three.js rendering and controls | [Battlefield and models](src/three/), [game entry point](src/main.ts) and [HUD](src/ui/) |
| Adaptive music and effects | [Audio engine](src/audio/) and [score renderer](tools/render_score.py) |
| Regression scenarios | [Tests](tests/) |
