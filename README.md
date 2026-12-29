# PlayGround

# Fayfa Rush: The Glass Dunes

A complete, dependency-free browser runner inspired by Fayfa Rush, set in a new moonlit level: **The Glass Dunes**.

## Play

Open `index.html` directly, or run a static server from the project root (`python3 -m http.server 3000`) and visit `http://localhost:3000`.

### How it works

- **Goal:** Run for 60 seconds, collect all **12 Sunshards**, and reach the **Mirage Gate**.
- **New level:** The Glass Dunes — a dusk-lit desert highway with three lanes, moon-phase gates, hurdles, and dust blocks.
- **New mechanic — Realm Shift:** Press `Space` / tap `SHIFT` / swipe up (tap) to flip between the **Sun** and **Moon** realms. Sun-gate obstacles shatter harmlessly in the Sun realm, moon-gate obstacles shatter harmlessly in the Moon realm; mismatched gates cost a life.
- **Fresh challenge:** A 60-second time limit, a 12-shard collection target, and three lives combine into one run. The Mirage Gate approaches in the final seconds.
- **Controls:** `←` / `→` or `A` / `D` change lane · `Space` shifts realm · `↑` / `W` hops hurdles. On phones/tablets, use the on-screen buttons, or swipe left/right to change lane, swipe down to hop, and tap to shift realm.
- Best distance is saved to `localStorage`.

### Files

- `index.html` — page structure, HUD, overlays, and touch controls
- `style.css` — responsive layout for desktop, tablet, and phone (portrait + landscape)
- `game.js` — canvas renderer, game loop, spawning, collision, audio, and input handling

***

<!-- omgithub:readme:start -->
## 🚀 Build, play, and remix with OMGithub

**Created using [OMGithub.com](https://go.ondev.store/).**

[![OMGithub](https://img.shields.io/badge/OMGithub-Open%20project-orange?style=for-the-badge)](https://go.ondev.store/jankovictodor6-lab/PlayGround)
[![GitHub](https://img.shields.io/badge/GitHub-Source-181717?logo=github&style=for-the-badge)](https://github.com/jankovictodor6-lab/PlayGround)

- 🎮 [Open the project](https://go.ondev.store/jankovictodor6-lab/PlayGround).
- ✨ [Remix this project](https://go.ondev.store/jankovictodor6-lab/PlayGround?remix=1).
- 💻 [Explore the source](https://github.com/jankovictodor6-lab/PlayGround).
- 🛠️ [Check build runs](https://github.com/jankovictodor6-lab/PlayGround/actions).
- 🐛 [Report an issue](https://github.com/jankovictodor6-lab/PlayGround/issues).
- 👤 [Explore the creator's projects](https://go.ondev.store/jankovictodor6-lab).
- 🌍 [Create with OMGithub](https://go.ondev.store/).
<!-- omgithub:readme:end -->
