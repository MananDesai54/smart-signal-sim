# Smart Signal Simulator

A real Bengaluru junction (Koramangala Water Tank) run two ways on the same traffic:

- **Fixed timer:** the police time-of-day plan, phase by phase, whatever the traffic.
- **Smart signal:** the same phases in the same order, but a green ends when its roads are empty, empty phases are skipped, it never gives more green than the police plan, it holds cars back when the road ahead is full, and it pauses its clock while the junction is locked. A safety layer (the "microcontroller") only allows the police's phase groupings and falls back to the fixed timer when the AI is unplugged.

This is a simplified model built from public data. What is real and what is assumed: [SOURCES.md](SOURCES.md).

## Run it

Open `index.html` through any static server, for example `node tools/serve.mjs` and then http://127.0.0.1:8770/.

URL options: `?preset=emptyRoad|jumpers|jammed`, `?speed=1|4|12|30`, `?seed=7` (repeatable traffic), `?clean=1` (only the junctions), `?view=fixed|smart` (one junction).

## Numbers

`node tools/run.mjs 10` runs both signals on the same traffic (10 random seeds, 2 hours each) and prints average and worst waits. These are the numbers quoted in the video.

## Files

- `src/sim.js`: the engine (no browser code; also runs in Node)
- `src/scenario.js`: traffic levels, demand, vehicle mix
- `src/render.js`, `src/app.js`, `src/style.css`, `index.html`: the web page
- `data/bengaluru/timings.json`: police timing sheets, transcribed
- `data/pune/hourly.csv`: Pune counts as hourly flows
- `tools/`: data processing, headless runs, local server
