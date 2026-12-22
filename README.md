# HIVEBREAK

A 3D tower defense that runs in the browser. One reactor, eight maps full of things that want it.

Play it at https://td.samuelsullins.com. The game that used to live here is still playable at `/legacy/`.

## What is in it

- 8 missions, each with its own biome, layout and rule twist, 3 difficulties, and an endless mode on every map
- 10 towers, 3 levels each, then a choice between 2 final forms
- 16 enemies including 4 bosses
- 4 powers you aim yourself, and combos between towers (Shatter, Overload, Crush)
- 6 stars per mission: 3 for a healthy core, 2 for the harder difficulties, 1 for the mission's own challenge
- A research tree paid for with those stars

Desktop with a mouse and keyboard. A real GPU helps; the game lowers its own quality if it has to.

## Controls

| Input | Does |
| --- | --- |
| `1` to `0` | Pick a tower, click to place, hold `Shift` to place several |
| Click a tower | Select it. `U` upgrades (`U` or `I` at the final choice), `T` changes targeting, `X` sells |
| `Q` `E` `R` `F` | Powers |
| `Space` | Call the next wave early for bonus credits |
| `P`, `C` | Pause (you can still build), change speed |
| Wheel, right-drag, `WASD` or left-drag | Zoom, orbit, pan |
| `Esc` | Pause menu, or back one screen |
| `V`, `H` | Reset the camera, hide the interface for screenshots |

## Running it

```bash
npm install
npm run dev
```

`npm run build` type-checks and writes the static site to `dist/`. Pushing to `main` deploys it through Cloudflare.

## How it is put together

| Folder | Job |
| --- | --- |
| `src/sim` | The whole game as a deterministic 60 Hz simulation. No rendering, no DOM. It emits events and everything else reacts to them. |
| `src/gfx` | three.js with custom shaders: HDR pipeline, volumetric fog, light field, decals, instanced creatures |
| `src/audio` | Every sound and the music, synthesized at runtime |
| `src/ui` | Menus and HUD in plain DOM |
| `src/game.ts` | Ties those together: input, cameras, mission flow |
| `tools` | Command line helpers |
| `legacy` | The previous game |

There are no downloaded art assets. Towers are built in code. Creatures and props are sculpted from distance fields, which is too slow to do on page load, so they are baked into `public/assets-3d/models.bin`. After changing `creatures.ts`, `props.ts`, `sdf.ts`, or a prop colour in `biomes.ts`, run:

```bash
npm run bake
```

A bot can play any mission without a browser, which is how the difficulty was tuned. Arguments are missions, difficulties, number of runs, and how well the bot plays from 0 to 1.

```bash
npx tsx tools/balance.ts all 0,1,2 4 1
```
