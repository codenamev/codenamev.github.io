# The observer: working spec

Status: prototype at `/?eyes`.

## The idea

A small codenamev bot sits asleep in the corner. Wake it and a pool of light follows the visitor's attention. It observes; it does not operate the page. Gaze never clicks, navigates, expands, or scrolls.

Resting on a link does two quiet things:

1. The browser prefetches the destination.
2. The bot offers a short written note about what is there, in Valentino's voice.

Opening the link always takes an intentional click or keyboard action.

## Interaction contract

- **Looking illuminates.** The light follows gaze without changing the page.
- **Dwelling explains.** After a 300ms settle and a deliberate dwell, a note appears.
- **Nothing fires.** No bolt strike, auto-scroll, synthetic click, or timed navigation.
- **The visitor decides.** Every note has `Open when ready` and `Not now` actions.
- **The voice-over can be quiet.** `Mute` silences the bot while captions and written explanations remain available.
- **Pointer fallback is equivalent.** It demonstrates the same behavior without a camera.

## The note

The note appears near the bot rather than over the link, so it does not masquerade as page content or move the visitor's target. It contains:

- `You stayed here`, a neutral account of why it appeared
- the link's human title
- one succinct, authored explanation
- an explicit link and dismissal

The first prototype derives explanations from the site's existing summaries. This is intentional: codenamev.com is static, external pages cannot reliably be read from the browser because of CORS, and gaze should not leak a trail of URLs to a remote summarizer. A later build step may fetch and cache missing descriptions before deployment.

## Tone

Link explanations use Valentino's writing voice: direct, compact, a little alive, and specific about what the thing does. The bot retains its pre-recorded voice-over for onboarding and status, with synchronized captions and a persistent mute control. Avoid sales copy, generic AI phrasing, and claims that were not authored or verified.

## Sequence

1. **Asleep.** The bot breathes in the corner.
2. **Wake.** It asks: “Want to see what holds your attention? I only look. I never record.”
3. **Consent.** The visitor explicitly chooses camera or pointer.
4. **Calibrate.** With a camera, the visitor follows the light around the bolt.
5. **Observe.** The light follows attention. Links warm gently as a dwell develops.
6. **Explain.** A written note appears, its words lighting as the bot dictates the summary. The page remains still.
7. **Off.** Click the bot, use `Turn off`, press Escape, or close the eyes for two seconds. Camera tracks stop immediately.

## Privacy and accessibility

- MediaPipe Face Landmarker and gaze mapping run locally in the browser.
- No frames, gaze coordinates, or attention history leave the device.
- Only fitted calibration numbers are stored, and only for 30 minutes.
- Camera use is preceded by an in-page choice; pointer mode needs no permission.
- Notes use an `aria-live` region but do not steal focus.
- Reduced motion removes decorative animation without changing the interaction.
- The normal site loads none of this unless `?eyes` is present.

## Technical boundary

- **Tracking:** self-hosted MediaPipe Face Landmarker.
- **Mapping:** ridge regression from facial features to viewport coordinates along the guided calibration path.
- **Stability:** an adaptive One Euro filter smooths resting gaze while remaining responsive to larger movements.
- **Targeting:** links use a generous attention radius and brief loss-of-target grace period; the observer does not claim pixel precision from a webcam.
- **Prefetch:** a document prefetch hint is inserted after gaze settles.
- **Summary:** existing authored page copy, selected from the link's nearest content record.
- **Summary narration:** device speech synthesis reads dynamic descriptions while the same words are highlighted; mute stops narration without hiding the text.
- **Previews:** product screenshots and article primary images are discovered during the build, cached locally, and revealed on hover, focus or gaze.
- **Navigation:** ordinary anchors only. Gaze is never converted into activation.
