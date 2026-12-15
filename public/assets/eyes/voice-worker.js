// The observer's voice, in the visitor's browser: Kokoro (kokoro-js) speaks link summaries in the same
// voice and speed as the bot's pre-recorded lines. Runs in a worker so the light never stutters.
// Nothing downloads until the page sends "learn", which it does only after the visitor says yes.
// The model comes from Hugging Face (~92 MB at q8) and the ONNX runtime from jsDelivr (~21 MB),
// once; the browser caches both.

// Pinned: to update, bump the version (https://www.npmjs.com/package/kokoro-js).
import { KokoroTTS } from "https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js";

const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
let tts = null;

// Progress arrives per file, and the small config files finish before the model reports its size,
// so measure against the model's known size (q8, ~92 MB) until the real totals are larger.
const EXPECTED_BYTES = 92_000_000;
const files = new Map();
function progress(event) {
  if (event.status !== "progress" && event.status !== "done") return;
  const known = files.get(event.file) || { loaded: 0, total: 0 };
  files.set(event.file, {
    loaded: event.status === "done" ? known.total || event.loaded || 0 : event.loaded || 0,
    total: event.total || known.total,
  });
  let loaded = 0, total = 0;
  files.forEach((file) => { loaded += file.loaded; total += file.total; });
  postMessage({ type: "progress", value: Math.min(1, loaded / Math.max(total, EXPECTED_BYTES)) });
}

function load(voice, speed) {
  tts ||= KokoroTTS.from_pretrained(MODEL, { dtype: "q8", device: "wasm", progress_callback: progress })
    // The first sentence fetches the voice and warms the runtime, so the first real note is quick.
    .then(async (model) => { await model.generate("Ready.", { voice, speed }); return model; })
    .catch((error) => { tts = null; throw error; }); // a failed download can be retried
  return tts;
}

// Speaks a sentence at a time, so the page can start playing the first while the rest synthesize
// (without cross-origin isolation, which GitHub Pages can't enable, wasm runs on one thread).
// A note the visitor has moved on from is cancelled between sentences.
const cancelled = new Set();
const sentences = (text) => text.split(/(?<=[.!?…])\s+/).map((part) => part.trim()).filter(Boolean);

onmessage = async ({ data: { type, id, text, voice, speed } }) => {
  if (type === "cancel") return cancelled.add(id);
  if (type === "uncancel") return cancelled.delete(id);
  try {
    if (type === "learn") {
      await load(voice, speed);
      return postMessage({ type: "learned" });
    }
    if (!tts) throw new Error("not learned");
    const model = await tts;
    for (const sentence of sentences(text)) {
      if (cancelled.delete(id)) throw new Error("cancelled");
      const audio = await model.generate(sentence, { voice, speed });
      postMessage({ type: "chunk", id, text: sentence, samples: audio.audio, rate: audio.sampling_rate }, [audio.audio.buffer]);
    }
    postMessage({ type: "spoken", id });
  } catch (error) {
    cancelled.delete(id);
    postMessage({ type: type === "learn" ? "learned" : "spoken", id, error: String(error) });
  }
};
