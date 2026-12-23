# LinkedIn GP

A 3D racing game that turns a professional career into a race track, inspired by [git.gp](https://www.git.gp/). An independent project, not affiliated with LinkedIn.

![Drifting through a corner on the demo track](docs/drift.jpg)
![A career break, built as a suspension bridge](docs/bridge.jpg)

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

Phones get on-screen controls and accelerate by themselves. Standard gamepads work too.

## Getting a profile in

LinkedIn does not allow third parties to read a profile from its URL, and its open API returns only a name and photo. So the game reads what LinkedIn gives members: the **Save to PDF** export, or the **data archive** ZIP or CSVs. Jobs can also be typed in. Files are parsed in the browser and never sent anywhere.

## Layout

| Folder        | Job                                                               |
| ------------- | ----------------------------------------------------------------- |
| `src/career`  | Profile types, importers, career analysis, demo and daily careers |
| `src/track`   | Deterministic generator, racing line solver, mapping config       |
| `src/physics` | Fixed-step vehicle model, bot driver, replays                     |
| `src/render`  | Sky, water, city, track, car, particles, post-processing          |
| `src/game`    | Loop, input, sound, camera and race phases                        |
| `src/records` | Personal bests, medals, race codes, leaderboards                  |
| `src/ui`      | React interface                                                   |

## Physics

The vehicle model is purpose-built rather than a general rigid-body engine. It runs at 120 Hz with its own trigonometry (`src/core/dmath.ts`), so results do not depend on how a browser rounds `Math.sin`. A lap is its track plus one input byte per tick. That is how ghosts, race codes and leaderboard checks work: every posted lap is driven again before it is listed.

## Leaderboards

`src/records/leaderboard.ts` uses a shared database when the host page offers one (as claude.ai artifacts do) and this device otherwise. To self-host a global board, implement the two-method `LeaderboardService` against your own API and run `verify` on the server.
