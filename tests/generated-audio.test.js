import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import { alignSegmentsToAudio } from "../src/core.js";

const audioPath = new URL("../assets/audio/night-train.wav", import.meta.url);

test(
  "generated lesson audio is aligned at natural sentence pauses",
  { skip: !existsSync(audioPath) },
  () => {
    const { samples, sampleRate, duration } = readPcmWave(audioPath);
    const transcript = [
      "The last train left the station at eleven forty.",
      "I found an empty carriage at the very end.",
      "Across from me, an old man was reading a letter.",
      "He smiled when he noticed that I was watching.",
      "Some journeys are better without a destination, he said.",
      "For once, I decided not to check the time.",
    ].join(" ");

    const result = alignSegmentsToAudio(
      transcript,
      duration,
      samples,
      sampleRate,
    );

    assert.equal(result.method, "audio");
    assert.equal(result.segments.length, 6);
    assert.ok(result.confidence > 0.55);

    const expectedBoundaries = [5.28, 10.37, 16.68, 22.13, 28.77];
    const actualBoundaries = result.segments
      .slice(0, -1)
      .map((segment) => segment.end);

    actualBoundaries.forEach((actual, index) => {
      assert.ok(
        Math.abs(actual - expectedBoundaries[index]) < 0.9,
        `Boundary ${index + 1} was ${actual.toFixed(2)}, expected near ${expectedBoundaries[index]}`,
      );
    });
  },
);

function readPcmWave(path) {
  const buffer = readFileSync(path);
  const channels = buffer.readUInt16LE(22);
  const sampleRate = buffer.readUInt32LE(24);
  const bitsPerSample = buffer.readUInt16LE(34);
  const dataOffset = buffer.indexOf(Buffer.from("data"), 12, "ascii");
  const dataSize = buffer.readUInt32LE(dataOffset + 4);

  assert.equal(channels, 1);
  assert.equal(bitsPerSample, 16);

  const sampleCount = dataSize / 2;
  const samples = new Float32Array(sampleCount);
  for (let index = 0; index < sampleCount; index += 1) {
    samples[index] = buffer.readInt16LE(dataOffset + 8 + index * 2) / 32768;
  }

  return {
    samples,
    sampleRate,
    duration: sampleCount / sampleRate,
  };
}
