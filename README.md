# face-simulator

A real-time 3D face simulator running in the browser with [three.js](https://threejs.org/).
It shows a procedurally sculpted, middle-aged Caucasian man with a short, groomed
beard, a swept haircut and a collared button-up shirt. You can open and close his mouth from a small control panel and turn his
head with the arrow keys.

No models or image assets are loaded. The head, eyes, ears, teeth, hair and beard
are all generated in code when the page starts, which takes a few seconds.

## Run it

The page uses ES modules, so it has to be served over HTTP instead of opened as a file:

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

Any static file server works. three.js is vendored in `vendor/three`, so it needs no
install step and no network access.

## Controls

| Control | What it does |
| --- | --- |
| **Open** / **Close** (top-right panel) | Animate the mouth open or closed |
| **Speed** slider | How fast the mouth moves (0.2× – 4×) |
| **Loop open / close** | Keep opening and closing the mouth |
| Arrow keys ← → | Turn the head left / right |
| Arrow keys ↑ ↓ | Tilt the head up / down |
| `R` | Put the head back to facing forward |
| Mouse wheel | Zoom |

He also blinks and makes small eye movements on his own.

## How it works

| File | Contents |
| --- | --- |
| `src/head.js` | Head surface `r(θ, y)`: base skull profiles plus anatomical features (nose, brows, cheekbones, lips, nasolabial folds, wrinkles). It builds the skin mesh and its jaw-open morph target, along with skin colour, cavity shading and hair/beard masks. |
| `src/eyes.js` | Eyeballs with a painted iris and a refractive cornea. Eyelid shells blend into the skin and carry a blink morph target. Also builds the eyelashes. |
| `src/ear.js` | Ears with helix, antihelix, concha, tragus and lobe relief |
| `src/mouth.js` | Mouth cavity, teeth, gums and tongue. The lower jaw parts follow the jaw morph. |
| `src/hair.js`, `src/strands.js` | Strand-based scalp hair, beard, moustache and eyebrows. The strands are grown across the skin surface and drawn as thin ribbons. |
| `src/textures.js` | Pore normal map and iris texture. The skin material fakes subsurface scattering with wrap lighting. |
| `src/body.js` | Shoulders and a collared oxford shirt with placket and buttons |
| `src/main.js` | Scene, lighting, skeleton (the neck twists smoothly), UI and animation loop |
