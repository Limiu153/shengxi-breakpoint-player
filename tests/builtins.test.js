import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { demoLessons } from "../src/demo.js";

test("library contains built-in 2025 and 2026 CET-4 listening lessons", () => {
  const lesson2025 = demoLessons.find(
    (lesson) => lesson.id === "cet4-2025-12-1",
  );
  const lesson2026 = demoLessons.find(
    (lesson) => lesson.id === "cet4-2026-06-2",
  );

  assert.ok(lesson2025, "2025 CET-4 lesson is missing");
  assert.ok(lesson2026, "2026 CET-4 lesson is missing");
  assert.equal(lesson2025.category, "四级真题");
  assert.equal(lesson2026.category, "四级真题");
  assert.ok(lesson2025.segments.length > 100);
  assert.ok(lesson2026.segments.length > 100);
  assert.ok(lesson2025.sourceUrl.startsWith("https://"));
  assert.ok(lesson2026.sourceUrl.startsWith("https://"));
  assert.match(
    lesson2026.segments.map((segment) => segment.text).join(" "),
    /Question 25\.\s+What did previous research reveal/,
  );
  assert.match(
    lesson2025.segments.map((segment) => segment.text).join(" "),
    /Question 25, what did Lucinda May/,
  );
});

test("CET-4 timelines are ordered and audio files exist", () => {
  const lessons = demoLessons.filter((lesson) =>
    lesson.id.startsWith("cet4-"),
  );

  for (const lesson of lessons) {
    for (let index = 0; index < lesson.segments.length; index += 1) {
      const segment = lesson.segments[index];
      assert.ok(segment.text.length > 0);
      assert.ok(segment.start >= 0);
      assert.ok(segment.end > segment.start);
      if (index > 0) {
        assert.ok(segment.start >= lesson.segments[index - 1].end);
      }
    }
    const audioPath = new URL(`../${lesson.audioUrl}`, import.meta.url);
    assert.equal(existsSync(audioPath), true, `${lesson.audioUrl} is missing`);
  }
});
