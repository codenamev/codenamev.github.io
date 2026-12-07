# Turn on the eyes: draft spec

Status: agreed in principle. Next: pick a mascot (lab/mascot.html), then a prototype that only appears at /?eyes. A party trick for now; accessibility may come later.

## What it is

A small codenamev mascot sits in the bottom-right corner with its eyes closed. Clicking it opens its eyes, turns on webcam gaze tracking, and lets the visitor browse the whole page by looking: a pool of light follows their gaze, links open when they look at them long enough (dwell), and the page scrolls when they look toward an edge.

## Sequence

1. **Asleep.** The bot sits in the corner with its eyes shut and breathes slowly. Hovering makes it stir.
2. **Click.** A burst of sparks comes off its antenna, and it speaks while the words light up in a caption: "Want to browse with your eyes? I only look. I never record." Then the browser asks for camera permission.
3. **Lights out.** The page goes dark again, the same dark as before the bolt strikes.
4. **Follow the light.** A small, hot point of light traces the shape of the bolt across the screen, and the bot says "Follow the light." This is smooth-pursuit calibration and takes about 10 seconds.
5. **Eyes open.** The point grows into a full pool of light, and the visitor can now browse by looking.
6. **Off.** Click the bot, press Esc, or close your eyes for two seconds. The bot closes its eyes, the camera turns off immediately, and the lights come back on.

## Focal point

- A soft pool of light over the dark page, about 220px across on desktop.
- It snaps toward the nearest link or card, because webcam gaze is only accurate to about a thumb's width.
- Gaze is smoothed with a One Euro filter so the light glides without lag or jitter.

## Dwell: the charge, not a spinner

Looking at a link builds charge, like static before a strike:

- The pool of light tightens like an iris closing, and turns from white to bolt yellow.
- A thin arc crackles around its rim and gets busier as the charge builds.
- At about 0.9s a small bolt strikes the link, with a flash and a few sparks, and the link opens.
- Looking away before then lets the charge drain off and the light relax again. Nothing is shown at partial progress except the light itself.

## Scrolling

Prior art:
- Kumar and Winograd's gaze-enhanced scrolling at Stanford (UIST 2007): people read in the middle third of the screen, so "eye-in-the-middle" auto-scroll keeps their gaze there at their reading pace.
- A Microsoft study from 2015 found the same preferred reading regions.
- No one has solved it for noisy webcam gaze. Commercial eye control usually falls back to dwelling on a scroll button.

Proposal:

- **Edge zones.** Scroll zones cover the top and bottom 18% of the screen. Gaze enters a zone at the 82% line and leaves it at the 75% line, so jitter near the boundary can't flicker scrolling on and off.
- **Speed.** Scrolling starts slowly and speeds up the longer gaze stays in a zone, with an ease-in curve up to a set maximum.
- **Decay.** When gaze returns to the middle, the speed falls off exponentially, with a half-life of about 250ms, instead of stopping dead.
- **Reading creep.** If gaze sweeps line by line and drifts downward, the page creeps gently, as in eye-in-the-middle.
- **Affordance.** The edge glows faintly, like a waterline, when scrolling is available. The glow brightens as speed rises.
- **Pauses.** No scrolling during calibration or while the bot is talking.

## Mascot

- A small black head with a bolt-shaped antenna, in the site's palette: bolt yellow, deep yellow, black and ash.
- Closed eyes are two lowered lids. Open eyes glow yellow.
- Its pupils follow where the visitor is looking (shared attention). When a dwell starts, it glances back at the visitor, as if asking "this one?"
- Sparks come off the antenna when the eyes open and with each dwell strike.

## Voice and caption

- Voice is pre-recorded clips, not the browser's voice, so the bot sounds the same everywhere. The clips can be generated with a local TTS model and stored as small audio files, with word timings for the caption. Playback starts only after the click.
- Captions are not a white comic bubble. The bot's eyes cast a cone of light onto the page, and the words light up in that cone as they're spoken, synced to the word timings.
- A mute toggle sits on the bot.

## Hero reactions

| Gaze | Response |
| --- | --- |
| Looking at the water | It ripples where you look, with a wake that trails your gaze |
| Dwelling on the bolt | It strikes again |
| Looking at the sky | Glints appear near your gaze |
| Looking at "Stoll" | The neon buzzes brighter |
| Looking away from the screen | The light dims and the bot's eyes half close, waiting |

## Technology

- **Tracking.** MediaPipe Face Landmarker (tasks-vision, Apache 2.0) provides the iris landmarks, head pose and eye-closure blendshapes.
- **Gaze mapping.** A ridge regression maps those features to screen coordinates, fitted from the calibration samples.
- **Loading.** Everything is fetched only on the first click and self-hosted under /assets/eyes/, about 4–6 MB. The normal page stays exactly as it is.
- **Privacy.** All processing happens in the browser, and no frames or coordinates ever leave the device.
- **Fallback.** With no camera, a denied permission or an error, the bot's eyes follow the pointer instead, and it says why.
- **Mobile.** Try the front camera first, then decide whether to keep it.
- **Reduced motion.** Under prefers-reduced-motion, no sparks or strikes. The light still follows gaze, and dwell completes with a simple brightening.

## Decisions since the first draft

- **Voice:** Kokoro `am_michael`, as pre-recorded clips. The lines are in `src/eyes-lines.json`, and `tools/voice.py` rebuilds them; a ` | ` in a line adds a pause.
- **Asking for the camera:** ask before the browser does. The bot offers "Use my camera" and "Use my pointer instead", and the browser prompt only appears after the first is clicked.
  - **While the browser asks,** the page dims and the light shines where the prompt appears: top left in Chrome, Edge and Firefox, top center in Safari, mid-screen on phones. The bot looks there and says "Choose Allow."
  - **If the prompt is dismissed,** the choices come back.
  - **If the camera is blocked,** the bot explains how to allow it from the address bar, and offers "I allowed it, try again" or the pointer.
- **Links:** charging only starts after the gaze has settled for 300ms, then takes 1.5s with the camera (1.6s with the pointer). Links open in a new tab and the eyes doze: camera off, lights on.
  - **If the browser blocks the new tab** (no click asked for it), the bot offers the link as a button to click.
- **Edges:** they only scroll and never click. A link in the edge zone scrolls toward the middle, and the dwell starts once it gets there.
- **Coming back:**
  - **Remembering:** the calibration's fitted numbers, never video, are kept on the device for 30 minutes.
  - **Dozing:** while a calibration is fresh, the dozing bot's antenna glows and pulses to say it's ready.
  - **Returning to the tab:** the bot peeks with sleepy eyes and silently shows "Click me to pick up where you left off."
  - **One click:** no prompt and no "follow the light". The bot says "Welcome back. Look at me." The light rests on the bot, and that glance corrects any drift in the calibration.
