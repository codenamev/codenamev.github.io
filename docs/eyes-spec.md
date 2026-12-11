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
- **Thumbnails are selective.** Only Product and Writing rows show images, aligned in a rail directly to the left of that row.

## The note

The note appears near the bot rather than over the link, so it does not masquerade as page content or move the visitor's target. It contains:

- `You stayed here`, a neutral account of why it appeared
- the link's human title
- one succinct, authored explanation
- an explicit link and dismissal

The prototype derives explanations from the site's authored summaries and build-cached destination metadata. This is intentional: codenamev.com is static, so URLs are prepared during the GitHub Pages build rather than sending a visitor's hover trail to a remote service.

## Tone

Link explanations use Valentino's writing voice: direct, compact, a little alive, and specific about what the thing does. The bot retains its pre-recorded voice-over for onboarding and status, with synchronized captions and a persistent mute control. Avoid sales copy, generic AI phrasing, and claims that were not authored or verified.

## Sequence

1. **Asleep.** The bot breathes in the corner.
2. **Wake.** The owl opens its eyes and the observer turns on. No permission or calibration is needed.
3. **Observe.** The light follows the pointer. Links warm gently as a dwell develops.
4. **Explain.** A written note appears, its words lighting as the bot dictates the summary. The page remains still.
5. **Off.** Click the owl, use `Turn off`, or press Escape. The page returns to normal without a sign-off.

## Privacy and accessibility

- There is no camera access, eye tracking or calibration.
- Pointer coordinates and attention history never leave the page.
- Notes use an `aria-live` region but do not steal focus.
- Reduced motion removes decorative animation without changing the interaction.
- The owl is part of the main page; summaries and narration remain off until the visitor wakes it.

## Technical boundary

- **Tracking:** pointer movement only, smoothed for the illumination effect.
- **Targeting:** every ordinary anchor is eligible; observer controls and note actions are excluded to prevent self-triggering.
- **Prefetch:** a document prefetch hint is inserted after the pointer settles.
- **Summary:** existing authored page copy, selected from the link's nearest content record.
- **Summary narration:** device speech synthesis reads dynamic descriptions while the same words are highlighted; mute stops narration without hiding the text.
- **Previews:** product screenshots and article primary images are discovered during the build, cached locally, and revealed beside their own row on hover, focus or observer dwell.
- **Navigation:** the observer never converts dwell into activation.
