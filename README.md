# Sky Catcher — G0123

Arcade · Medium · Team T174

Catch falling objects while avoiding dangerous ones.

## Play

Open `index.html` in a browser. No build step, no dependencies.

```
# optional local server
python -m http.server 8000
# then visit http://localhost:8000
```

Controls: mouse / touch to move the basket, or `←` `→` (`A` / `D`).
`Space` starts the next wave.

## Rules

- **Ore** `+10`, **Core** `+25`.
- **Rock** and **Bomb** cost one life and reset the combo.
- Every 5 consecutive catches adds a multiplier (up to ×5).
- Survive three waves; each wave falls faster and drops more hazards.
- Three lives. Losing all three ends the run.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Markup, HUD and start/game-over overlay |
| `styles.css` | Layout and theming |
| `game.js` | Game loop, spawning, collisions, rendering |

## Implementation notes

- Single `requestAnimationFrame` loop with delta-time clamping.
- Entities are plain objects in an array; collisions use a basket-top band test.
- Canvas is device-pixel-ratio aware and resizes with the viewport.
