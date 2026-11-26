# Face Performance 3D

Import **FacePerformance3D.json** and add **FacePlayer** to a rigged 3D character. Face Performance
Studio authors the facial timelines; this extension plays them against a sound channel or a manual
timestamp. It also supplies gameplay/background emotions, blinking, gaze, and authored head cues.

## MPFB expressions — 1.6.1

All **33 expressions and 207 weights** from the former ExternalEmote3D pack are bundled in the
extension. They are available immediately through **Set gameplay emotion** and **Set background
emotion**, without another extension or resource load. Their names start with `mpfb-` to preserve
the Studio's existing emotions, for example:

- `mpfb-anger`, `mpfb-fear`, `mpfb-disgust`, `mpfb-surprise`, `mpfb-sadness`
- `mpfb-happy`, `mpfb-happy-teeth`, `mpfb-smile-soft`, `mpfb-smile-open`
- `mpfb-smirk-left`, `mpfb-wink-right`, `mpfb-brow-furrow`, `mpfb-jaw-drop`

Set **Mouth influence** to **1** to include an expression's mouth shapes. Speech keeps control of
vowel opening and lip contacts while a line is playing. Append `-flipped` to mirror any expression,
such as `mpfb-smirk-left-flipped`. The model must contain the corresponding facial morphs.

[mpfb-emotions.json](mpfb-emotions.json) contains the same expressions as a reusable
`FacePerformance3D.Emotions` library. Add it as a JSON resource and use **Load emotion library**
when a separate resource is useful; this load is optional on 1.6.1 because the pack is built in.

## Dialogue playback

Export a performance from Face Performance Studio. Add the performance JSON, voice recording,
and matching character GLB as resources. Play the voice on a sound channel and call **Play dialogue
face performance on sound channel** with the same channel. Pausing or seeking the voice changes the
face clock. For a synchronized body clip, set its animation time from **FacePlayer.CurrentTime**.

ExternalEmote3D is retired. Its MPFB pack is preserved here, but its legacy
`ExternalEmote3D.FacePerformance` files and direct Rhubarb/morph actions need migration before
removing an installed copy from an older project. Do not attach both facial drivers to one character.

## Source and validation

The canonical runtime and evaluator live in the standalone **Face Performance Studio** project.
There, `node tools/sync-face-runtime.mjs` builds the MPFB library and embeds it in the extension.
`node tools/test-mpfb-expressions.mjs` checks every preserved weight, prefixed MPFB rig names,
mirroring, existing emotions, speech contacts, and audio pause/seek/resume.

Refresh these catalog artifacts after building the Studio's extension:

```powershell
node Animation/FacePerformance3D/sync-from-studio.mjs "path/to/Face Performance Studio"
```
