import { writeFile } from "node:fs/promises";

const port = Number(process.argv[2]) || 9226;
const audioPath = process.argv[3] || "/assets/audio/cet4-2026-06-2.mp3";
const transcriptPath =
  process.argv[4] || "/.tmp/cet4-import/2026-06-2-cet4.txt";
const outputPath =
  process.argv[5] || ".tmp/cet4-import/2026-06-2-alignment.json";

const pages = await fetch(`http://localhost:${port}/json/list`).then((response) =>
  response.json(),
);
const page = pages.find(
  (entry) => entry.type === "page" && entry.url.startsWith("http://localhost"),
);
if (!page) throw new Error("No local app page was found.");

const socket = new WebSocket(page.webSocketDebuggerUrl);
let requestId = 0;
const pending = new Map();

socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (!message.id || !pending.has(message.id)) return;
  const { resolve, reject } = pending.get(message.id);
  pending.delete(message.id);
  if (message.error) reject(new Error(message.error.message));
  else resolve(message.result);
});

await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", reject, { once: true });
});

function send(method, params = {}) {
  const id = ++requestId;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
  });
}

await send("Runtime.enable");
const evaluation = await send("Runtime.evaluate", {
  expression: `(async () => {
    const transcriptUrl = ${JSON.stringify(transcriptPath)} + "?v=" + Date.now();
    const rawTranscript = await fetch(transcriptUrl).then((response) => {
      if (!response.ok) throw new Error("Transcript request failed: " + response.status);
      return response.text();
    });
    const transcript = rawTranscript
      .replace(/^\\s*\\d+\\s+/gm, "")
      .replace(/\\s+/g, " ")
      .trim();
    const response = await fetch(${JSON.stringify(audioPath)});
    if (!response.ok) throw new Error("Audio request failed: " + response.status);
    const audioBytes = await response.arrayBuffer();
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    const context = new AudioContextClass();
    const audioBuffer = await context.decodeAudioData(audioBytes);
    const core = await import("/src/core.js?alignment=" + Date.now());
    const result = core.alignSegmentsToAudio(
      transcript,
      audioBuffer.duration,
      audioBuffer.getChannelData(0),
      audioBuffer.sampleRate
    );
    await context.close();
    return {
      duration: audioBuffer.duration,
      characterCount: transcript.length,
      confidence: result.confidence,
      pauseCount: result.pauseCount,
      method: result.method,
      segments: result.segments
    };
  })()`,
  awaitPromise: true,
  returnByValue: true,
  timeout: 180000,
});

if (evaluation.exceptionDetails) {
  throw new Error(
    evaluation.exceptionDetails.exception?.description ||
      evaluation.exceptionDetails.text,
  );
}

const result = evaluation.result.value;
await writeFile(
  new URL(`../${outputPath}`, import.meta.url),
  JSON.stringify(result, null, 2),
  "utf8",
);
console.log(
  JSON.stringify({
    duration: result.duration,
    characterCount: result.characterCount,
    segments: result.segments.length,
    confidence: result.confidence,
    pauseCount: result.pauseCount,
    method: result.method,
    first: result.segments[0],
    last: result.segments.at(-1),
  }),
);
socket.close();
