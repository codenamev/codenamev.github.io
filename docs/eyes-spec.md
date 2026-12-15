# The observer: working spec

Status: prototype enabled on the main page.

## The idea

A small Minerva owl sits asleep in the corner. Wake it and a pool of light follows the pointer. Its open eyes enable link prefetching, concise summaries and voice-over; it does not operate the page.

Resting on a link does two quiet things:

1. The browser prefetches the destination.
2. The bot offers a short written note about what is there, in Valentino's voice.

Opening the link always takes an intentional click or keyboard action.

## Interaction contract

- **Pointing illuminates.** The light follows the cursor without changing the page.
- **Dwelling explains.** After a 300ms settle and a deliberate dwell, a note appears.
- **Nothing fires.** No bolt strike, auto-scroll, synthetic click, or timed navigation.
- **The visitor decides.** Every note has `Open when ready` and `Not now` actions.
- **The voice-over can be quiet.** `Mute` silences the bot while captions and written explanations remain available.
- **Every page link participates.** Navigation, profiles, ventures, projects, articles and footer links all prefetch and explain under the same dwell contract.
- **Thumbnails are selective.** Only Product and Writing rows show images, shown at the right end of that same row, sized to the row's height in a gutter the row always keeps, so hovering never changes the row's size.

## The note

The note appears near the bot rather than over the link, so it does not masquerade as page content or move the visitor's target. It contains:

- `You stayed here`, a neutral account of why it appeared
- the link's human title
- one succinct, authored explanation
- an explicit link and dismissal

Explanations summarize the destination itself, and all of the language work runs in the visitor's browser, because GitHub Pages only serves static files. Browsers can't read other sites (CORS), so the build reads each linked page once and serves its text as `public/assets/eyes/pages.json`. In the browser, Chrome's built-in Summarizer (on-device Gemini Nano) condenses it. Where that isn't available, or while its model is still downloading, the note uses the page's own description, then the site's authored copy. Nothing about a visitor's attention leaves the page.

## Tone

Link explanations use Valentino's writing voice: direct, compact, a little alive, and specific about what the thing does. The bot retains its pre-recorded voice-over for onboarding and status, with synchronized captions and a persistent mute control. Avoid sales copy, generic AI phrasing, and claims that were not authored or verified.

## Sequence

1. **Asleep.** The bot breathes in the corner.
2. **Wake.** The owl opens its eyes and the observer turns on. No permission or calibration is needed.
3. **Ask to learn.** The first time, the owl asks whether it may learn to read aloud, naming the one-time download (about 115 MB). Nothing downloads before a yes. "Not now" is remembered, and a `Learn to read` control stays available. A remembered yes relearns from the browser's cache on later wakes.
4. **Learning.** The owl's eyes fill with light from the bottom up as the voice downloads, its pupils scan like it's reading, and the caption counts `Learning to read 43%`. The visitor can browse meanwhile. When it's done the owl says so.
5. **Observe.** The light follows the pointer. Links warm gently as a dwell develops.
6. **Explain.** A written note appears, its words lighting as the bot dictates the summary. The page remains still.
7. **Off.** Click the owl, use `Turn off`, or press Escape. The page returns to normal without a sign-off.

## Privacy and accessibility

- There is no camera access, eye tracking or calibration.
- Pointer coordinates and attention history never leave the page.
- Notes use an `aria-live` region but do not steal focus.
- Reduced motion removes decorative animation without changing the interaction.
- The owl is part of the main page; summaries and narration remain off until the visitor wakes it, and no model downloads until the visitor agrees to it.

## Technical boundary

- **Tracking:** pointer movement only, smoothed for the illumination effect.
- **Targeting:** every ordinary anchor is eligible; observer controls and note actions are excluded to prevent self-triggering.
- **Prefetch:** a document prefetch hint is inserted after the pointer settles, for this site's own pages only. Prefetching another site would tell it where the visitor's attention rests before any click.
- **Summary:** Chrome's Summarizer API, on-device, over the build-cached page text (`pages.json`); the page's description or authored copy where it is unavailable. Chrome's model is a multi-gigabyte download, so the owl uses the summarizer only when Chrome already has it and never starts that download. A note is at most two sentences and 28 words.
- **Summary narration:** Kokoro runs in the browser (`kokoro-js` from jsDelivr, pinned, in a module worker) with the voice and speed from `voice.json`, the same voice as the bot's pre-recorded lines. It loads only after the visitor agrees: the model (~92 MB) from Hugging Face and the library (~2 MB) and ONNX runtime (~21 MB) from jsDelivr, then cached by the browser. GitHub Pages can't enable cross-origin isolation, so wasm runs on one thread. Synthesis can be slower than speech, so the owl says a note only once all of it is ready, without pauses between sentences; the note shows breathing dots meanwhile. Brief and speech start while the pointer settles, and a hover always takes priority: it cancels whatever is in progress. While the visitor is idle, the owl prepares notes for links on screen, nearest the pointer first, so most hovers speak right away. It does this one note at a time, only after the visitor chose to learn, and only while the owl is awake and unmuted and the tab is visible. It keeps the last 40 notes. If the voice fails or takes longer than 30 seconds, or the visitor muted it, the words light silently at a reading pace. Device speech synthesis is never used. Word timings are estimated from word length.
- **Previews:** product screenshots and article primary images are discovered during the build, cached locally, and revealed beside their own row on hover, focus or observer dwell.
- **Navigation:** the observer never converts dwell into activation.
