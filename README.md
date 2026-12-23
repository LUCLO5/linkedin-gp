# LinkedIn GP

A 3D racing game that turns a professional career into a race track, inspired by [git.gp](https://www.git.gp/). An independent project, not affiliated with LinkedIn.

**[Play it](https://linkedin-gp.luclonsdale5.workers.dev)**

![Driving at a milestone ring on the demo track](docs/ring.jpg)
![The run to the finish at sunset](docs/finish.jpg)

```bash
npm install
npm run dev     # play at http://localhost:5173
npm test        # generation, driving, replay and import tests
npm run build   # static site in dist/
```

## How a career becomes a track

All numbers live in `src/track/config.ts`.

| Career                              | Track                                                  |
| ----------------------------------- | ------------------------------------------------------ |
| Years of experience                 | Length                                                 |
| Each position                       | A section, with its own district and driving character |
| Promotion (new title, same company) | A climb and a launch ramp. Altitude is seniority       |
| Change of field                     | The sharpest corner on the track                       |
| New employer, same field            | A sweeping bend                                        |
| Gap of two months or more           | A suspension bridge, longer for longer gaps            |
| Education                           | The campus you start from                              |
| Certifications                      | Gold seals that fill the boost meter                   |
| Skills                              | Boost pads                                             |
| Milestones                          | Sixty metre rings the road drives through              |

The day also passes as you drive: sunrise at school, sunset today.

## Controls

| Key               | Does                                          |
| ----------------- | --------------------------------------------- |
| W A S D or arrows | Drive                                         |
| Shift             | Hold in a corner to drift, let go for a boost |
| Space             | Spend the boost meter                         |
| V, L, C, M        | Camera, racing line, career notes, sound      |
| R, Esc            | Restart, pause                                |

Phones accelerate by themselves: slide your left thumb to steer. Driving help is on by default there; it only adjusts the inputs, so assisted laps replay and rank like any other. Standard gamepads work too.

## Getting a profile in

LinkedIn does not allow third parties to read a profile from its URL, and its open API returns only a name and photo. So the game reads what LinkedIn gives members: the **Save to PDF** export, or the **data archive** ZIP or CSVs. Text copied from a profile page can be pasted in, and jobs can be typed by hand. Files are parsed in the browser. Nothing leaves the device unless the player posts a time or copies a race code.

## Layout

| Folder        | Job                                                               |
| ------------- | ----------------------------------------------------------------- |
| `src/career`  | Profile types, importers, career analysis, demo and daily careers |
| `src/track`   | Deterministic generator, racing line solver, mapping config       |
| `src/physics` | Fixed-step vehicle model, bot driver, replays                     |
| `src/render`  | Sky, water, city, track, car, particles, post-processing          |
| `src/game`    | Loop, input, sound, camera and race phases                        |
| `src/records` | Personal bests, medals, race codes, leaderboards                  |
| `worker`      | Leaderboard server                                                |
| `src/ui`      | React interface                                                   |

## Physics

The vehicle model is purpose-built rather than a general rigid-body engine. It runs at 120 Hz with its own trigonometry (`src/core/dmath.ts`), so results do not depend on how a browser rounds `Math.sin`. A lap is its track plus one input byte per tick. That is how ghosts, race codes and leaderboard checks work: every posted lap is driven again before it is listed.

## Leaderboards

Three boards: the daily track, the demo track, and **Careers**, where people open their own career for others to race. A racer can add their LinkedIn link, which puts a Connect button beside their time.

The server is one Cloudflare Worker with a D1 database (`worker/`). It also serves the game, so there is one address for everything.

- Posting is always a choice, and says exactly what becomes public.
- Only the person racing their own career can share it. Race codes do not let anyone else post it.
- **Delete my posts** removes everything sent from that device.
- The server checks that a time is exactly as long as the lap sent with it. Every player's game then re-drives each lap and hides any that do not reach the line in that time.
- Names and LinkedIn links are typed in by racers and are not verified. To remove an entry yourself, delete its row from the `runs` table in the Cloudflare dashboard.

Without a server, the game still works and keeps posted times on the device.

### Putting it online

1. In the [Cloudflare dashboard](https://dash.cloudflare.com/?to=/:account/workers-and-pages/create), create a Worker by importing this repository.
2. Keep the name `linkedin-gp` and the default deploy command, `npx wrangler deploy`.

Every push to `main` then updates the live game. The tables are created on first use. If you fork this, delete `database_id` from `wrangler.jsonc` and Cloudflare will make a database of your own.

To run the whole thing locally: `npx wrangler dev`.
