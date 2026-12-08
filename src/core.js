const WORD_PATTERN =
  /[A-Za-zÀ-ÖØ-öø-ÿĀ-ž]+(?:['’\-][A-Za-zÀ-ÖØ-öø-ÿĀ-ž]+)*|\d+(?:[.,]\d+)*/g;

export function splitSentences(text) {
  const normalized = String(text ?? "")
    .replace(/\r/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) return [];

  const parts = normalized
    .split(/(?<=[.!?。！？…]["'”’)\]]*)\s+/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  const sentences = [];

  for (const part of parts) {
    if (sentences.length && endsWithNonTerminalAbbreviation(sentences.at(-1))) {
      sentences[sentences.length - 1] += ` ${part}`;
    } else {
      sentences.push(part);
    }
  }

  return sentences;
}

function parseTimestamp(value) {
  const match = value
    .trim()
    .match(/^(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{3})$/);

  if (!match) return null;

  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const milliseconds = Number(match[4]);
  return hours * 3600 + minutes * 60 + seconds + milliseconds / 1000;
}

function parseSrtCue(text) {
  return String(text ?? "")
    .replace(/\r/g, "")
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      const timingLine = lines.findIndex((line) => line.includes("-->"));
      if (timingLine < 0) return null;

      const [rawStart, rawEnd] = lines[timingLine]
        .split("-->")
        .map((part) => part.trim().split(/\s+/)[0]);
      const start = parseTimestamp(rawStart);
      const end = parseTimestamp(rawEnd);
      const cueText = lines
        .slice(timingLine + 1)
        .join(" ")
        .replace(/<[^>]+>/g, "")
        .trim();

      if (start === null || end === null || end <= start || !cueText) {
        return null;
      }

      return { start, end, text: cueText };
    })
    .filter(Boolean);
}

export function looksLikeSrt(text) {
  return /(?:\d{1,2}:)?\d{1,2}:\d{2}[,.]\d{3}\s*-->\s*(?:\d{1,2}:)?\d{1,2}:\d{2}[,.]\d{3}/.test(
    String(text ?? ""),
  );
}

export function parseSrt(text) {
  const cues = parseSrtCue(text);
  const segments = [];

  for (const cue of cues) {
    const sentences = splitSentences(cue.text);
    if (sentences.length === 0) continue;

    const weights = sentences.map(sentenceWeight);
    const totalWeight = weights.reduce((total, weight) => total + weight, 0);
    let cursor = cue.start;

    sentences.forEach((sentence, index) => {
      const isLast = index === sentences.length - 1;
      const end = isLast
        ? cue.end
        : cursor + ((cue.end - cue.start) * weights[index]) / totalWeight;

      segments.push({
        text: sentence,
        start: roundTime(cursor),
        end: roundTime(end),
      });
      cursor = end;
    });
  }

  return segments;
}

export function sentenceWeight(sentence) {
  const words = tokenizeWords(sentence).filter((token) => token.clickable);
  const punctuationPause = /[.!?…][")'”’]*$/.test(sentence.trim()) ? 0.8 : 0;
  const longWordBonus = words.reduce(
    (total, word) => total + Math.max(0, word.text.length - 7) * 0.06,
    0,
  );
  return Math.max(1, words.length + punctuationPause + longWordBonus);
}

export function estimateSegments(text, duration) {
  const sentences = splitSentences(text);
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  if (sentences.length === 0 || safeDuration <= 0) return [];

  const weights = sentences.map(sentenceWeight);
  const totalWeight = weights.reduce((total, weight) => total + weight, 0);
  const leadingMargin = Math.min(0.25, safeDuration * 0.015);
  const trailingMargin = Math.min(0.2, safeDuration * 0.01);
  const availableDuration = Math.max(
    sentences.length * 0.2,
    safeDuration - leadingMargin - trailingMargin,
  );
  let cursor = leadingMargin;

  return sentences.map((sentence, index) => {
    const isLast = index === sentences.length - 1;
    const start = cursor;
    const end = isLast
      ? safeDuration
      : cursor + (availableDuration * weights[index]) / totalWeight;
    cursor = end;
    return {
      text: sentence,
      start: roundTime(start),
      end: roundTime(end),
    };
  });
}

export function normalizeSegments(segments, duration) {
  if (!Array.isArray(segments) || segments.length === 0) return [];

  return segments
    .map((segment) => ({
      text: String(segment.text ?? "").trim(),
      start: Math.max(0, Number(segment.start) || 0),
      end: Math.max(0, Number(segment.end) || 0),
    }))
    .filter((segment) => segment.text && segment.end > segment.start)
    .sort((a, b) => a.start - b.start)
    .map((segment, index, list) => {
      const next = list[index + 1];
      const safeEnd =
        duration > 0 ? Math.min(segment.end, duration) : segment.end;
      return {
        ...segment,
        end: safeEnd,
        pauseAfter: Boolean(next),
      };
    });
}

export function repairBrokenSegmentBreaks(segments) {
  if (!Array.isArray(segments) || segments.length < 2) {
    return Array.isArray(segments) ? segments.map((segment) => ({ ...segment })) : [];
  }

  const repaired = [];
  for (const source of segments) {
    const segment = {
      ...source,
      text: String(source.text ?? "").trim(),
    };
    if (!segment.text) continue;

    const previous = repaired.at(-1);
    if (previous && shouldJoinBrokenSegments(previous.text, segment.text)) {
      previous.text = joinSegmentText(previous.text, segment.text);
      previous.end = Math.max(previous.end, segment.end);
      continue;
    }
    repaired.push(segment);
  }

  return repaired;
}

export function findSegmentIndex(segments, time) {
  if (!segments.length) return -1;
  if (time <= segments[0].start) return 0;

  let low = 0;
  let high = segments.length - 1;

  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const segment = segments[middle];

    if (time < segment.start) {
      high = middle - 1;
    } else if (time >= segment.end && middle < segments.length - 1) {
      low = middle + 1;
    } else {
      return middle;
    }
  }

  return segments.length - 1;
}

export function getPausePoint(segments, startIndex, breakEvery) {
  if (!segments.length) return null;
  const safeStart = Math.max(0, Math.min(startIndex, segments.length - 1));
  const safeBreak = Math.max(1, Math.floor(breakEvery) || 1);
  const endIndex = Math.min(segments.length - 1, safeStart + safeBreak - 1);
  return {
    time: segments[endIndex].end,
    endIndex,
    hasNext: endIndex < segments.length - 1,
  };
}

export function tokenizeWords(sentence) {
  const text = String(sentence ?? "");
  const tokens = [];
  let cursor = 0;

  for (const match of text.matchAll(WORD_PATTERN)) {
    if (match.index > cursor) {
      tokens.push({
        text: text.slice(cursor, match.index),
        clickable: false,
      });
    }
    tokens.push({ text: match[0], clickable: true });
    cursor = match.index + match[0].length;
  }

  if (cursor < text.length) {
    tokens.push({ text: text.slice(cursor), clickable: false });
  }

  return tokens.length
    ? tokens
    : [{ text, clickable: false }];
}

export function formatTime(value) {
  const seconds = Math.max(0, Math.floor(Number(value) || 0));
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function formatDurationLabel(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "未知时长";
  if (seconds < 60) return `${Math.round(seconds)} 秒`;
  return `${Math.floor(seconds / 60)} 分 ${Math.round(seconds % 60)} 秒`;
}

export function buildEnergyEnvelope(samples, sampleRate, frameSeconds = 0.02) {
  if (!samples?.length || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return [];
  }

  const frameSize = Math.max(1, Math.round(sampleRate * frameSeconds));
  const values = [];

  for (let offset = 0; offset < samples.length; offset += frameSize) {
    const end = Math.min(samples.length, offset + frameSize);
    let sumSquares = 0;
    for (let index = offset; index < end; index += 1) {
      const sample = samples[index];
      sumSquares += sample * sample;
    }
    const rms = Math.sqrt(sumSquares / Math.max(1, end - offset));
    values.push({
      time: offset / sampleRate,
      db: 20 * Math.log10(rms + 1e-7),
    });
  }

  const smoothed = values.map((frame, index) => {
    let total = 0;
    let count = 0;
    for (
      let neighbor = Math.max(0, index - 2);
      neighbor <= Math.min(values.length - 1, index + 2);
      neighbor += 1
    ) {
      total += values[neighbor].db;
      count += 1;
    }
    return { ...frame, db: total / count };
  });

  const dbs = smoothed.map((frame) => frame.db);
  const quietLevel = percentile(dbs, 0.2);
  const speechLevel = percentile(dbs, 0.75);
  const dynamicRange = Math.max(5, speechLevel - quietLevel);

  return smoothed.map((frame) => ({
    ...frame,
    quiet: clamp((speechLevel - frame.db) / dynamicRange, 0, 1),
  }));
}

export function detectPauseCandidates(envelope, minimumPauseSeconds = 0.08) {
  if (!envelope?.length) return [];
  const frameSeconds =
    envelope.length > 1 ? envelope[1].time - envelope[0].time : 0.02;
  const minimumFrames = Math.max(
    2,
    Math.round(minimumPauseSeconds / frameSeconds),
  );
  const candidates = [];
  let runStart = null;

  for (let index = 0; index <= envelope.length; index += 1) {
    const isQuiet = index < envelope.length && envelope[index].quiet >= 0.48;
    if (isQuiet && runStart === null) runStart = index;

    if (!isQuiet && runStart !== null) {
      const runEnd = index - 1;
      if (runEnd - runStart + 1 >= minimumFrames) {
        let strongestIndex = runStart;
        let quietTotal = 0;
        for (let cursor = runStart; cursor <= runEnd; cursor += 1) {
          quietTotal += envelope[cursor].quiet;
          if (
            envelope[cursor].quiet > envelope[strongestIndex].quiet
          ) {
            strongestIndex = cursor;
          }
        }
        const midpointIndex = Math.round((runStart + runEnd) / 2);
        candidates.push({
          time: envelope[midpointIndex].time,
          quiet: Math.max(
            envelope[midpointIndex].quiet,
            envelope[strongestIndex].quiet * 0.9,
          ),
          duration: (runEnd - runStart + 1) * frameSeconds,
          detected: true,
        });
      }
      runStart = null;
    }
  }

  return candidates;
}

export function alignSegmentsToAudio(
  text,
  duration,
  samples,
  sampleRate,
) {
  const sentences = splitSentences(text);
  if (
    sentences.length < 2 ||
    !Number.isFinite(duration) ||
    duration <= 0
  ) {
    return {
      segments: estimateSegments(text, duration),
      confidence: 0,
      pauseCount: 0,
      method: "estimated",
    };
  }

  const envelope = buildEnergyEnvelope(samples, sampleRate);
  if (envelope.length < 5) {
    return {
      segments: estimateSegments(text, duration),
      confidence: 0,
      pauseCount: 0,
      method: "estimated",
    };
  }

  const weights = sentences.map(sentenceWeight);
  const totalWeight = weights.reduce((total, weight) => total + weight, 0);
  const expected = [];
  let cumulative = 0;
  for (let index = 0; index < sentences.length - 1; index += 1) {
    cumulative += weights[index];
    expected.push((duration * cumulative) / totalWeight);
  }

  const averageSentenceDuration = duration / sentences.length;
  const searchRadius = clamp(averageSentenceDuration * 0.7, 0.45, 3.5);
  const minimumGap = clamp(averageSentenceDuration * 0.12, 0.08, 0.32);
  const detected = detectPauseCandidates(envelope);
  const candidates = detected.slice();

  expected.forEach((time) => {
    candidates.push({
      time,
      quiet: quietAt(envelope, time),
      duration: 0,
      detected: false,
    });

    let best = null;
    for (const frame of envelope) {
      if (Math.abs(frame.time - time) > searchRadius) continue;
      if (!best || frame.quiet > best.quiet) best = frame;
    }
    if (best) {
      candidates.push({
        time: best.time,
        quiet: best.quiet,
        duration: 0,
        detected: false,
      });
    }
  });

  const uniqueCandidates = dedupeCandidates(candidates, 0.055)
    .filter(
      (candidate) =>
        candidate.time > minimumGap &&
        candidate.time < duration - minimumGap,
    )
    .sort((a, b) => a.time - b.time);

  if (uniqueCandidates.length < sentences.length - 1) {
    return {
      segments: estimateSegments(text, duration),
      confidence: 0,
      pauseCount: detected.length,
      method: "estimated",
    };
  }

  const limitedCandidates = limitCandidates(
    uniqueCandidates,
    expected,
    320,
  );
  const boundaryCount = sentences.length - 1;
  const dp = Array.from({ length: boundaryCount }, () =>
    new Float64Array(limitedCandidates.length).fill(Number.NEGATIVE_INFINITY),
  );
  const previous = Array.from({ length: boundaryCount }, () =>
    new Int32Array(limitedCandidates.length).fill(-1),
  );
  const baseScale = clamp(averageSentenceDuration * 0.82, 1.1, 3.6);

  for (let boundary = 0; boundary < boundaryCount; boundary += 1) {
    const targetsLeft = boundaryCount - boundary - 1;
    for (let current = 0; current < limitedCandidates.length; current += 1) {
      const candidate = limitedCandidates[current];
      if (
        candidate.time < minimumGap ||
        candidate.time > duration - minimumGap * (targetsLeft + 1)
      ) {
        continue;
      }

      const boundaryScore =
        -1.12 *
          Math.abs(candidate.time - expected[boundary]) /
          baseScale +
        1.75 * candidate.quiet;

      if (boundary === 0) {
        if (candidate.time >= minimumGap) {
          const expectedSegment =
            (duration * weights[boundary]) / totalWeight;
          const durationPenalty =
            Math.abs(candidate.time / Math.max(0.1, expectedSegment) - 1) *
            0.11;
          dp[boundary][current] = boundaryScore - durationPenalty;
        }
        continue;
      }

      let bestScore = Number.NEGATIVE_INFINITY;
      let bestPrevious = -1;
      for (let prior = 0; prior < current; prior += 1) {
        if (!Number.isFinite(dp[boundary - 1][prior])) continue;
        const previousTime = limitedCandidates[prior].time;
        if (candidate.time - previousTime < minimumGap) continue;
        const expectedSegment =
          (duration * weights[boundary]) / totalWeight;
        const actualSegment = candidate.time - previousTime;
        const durationPenalty =
          Math.abs(actualSegment / Math.max(0.1, expectedSegment) - 1) * 0.16;
        const score =
          dp[boundary - 1][prior] + boundaryScore - durationPenalty;

        if (score > bestScore) {
          bestScore = score;
          bestPrevious = prior;
        }
      }

      dp[boundary][current] = bestScore;
      previous[boundary][current] = bestPrevious;
    }
  }

  let finalIndex = -1;
  let finalScore = Number.NEGATIVE_INFINITY;
  for (
    let candidateIndex = 0;
    candidateIndex < limitedCandidates.length;
    candidateIndex += 1
  ) {
    const candidate = limitedCandidates[candidateIndex];
    if (candidate.time > duration - minimumGap) continue;
    const expectedFinal =
      duration - (duration * weights.at(-1)) / totalWeight;
    const finalPenalty =
      Math.abs(candidate.time - expectedFinal) / baseScale;
    const score = dp[boundaryCount - 1][candidateIndex] - finalPenalty * 0.8;
    if (score > finalScore) {
      finalScore = score;
      finalIndex = candidateIndex;
    }
  }

  const picked = [];
  let cursor = finalIndex;
  for (let boundary = boundaryCount - 1; boundary >= 0; boundary -= 1) {
    if (cursor < 0) break;
    picked.unshift(limitedCandidates[cursor]);
    cursor = previous[boundary][cursor];
  }

  if (picked.length !== boundaryCount) {
    return {
      segments: estimateSegments(text, duration),
      confidence: 0,
      pauseCount: detected.length,
      method: "estimated",
    };
  }

  const averageDeviation =
    picked.reduce(
      (total, candidate, index) =>
        total + Math.abs(candidate.time - expected[index]),
      0,
    ) / picked.length;
  const averageQuiet =
    picked.reduce((total, candidate) => total + candidate.quiet, 0) /
    picked.length;
  const confidence = clamp(
    averageQuiet * 0.72 +
      (1 - clamp(averageDeviation / (baseScale * 1.45), 0, 1)) * 0.28,
    0,
    1,
  );

  const boundaries = [0, ...picked.map((candidate) => candidate.time), duration];
  const segments = sentences.map((sentence, index) => ({
    text: sentence,
    start: roundTime(boundaries[index]),
    end: roundTime(boundaries[index + 1]),
    aligned: picked[index - 1]?.detected || picked[index]?.detected || false,
  }));

  return {
    segments,
    confidence,
    pauseCount: picked.filter((candidate) => candidate.detected).length,
    method: "audio",
  };
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function createId(prefix = "lesson") {
  if (globalThis.crypto?.randomUUID) {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function roundTime(value) {
  return Math.round(value * 1000) / 1000;
}

function endsWithNonTerminalAbbreviation(value) {
  return (
    /\b(?:Mr|Mrs|Ms|Dr|Prof|St|Jr|Sr|vs|etc|No)\.$/i.test(value) ||
    /(?:\b[A-Za-z]\.){2,}$/.test(value) ||
    /\b[A-Z]\.$/.test(value)
  );
}

function percentile(values, ratio) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = clamp(
    Math.round((sorted.length - 1) * ratio),
    0,
    sorted.length - 1,
  );
  return sorted[index];
}

function quietAt(envelope, time) {
  if (!envelope.length) return 0;
  let nearest = envelope[0];
  for (const frame of envelope) {
    if (Math.abs(frame.time - time) < Math.abs(nearest.time - time)) {
      nearest = frame;
    }
  }
  return nearest.quiet;
}

function dedupeCandidates(candidates, minimumDifference) {
  const sorted = [...candidates].sort((a, b) => a.time - b.time);
  const result = [];
  for (const candidate of sorted) {
    const last = result.at(-1);
    if (!last || candidate.time - last.time > minimumDifference) {
      result.push(candidate);
    } else if (candidate.quiet > last.quiet) {
      result[result.length - 1] = candidate;
    }
  }
  return result;
}

function limitCandidates(candidates, expected, limit) {
  if (candidates.length <= limit) return candidates;
  const required = new Set();
  for (const time of expected) {
    let nearestIndex = 0;
    let nearestDifference = Number.POSITIVE_INFINITY;
    candidates.forEach((candidate, index) => {
      const difference = Math.abs(candidate.time - time);
      if (difference < nearestDifference) {
        nearestDifference = difference;
        nearestIndex = index;
      }
    });
    required.add(nearestIndex);
  }

  const ranked = candidates
    .map((candidate, index) => ({
      candidate,
      index,
      score:
        candidate.quiet -
        Math.min(
          ...expected.map(
            (time) => Math.abs(candidate.time - time),
          ),
        ) /
          40,
    }))
    .sort((a, b) => b.score - a.score);
  const keep = new Set(required);
  for (const entry of ranked) {
    if (keep.size >= limit) break;
    keep.add(entry.index);
  }
  return candidates.filter((_, index) => keep.has(index));
}

function shouldJoinBrokenSegments(leftText, rightText) {
  const left = leftText.trim();
  const right = rightText.trim();

  if (/\b[A-Z]\.$/.test(left) && /^[A-Za-z]\.(?:\s|$)/.test(right)) {
    return true;
  }
  if (
    (/\b(?:[A-Za-z]\.){2,}$/.test(left) || /\b[A-Z]\.$/.test(left)) &&
    /^[a-z]/.test(right)
  ) {
    return true;
  }
  if (
    (/\b(?:[A-Za-z]\.){2,}$/.test(left) || /\b[A-Z]\.$/.test(left)) &&
    /^[,;:.!?]/.test(right)
  ) {
    return true;
  }
  if (/\d\.$/.test(left) && /^\d/.test(right)) {
    return true;
  }
  if (/-$/.test(left) && /^\d/.test(right)) {
    return true;
  }
  if (
    /\b(?:Mr|Mrs|Ms|Dr|Prof|St|Jr|Sr|vs|etc|No)\.$/i.test(left) &&
    /^[A-Za-z0-9]/.test(right)
  ) {
    return true;
  }
  return false;
}

function joinSegmentText(left, right) {
  return (
    /^[,;:.!?]/.test(right) ||
    /-$/.test(left) ||
    (/\b[A-Z]\.$/.test(left) && /^[A-Za-z]\./.test(right)) ||
    (/\d\.$/.test(left) && /^\d/.test(right))
  )
    ? `${left}${right}`
    : `${left} ${right}`;
}
