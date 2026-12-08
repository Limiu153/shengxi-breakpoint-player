import test from "node:test";
import assert from "node:assert/strict";

import {
  alignSegmentsToAudio,
  buildEnergyEnvelope,
  detectPauseCandidates,
  estimateSegments,
  findSegmentIndex,
  formatTime,
  getPausePoint,
  looksLikeSrt,
  parseSrt,
  repairBrokenSegmentBreaks,
  splitSentences,
  tokenizeWords,
} from "../src/core.js";

test("splitSentences keeps terminal quotes and filters empty text", () => {
  assert.deepEqual(
    splitSentences(' First one.  “Second one!”  Is there a third? '),
    ["First one.", "“Second one!”", "Is there a third?"],
  );
  assert.deepEqual(splitSentences("  "), []);
});

test("splitSentences does not split decimals or common abbreviations", () => {
  assert.deepEqual(
    splitSentences(
      "The race drew runners from 41 U.S. states. It cost £19.90 in U.K. stores. Dr. Smith agreed.",
    ),
    [
      "The race drew runners from 41 U.S. states.",
      "It cost £19.90 in U.K. stores.",
      "Dr. Smith agreed.",
    ],
  );
});

test("parseSrt converts cue timestamps and splits multiple sentences", () => {
  const srt = `1
00:00:01,000 --> 00:00:05,000
Hello there. How are you?

2
00:00:06,500 --> 00:00:08,000
I am fine.`;

  assert.equal(looksLikeSrt(srt), true);
  const segments = parseSrt(srt);
  assert.equal(segments.length, 3);
  assert.equal(segments[0].start, 1);
  assert.equal(segments[1].end, 5);
  assert.equal(segments[2].start, 6.5);
});

test("repairBrokenSegmentBreaks repairs abbreviations and decimal fragments", () => {
  const repaired = repairBrokenSegmentBreaks([
    {
      text: "The race drew runners from 41 U.",
      start: 0,
      end: 2,
    },
    { text: "S.", start: 2, end: 2.3 },
    { text: "states.", start: 2.4, end: 4 },
    {
      text: "It costs £19.",
      start: 4,
      end: 5,
    },
    { text: "90, please.", start: 5, end: 6 },
  ]);

  assert.deepEqual(
    repaired.map((segment) => segment.text),
    ["The race drew runners from 41 U.S. states.", "It costs £19.90, please."],
  );
  assert.equal(repaired[0].start, 0);
  assert.equal(repaired[0].end, 4);
});

test("looksLikeSrt accepts WebVTT-style timestamps without hours", () => {
  assert.equal(
    looksLikeSrt("00:01.000 --> 00:03.500\nA short subtitle"),
    true,
  );
});

test("estimateSegments creates ordered, contiguous sentence windows", () => {
  const segments = estimateSegments(
    "The train arrived early. We found a quiet seat by the window. Outside, the city was waking up.",
    30,
  );

  assert.equal(segments.length, 3);
  assert.equal(segments[0].start, 0.25);
  assert.equal(segments.at(-1).end, 30);

  for (let index = 1; index < segments.length; index += 1) {
    assert.equal(segments[index].start, segments[index - 1].end);
  }
});

test("findSegmentIndex finds current sentence including exact boundaries", () => {
  const segments = [
    { start: 0, end: 2 },
    { start: 2, end: 5 },
    { start: 5, end: 8 },
  ];
  assert.equal(findSegmentIndex(segments, 0), 0);
  assert.equal(findSegmentIndex(segments, 2), 1);
  assert.equal(findSegmentIndex(segments, 7.9), 2);
  assert.equal(findSegmentIndex(segments, 20), 2);
});

test("getPausePoint accounts for breakpoint density", () => {
  const segments = [
    { start: 0, end: 2 },
    { start: 2, end: 5 },
    { start: 5, end: 8 },
  ];
  assert.deepEqual(getPausePoint(segments, 0, 2), {
    time: 5,
    endIndex: 1,
    hasNext: true,
  });
  assert.deepEqual(getPausePoint(segments, 2, 2), {
    time: 8,
    endIndex: 2,
    hasNext: false,
  });
});

test("tokenizeWords preserves punctuation and spaces", () => {
  const tokens = tokenizeWords("Don't stop — keep going!");
  assert.deepEqual(
    tokens.map((token) => token.text).join(""),
    "Don't stop — keep going!",
  );
  assert.deepEqual(
    tokens.filter((token) => token.clickable).map((token) => token.text),
    ["Don't", "stop", "keep", "going"],
  );
});

test("formatTime pads minutes and seconds", () => {
  assert.equal(formatTime(5), "00:05");
  assert.equal(formatTime(65.9), "01:05");
});

test("energy envelope and pause detection find silence between phrases", () => {
  const sampleRate = 1000;
  const samples = new Float32Array(sampleRate * 3);
  for (let index = 0; index < samples.length; index += 1) {
    const time = index / sampleRate;
    const speech = time < 0.8 || (time > 1.2 && time < 1.8) || time > 2.2;
    samples[index] = speech ? Math.sin(2 * Math.PI * 180 * time) * 0.5 : 0;
  }

  const envelope = buildEnergyEnvelope(samples, sampleRate);
  const pauses = detectPauseCandidates(envelope);
  assert.ok(pauses.length >= 2);
  assert.ok(pauses.some((pause) => Math.abs(pause.time - 1) < 0.15));
  assert.ok(pauses.some((pause) => Math.abs(pause.time - 2) < 0.15));
});

test("audio alignment uses natural pauses for equally weighted sentences", () => {
  const sampleRate = 1000;
  const duration = 3;
  const samples = new Float32Array(sampleRate * duration);
  for (let index = 0; index < samples.length; index += 1) {
    const time = index / sampleRate;
    const speech = time < 0.8 || (time > 1.2 && time < 1.8) || time > 2.2;
    samples[index] = speech ? Math.sin(2 * Math.PI * 160 * time) * 0.45 : 0;
  }

  const result = alignSegmentsToAudio(
    "First sentence here. Second sentence here. Third sentence here.",
    duration,
    samples,
    sampleRate,
  );

  assert.equal(result.method, "audio");
  assert.equal(result.segments.length, 3);
  assert.ok(Math.abs(result.segments[0].end - 1) < 0.18);
  assert.ok(Math.abs(result.segments[1].end - 2) < 0.18);
  assert.ok(result.confidence > 0.5);
});
