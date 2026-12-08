import {
  alignSegmentsToAudio,
  clamp,
  createId,
  estimateSegments,
  findSegmentIndex,
  formatDurationLabel,
  formatTime,
  getPausePoint,
  looksLikeSrt,
  normalizeSegments,
  parseSrt,
  repairBrokenSegmentBreaks,
  splitSentences,
  tokenizeWords,
} from "./core.js";
import { demoLessons } from "./demo.js";

const STORAGE_KEY = "shengxi:preferences:v1";
const DB_NAME = "shengxi-listening";
const DB_VERSION = 1;
const STORE_NAME = "lessons";
const BREAK_STEPS = [1, 2, 3, 5];
const SPEED_STEPS = [0.75, 0.9, 1, 1.25, 1.5];
const GOAL_MINUTES = 20;

const elements = {
  audio: document.querySelector("#audio"),
  views: [...document.querySelectorAll(".view")],
  playerView: document.querySelector("#playerView"),
  libraryView: document.querySelector("#libraryView"),
  progressView: document.querySelector("#progressView"),
  pageEyebrow: document.querySelector("#pageEyebrow"),
  pageTitle: document.querySelector("#pageTitle"),
  lessonEpisode: document.querySelector("#lessonEpisode"),
  lessonTitle: document.querySelector("#lessonTitle"),
  alignmentButton: document.querySelector("#alignmentButton"),
  alignmentLabel: document.querySelector("#alignmentLabel"),
  coverArt: document.querySelector("#coverArt"),
  coverLevel: document.querySelector("#coverLevel"),
  coverNumber: document.querySelector("#coverNumber"),
  coverTitle: document.querySelector("#coverTitle"),
  lessonCategory: document.querySelector("#lessonCategory"),
  lessonLevel: document.querySelector("#lessonLevel"),
  listenTitle: document.querySelector("#listenTitle"),
  lessonSubtitle: document.querySelector("#lessonSubtitle"),
  waveform: document.querySelector("#waveform"),
  progressRange: document.querySelector("#progressRange"),
  currentTime: document.querySelector("#currentTime"),
  durationTime: document.querySelector("#durationTime"),
  currentSentenceText: document.querySelector("#currentSentenceText"),
  breakSummary: document.querySelector("#breakSummary"),
  breakState: document.querySelector("#breakState"),
  sentenceCount: document.querySelector("#sentenceCount"),
  builtinCount: document.querySelector("#builtinCount"),
  transcriptList: document.querySelector("#transcriptList"),
  transcriptScroll: document.querySelector("#transcriptScroll"),
  lessonGrid: document.querySelector("#lessonGrid"),
  dockSentence: document.querySelector("#dockSentence"),
  dockState: document.querySelector("#dockState"),
  dockProgress: document.querySelector("#dockProgress"),
  goalRing: document.querySelector("#goalRing"),
  goalMinutes: document.querySelector("#goalMinutes"),
  progressToday: document.querySelector("#progressToday"),
  progressLessons: document.querySelector("#progressLessons"),
  weekChart: document.querySelector("#weekChart"),
  historyList: document.querySelector("#historyList"),
  importDialog: document.querySelector("#importDialog"),
  importForm: document.querySelector("#importForm"),
  audioFileInput: document.querySelector("#audioFileInput"),
  audioFileName: document.querySelector("#audioFileName"),
  fileDrop: document.querySelector("#fileDrop"),
  lessonNameInput: document.querySelector("#lessonNameInput"),
  transcriptInput: document.querySelector("#transcriptInput"),
  srtFileInput: document.querySelector("#srtFileInput"),
  alignmentNote: document.querySelector("#alignmentNote"),
  saveLessonButton: document.querySelector("#saveLessonButton"),
  calibrateDialog: document.querySelector("#calibrateDialog"),
  calibrateSentenceIndex: document.querySelector("#calibrateSentenceIndex"),
  calibrateSentenceText: document.querySelector("#calibrateSentenceText"),
  calibrateCurrentTime: document.querySelector("#calibrateCurrentTime"),
  calibrateCount: document.querySelector("#calibrateCount"),
  calibrateSkipButton: document.querySelector("#calibrateSkipButton"),
  calibrateMarkButton: document.querySelector("#calibrateMarkButton"),
  saveCalibrationButton: document.querySelector("#saveCalibrationButton"),
  optionsDialog: document.querySelector("#optionsDialog"),
  deleteLessonOption: document.querySelector("#deleteLessonOption"),
  toast: document.querySelector("#toast"),
  toastText: document.querySelector("#toastText"),
  installBtn: document.querySelector("#installBtn"),
};

const defaultPreferences = {
  currentLessonId: demoLessons[0].id,
  breakEvery: 1,
  speed: 1,
  repeatGroup: false,
  positions: {},
  timelines: {},
  study: { date: localDateKey(), seconds: 0 },
};

const state = {
  lessons: [],
  userLessons: [],
  currentLessonId: defaultPreferences.currentLessonId,
  currentSegmentIndex: 0,
  breakEvery: defaultPreferences.breakEvery,
  speed: defaultPreferences.speed,
  repeatGroup: false,
  pauseAt: null,
  pauseGroupStart: null,
  pauseGroupEnd: null,
  breakPausedAt: null,
  studySeconds: 0,
  view: "player",
  preferences: structuredCloneSafe(defaultPreferences),
  calibration: null,
  waveformBars: [],
  lastStudyTick: null,
  lastPositionSave: 0,
  toastTimer: null,
  deferredInstallPrompt: null,
  objectUrls: new Map(),
};

let dbPromise = null;
let activeFile = null;
let loadingLessonToken = 0;
let playbackMonitorFrame = null;

elements.audio.playbackRate = state.speed;
bindEvents();
initialize();

async function initialize() {
  hydratePreferences();
  applyStoredTimelines();

  const initialWantedLessonId = state.preferences.currentLessonId;
  state.lessons = [...demoLessons];
  const preferredDemo =
    state.lessons.find(
      (lesson) => lesson.id === state.preferences.currentLessonId,
    ) ?? demoLessons[0];
  state.currentLessonId = preferredDemo.id;
  renderAllLessons();
  renderWeekChart();
  renderGoal();
  await loadLesson(state.currentLessonId, { restorePosition: true });
  setView("player", { scroll: false });

  try {
    const saved = await getAllLessons();
    state.userLessons = saved.map(hydrateUserLesson);
    await repairPersistedLessons(state.userLessons);
  } catch (error) {
    console.warn("IndexedDB is unavailable.", error);
  }

  state.lessons = [...demoLessons, ...state.userLessons];
  const storedLesson = state.lessons.find(
    (lesson) => lesson.id === initialWantedLessonId,
  );
  renderAllLessons();

  if (storedLesson && storedLesson.id !== state.currentLessonId) {
    await loadLesson(storedLesson.id, { restorePosition: true });
  }

  const parameters = new URLSearchParams(location.search);
  const shortcutView = parameters.get("view");
  if (["player", "library", "progress"].includes(shortcutView)) {
    setView(shortcutView, { scroll: false });
  }
  if (parameters.get("action") === "import") {
    window.setTimeout(openImportDialog, 120);
  }

  registerServiceWorker();
}

function bindEvents() {
  document.addEventListener("click", handleDocumentClick);

  elements.audio.addEventListener("loadedmetadata", handleMetadata);
  elements.audio.addEventListener("timeupdate", handleTimeUpdate);
  elements.audio.addEventListener("play", handlePlay);
  elements.audio.addEventListener("pause", handlePause);
  elements.audio.addEventListener("ended", handleEnded);
  elements.audio.addEventListener("error", () => {
    if (elements.audio.error) showToast("音频加载失败，请重新选择文件");
  });

  elements.progressRange.addEventListener("input", handleProgressInput);
  elements.transcriptList.addEventListener("click", handleTranscriptClick);
  elements.audioFileInput.addEventListener("change", handleAudioFileSelection);
  elements.srtFileInput.addEventListener("change", handleSrtSelection);
  elements.importForm.addEventListener("submit", handleImportSubmit);
  elements.calibrateMarkButton.addEventListener("click", markCalibrationBoundary);
  elements.calibrateSkipButton.addEventListener("click", skipCalibrationSentence);
  elements.saveCalibrationButton.addEventListener("click", saveCalibration);
  elements.alignmentButton.addEventListener(
    "click",
    openCalibrationFromPlayer,
  );
  elements.deleteLessonOption.addEventListener("click", deleteCurrentLesson);

  document.querySelector("#moreButton").addEventListener("click", () => {
    const lesson = getCurrentLesson();
    elements.deleteLessonOption.hidden = !lesson?.isUser;
    openDialog(elements.optionsDialog);
  });
  document.querySelector("#calibrateOption").addEventListener("click", () => {
    closeDialog(elements.optionsDialog);
    openCalibration();
  });

  document.querySelectorAll(".sheet-dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) closeDialog(dialog);
    });
    dialog.addEventListener("close", () => {
      if (!document.querySelector("dialog[open]")) {
        document.body.classList.remove("has-dialog");
      }
      if (dialog === elements.calibrateDialog) state.calibration = null;
    });
  });

  elements.fileDrop.addEventListener("dragover", (event) => {
    event.preventDefault();
    elements.fileDrop.classList.add("is-dragging");
  });
  elements.fileDrop.addEventListener("dragleave", () => {
    elements.fileDrop.classList.remove("is-dragging");
  });
  elements.fileDrop.addEventListener("drop", (event) => {
    event.preventDefault();
    elements.fileDrop.classList.remove("is-dragging");
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    elements.audioFileInput.files = transfer.files;
    elements.audioFileInput.dispatchEvent(new Event("change"));
  });

  document.addEventListener("keydown", handleKeyboard);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      flushStudyTime();
      persistPreferences();
    }
  });
  window.addEventListener("beforeunload", () => {
    flushStudyTime();
    persistPreferences(true);
  });
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    state.deferredInstallPrompt = event;
    elements.installBtn.hidden = false;
  });
  window.addEventListener("appinstalled", () => {
    elements.installBtn.hidden = true;
    state.deferredInstallPrompt = null;
    showToast("声隙已安装到设备");
  });
}

function handleDocumentClick(event) {
  const viewTarget = event.target.closest("[data-view-link]");
  if (viewTarget) {
    setView(viewTarget.dataset.viewLink);
    return;
  }

  if (event.target.closest(".import-trigger")) {
    openImportDialog();
    return;
  }

  const closeButton = event.target.closest("[data-close-dialog]");
  if (closeButton) {
    closeDialog(closeButton.closest("dialog"));
    return;
  }

  const actionTarget = event.target.closest("[data-action]");
  if (actionTarget) {
    handlePlayerAction(actionTarget.dataset.action);
    return;
  }

  const lessonCard = event.target.closest("[data-open-lesson]");
  if (lessonCard) {
    openLesson(lessonCard.dataset.openLesson);
    return;
  }

  if (event.target.closest("#installBtn")) {
    installApp();
  }
}

function handlePlayerAction(action) {
  switch (action) {
    case "toggle-play":
      togglePlayback();
      break;
    case "previous-sentence":
      moveSentence(-1);
      break;
    case "next-sentence":
      moveSentence(1);
      break;
    case "restart-sentence":
      restartCurrentSentence();
      break;
    case "break-minus":
      adjustBreakEvery(-1);
      break;
    case "break-plus":
      adjustBreakEvery(1);
      break;
    case "cycle-break":
      cycleBreakEvery();
      break;
    case "cycle-speed":
      cycleSpeed();
      break;
    case "toggle-repeat":
      toggleRepeat();
      break;
    default:
      break;
  }
}

function handleKeyboard(event) {
  const tagName = event.target.tagName?.toLowerCase();
  const isEditing = ["input", "textarea", "button"].includes(tagName);
  const dialogOpen = Boolean(document.querySelector("dialog[open]"));
  if (isEditing || dialogOpen || event.metaKey || event.ctrlKey || event.altKey) {
    return;
  }

  if (event.code === "Space") {
    event.preventDefault();
    togglePlayback();
  } else if (event.code === "ArrowLeft") {
    event.preventDefault();
    moveSentence(-1);
  } else if (event.code === "ArrowRight") {
    event.preventDefault();
    moveSentence(1);
  }
}

function setView(viewName, options = {}) {
  const safeView = ["player", "library", "progress"].includes(viewName)
    ? viewName
    : "player";

  if (state.view === "player" && safeView !== "player" && !elements.audio.paused) {
    elements.audio.pause();
  }

  state.view = safeView;
  document.body.dataset.view = safeView;
  elements.views.forEach((view) => {
    view.hidden = view.id !== `${safeView}View`;
  });

  const labels = {
    player: ["NOW LISTENING", "逐句精听"],
    library: ["YOUR COLLECTION", "精听素材"],
    progress: ["LISTENING JOURNAL", "学习记录"],
  };
  [elements.pageEyebrow.textContent, elements.pageTitle.textContent] =
    labels[safeView];

  document.querySelectorAll(".rail-link").forEach((link) => {
    link.classList.toggle(
      "is-active",
      link.dataset.viewLink === safeView,
    );
  });
  document.querySelectorAll(".mobile-tabbar button").forEach((link) => {
    link.classList.toggle(
      "is-active",
      link.dataset.viewLink === safeView,
    );
  });

  if (safeView === "library") renderLibrary();
  if (safeView === "progress") renderProgress();
  if (options.scroll !== false) {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}

async function openLesson(lessonId) {
  await loadLesson(lessonId, { restorePosition: true });
  setView("player");
}

async function loadLesson(lessonId, options = {}) {
  const lesson = state.lessons.find((item) => item.id === lessonId);
  if (!lesson) return;

  const token = ++loadingLessonToken;
  elements.audio.pause();
  elements.audio.src = lesson.audioUrl;
  elements.audio.playbackRate = state.speed;
  state.currentLessonId = lesson.id;
  state.currentSegmentIndex = 0;
  state.breakPausedAt = null;
  state.pauseAt = null;
  state.pauseGroupStart = null;
  state.pauseGroupEnd = null;
  state.preferences.currentLessonId = lesson.id;
  state.preferences.positions[lesson.id] ??= {
    currentTime: 0,
    progress: 0,
    updatedAt: 0,
  };

  renderPlayer(lesson);
  renderLibrary();
  persistPreferences();

  if (options.restorePosition) {
    const stored = state.preferences.positions[lesson.id];
    if (
      stored?.currentTime > 0 &&
      stored.currentTime < lesson.duration - 0.5
    ) {
      elements.audio.currentTime = stored.currentTime;
      state.currentSegmentIndex = findSegmentIndex(
        lesson.segments,
        stored.currentTime,
      );
      updateActiveSegment(state.currentSegmentIndex, { scroll: false });
    }
  }

  elements.audio.load();
  if (token !== loadingLessonToken) return;
}

function handleMetadata() {
  const lesson = getCurrentLesson();
  if (!lesson) return;

  const actualDuration = elements.audio.duration;
  if (Number.isFinite(actualDuration) && actualDuration > 0) {
    lesson.duration = actualDuration;
  }

  const stored = state.preferences.positions[lesson.id];
  if (
    stored?.currentTime > 0 &&
    stored.currentTime < lesson.duration - 0.3 &&
    elements.audio.currentTime < 0.1
  ) {
    elements.audio.currentTime = stored.currentTime;
  }

  state.currentSegmentIndex = findSegmentIndex(
    lesson.segments,
    elements.audio.currentTime,
  );
  updateActiveSegment(state.currentSegmentIndex, { scroll: false });
  updateProgressUI();
}

async function togglePlayback() {
  const lesson = getCurrentLesson();
  if (!lesson?.segments.length) return;

  if (!elements.audio.paused) {
    elements.audio.pause();
    flushStudyTime();
    return;
  }

  if (
    Number.isFinite(elements.audio.duration) &&
    elements.audio.currentTime >= elements.audio.duration - 0.08
  ) {
    seekToSegment(0, { force: true });
  }

  if (state.breakPausedAt !== null) {
    if (state.repeatGroup && state.pauseGroupStart !== null) {
      seekToSegment(state.pauseGroupStart, { clearBreakState: true });
      scheduleBreakpoint(state.pauseGroupStart);
    } else {
      const nextIndex = state.breakPausedAt + 1;
      if (nextIndex >= lesson.segments.length) {
        showToast("已经听完全文，可以选择任意句子重听");
        return;
      }
      seekToSegment(nextIndex, { clearBreakState: true });
      scheduleBreakpoint(nextIndex);
    }
  } else {
    const currentIndex = findSegmentIndex(
      lesson.segments,
      elements.audio.currentTime,
    );
    scheduleBreakpoint(currentIndex);
  }

  try {
    await elements.audio.play();
  } catch (error) {
    console.warn("Audio playback was blocked.", error);
    showToast("请再点一次播放按钮开始播放");
  }
}

function scheduleBreakpoint(startIndex) {
  const lesson = getCurrentLesson();
  if (!lesson) return;
  const pause = getPausePoint(
    lesson.segments,
    startIndex,
    state.breakEvery,
  );
  if (!pause) return;

  state.pauseGroupStart = startIndex;
  state.pauseGroupEnd = pause.endIndex;
  state.pauseAt = pause.time;
}

function handlePlay() {
  document.body.classList.add("is-playing");
  state.lastStudyTick = performance.now();
  updatePlayButtonLabels();
  startPlaybackMonitor();
}

function handlePause() {
  document.body.classList.remove("is-playing");
  stopPlaybackMonitor();
  flushStudyTime();
  updatePlayButtonLabels();
}

function startPlaybackMonitor() {
  stopPlaybackMonitor();
  const monitor = () => {
    if (elements.audio.paused) {
      playbackMonitorFrame = null;
      return;
    }
    if (
      state.pauseAt !== null &&
      elements.audio.currentTime >= state.pauseAt - 0.024
    ) {
      completeBreakpoint();
      return;
    }
    playbackMonitorFrame = requestAnimationFrame(monitor);
  };
  playbackMonitorFrame = requestAnimationFrame(monitor);
}

function stopPlaybackMonitor() {
  if (playbackMonitorFrame !== null) {
    cancelAnimationFrame(playbackMonitorFrame);
    playbackMonitorFrame = null;
  }
}

function handleTimeUpdate() {
  const lesson = getCurrentLesson();
  if (!lesson) return;

  if (
    !elements.audio.paused &&
    state.pauseAt !== null &&
    elements.audio.currentTime >= state.pauseAt - 0.045
  ) {
    completeBreakpoint();
  } else if (state.breakPausedAt === null) {
    const index = findSegmentIndex(
      lesson.segments,
      elements.audio.currentTime,
    );
    if (index !== state.currentSegmentIndex) {
      updateActiveSegment(index);
    }
  }

  updateProgressUI();
  updateStudyTime();
}

function completeBreakpoint() {
  if (!elements.audio.paused) elements.audio.pause();
  const pauseTime = state.pauseAt;
  state.breakPausedAt = state.pauseGroupEnd;
  state.pauseAt = null;

  if (Number.isFinite(pauseTime)) {
    elements.audio.currentTime = pauseTime;
  }
  updateActiveSegment(state.breakPausedAt, { scroll: true });
  updateProgressUI();
  updateBreakState();
  showToast(
    state.repeatGroup
      ? `本组 ${state.breakEvery} 句已听完，将循环重听`
      : `本组 ${state.breakEvery} 句已听完，休息一下`,
  );
}

function handleEnded() {
  document.body.classList.remove("is-playing");
  state.breakPausedAt = state.currentSegmentIndex;
  state.pauseAt = null;
  updatePlayButtonLabels();
  updateBreakState();
  flushStudyTime();

  const lesson = getCurrentLesson();
  if (lesson) {
    state.preferences.positions[lesson.id] = {
      currentTime: Math.max(0, elements.audio.duration - 0.1),
      progress: 1,
      updatedAt: Date.now(),
    };
    persistPreferences();
  }
}

function moveSentence(direction) {
  const lesson = getCurrentLesson();
  if (!lesson?.segments.length) return;
  const current =
    state.breakPausedAt ?? findSegmentIndex(
      lesson.segments,
      elements.audio.currentTime,
    );
  const next = clamp(current + direction, 0, lesson.segments.length - 1);
  seekToSegment(next);
  announceSentence(next);
}

function restartCurrentSentence() {
  const lesson = getCurrentLesson();
  if (!lesson) return;
  const index = findSegmentIndex(
    lesson.segments,
    elements.audio.currentTime,
  );
  seekToSegment(index, { force: true });
  showToast(`回到第 ${index + 1} 句开头`);
}

function seekToSegment(index, options = {}) {
  const lesson = getCurrentLesson();
  const segment = lesson?.segments[index];
  if (!segment) return;

  elements.audio.currentTime = segment.start + 0.002;

  if (options.clearBreakState !== false) {
    state.breakPausedAt = null;
  }
  state.pauseAt = null;
  state.pauseGroupStart = index;
  state.pauseGroupEnd = Math.min(
    lesson.segments.length - 1,
    index + state.breakEvery - 1,
  );
  updateActiveSegment(index, { scroll: index !== state.currentSegmentIndex });
  updateProgressUI();

  if (!elements.audio.paused) {
    scheduleBreakpoint(index);
  }
}

function handleProgressInput() {
  const lesson = getCurrentLesson();
  if (!lesson) return;
  const duration =
    Number.isFinite(elements.audio.duration) && elements.audio.duration > 0
      ? elements.audio.duration
      : lesson.duration;
  const target = (Number(elements.progressRange.value) / 1000) * duration;

  state.breakPausedAt = null;
  state.pauseAt = null;
  elements.audio.currentTime = target;

  const index = findSegmentIndex(lesson.segments, target);
  state.pauseGroupStart = index;
  state.pauseGroupEnd = Math.min(
    lesson.segments.length - 1,
    index + state.breakEvery - 1,
  );
  updateActiveSegment(index, { scroll: false });
  updateProgressUI();
  if (!elements.audio.paused) scheduleBreakpoint(index);
}

function adjustBreakEvery(direction) {
  const currentPosition = BREAK_STEPS.indexOf(state.breakEvery);
  const nextIndex = clamp(
    (currentPosition < 0 ? 0 : currentPosition) + direction,
    0,
    BREAK_STEPS.length - 1,
  );
  setBreakEvery(BREAK_STEPS[nextIndex]);
}

function cycleBreakEvery() {
  const position = BREAK_STEPS.indexOf(state.breakEvery);
  setBreakEvery(BREAK_STEPS[(position + 1) % BREAK_STEPS.length]);
}

function setBreakEvery(value) {
  state.breakEvery = value;
  state.preferences.breakEvery = value;
  state.breakPausedAt = null;
  state.pauseAt = null;

  const lesson = getCurrentLesson();
  if (lesson) {
    const index = findSegmentIndex(
      lesson.segments,
      elements.audio.currentTime,
    );
    state.pauseGroupStart = index;
    state.pauseGroupEnd = Math.min(
      lesson.segments.length - 1,
      index + state.breakEvery - 1,
    );
    if (!elements.audio.paused) scheduleBreakpoint(index);
    updateActiveSegment(index, { scroll: false });
  }
  updateBreakState();
  persistPreferences();
  showToast(`已调整为每 ${value} 句暂停`);
}

function cycleSpeed() {
  const position = SPEED_STEPS.indexOf(state.speed);
  state.speed = SPEED_STEPS[(position + 1) % SPEED_STEPS.length];
  state.preferences.speed = state.speed;
  elements.audio.playbackRate = state.speed;
  updateSpeedUI();
  persistPreferences();
  showToast(`播放速度 ${state.speed.toFixed(2).replace(/0$/, "")}×`);
}

function toggleRepeat() {
  state.repeatGroup = !state.repeatGroup;
  state.preferences.repeatGroup = state.repeatGroup;
  document
    .querySelector('[data-action="toggle-repeat"]')
    ?.classList.toggle("is-active", state.repeatGroup);
  updateBreakState();
  persistPreferences();
  showToast(state.repeatGroup ? "已开启循环本组" : "已关闭循环本组");
}

function updatePlayButtonLabels() {
  const isPlaying = !elements.audio.paused;
  document.querySelectorAll('[data-action="toggle-play"]').forEach((button) => {
    button.setAttribute("aria-label", isPlaying ? "暂停" : "播放");
  });
}

function handleTranscriptClick(event) {
  const word = event.target.closest(".word-token");
  if (!word) return;
  const row = word.closest("[data-sentence-index]");
  const index = Number(row?.dataset.sentenceIndex);
  if (!Number.isInteger(index)) return;

  seekToSegment(index, { force: true });
  word.classList.add("is-flashed");
  window.setTimeout(() => word.classList.remove("is-flashed"), 900);
  announceSentence(index);
}

function announceSentence(index) {
  const segment = getCurrentLesson()?.segments[index];
  if (!segment) return;
  showToast(`第 ${index + 1} 句 · ${formatTime(segment.start)}`);
}

function renderPlayer(lesson) {
  elements.lessonEpisode.textContent = `EP. ${lesson.episode ?? "—"}`;
  elements.lessonTitle.textContent = lesson.title;
  elements.coverArt.dataset.theme = lesson.theme ?? "citrus";
  elements.coverLevel.textContent = `${lesson.level ?? "—"} · ${lesson.accent ?? "EN"}`;
  elements.coverNumber.textContent = lesson.episode ?? "—";
  elements.coverTitle.innerHTML = formatCoverTitle(lesson.title);
  elements.lessonCategory.textContent = lesson.category ?? "我的素材";
  elements.lessonLevel.textContent = `${lesson.level ?? "—"} · ${accentLabel(
    lesson.accent,
  )}`;
  elements.listenTitle.textContent = lesson.title;
  elements.lessonSubtitle.textContent =
    lesson.subtitle ?? formatDurationLabel(lesson.duration);
  elements.sentenceCount.textContent = `${lesson.segments.length} 句`;
  elements.durationTime.textContent = formatTime(lesson.duration);
  elements.currentTime.textContent = "00:00";
  elements.progressRange.value = "0";

  renderWaveform(lesson);
  renderTranscript(lesson);
  renderAlignmentStatus(lesson);
  document
    .querySelector('[data-action="toggle-repeat"]')
    ?.classList.toggle("is-active", state.repeatGroup);
  updateActiveSegment(
    findSegmentIndex(lesson.segments, elements.audio.currentTime || 0),
    { scroll: false },
  );
  updateSpeedUI();
  updateBreakState();
}

function renderWaveform(lesson) {
  const barCount = window.innerWidth < 521 ? 54 : 72;
  let seed = hashString(lesson.title) || 1;
  const bars = [];
  for (let index = 0; index < barCount; index += 1) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const random = (seed / 0xffffffff) * 2 - 1;
    const shape =
      0.78 +
      Math.sin(index * 0.63) * 0.15 +
      Math.sin(index * 0.17 + 1.2) * 0.12;
    const height = clamp(7 + shape * 22 + random * 11, 5, 42);
    bars.push(height);
  }
  elements.waveform.innerHTML = bars
    .map(
      (height) =>
        `<span class="waveform-bar" style="--bar-height:${height.toFixed(1)}px"></span>`,
    )
    .join("");
  state.waveformBars = [...elements.waveform.children];
}

function renderTranscript(lesson) {
  elements.transcriptList.innerHTML = lesson.segments
    .map((segment, index) => {
      const tokens = tokenizeWords(segment.text)
        .map((token) => {
          if (!token.clickable) {
            return `<span class="token-gap">${escapeHtml(token.text)}</span>`;
          }
          return `<button class="word-token" type="button" data-word="${escapeAttribute(
            token.text,
          )}">${escapeHtml(token.text)}</button>`;
        })
        .join("");

      return `
        <article class="sentence-row" data-sentence-index="${index}">
          <span class="sentence-index">${String(index + 1).padStart(2, "0")}</span>
          <div class="sentence-content">
            <div class="sentence-text">${tokens}</div>
            <div class="sentence-meta">
              <span class="sentence-time">
                <svg><use href="#i-clock"></use></svg>
                ${formatTime(segment.start)} — ${formatTime(segment.end)}
              </span>
              <span class="sentence-audio-label">
                <span class="sentence-pulse"><i></i><i></i><i></i></span>
                正在精听
              </span>
            </div>
          </div>
        </article>
      `;
    })
    .join("");

  updateActiveSegment(0, { scroll: false, forceRender: true });
}

function updateActiveSegment(index, options = {}) {
  const lesson = getCurrentLesson();
  if (!lesson?.segments[index]) return;
  const previousIndex = state.currentSegmentIndex;
  state.currentSegmentIndex = index;
  const previousRow = elements.transcriptList.querySelector(
    `[data-sentence-index="${previousIndex}"]`,
  );
  const rows = elements.transcriptList.querySelectorAll(".sentence-row");

  rows.forEach((row, rowIndex) => {
    row.classList.toggle("is-active", rowIndex === index);
    row.classList.toggle("is-past", rowIndex < index);
    if (rowIndex === index) {
      row.setAttribute("aria-current", "true");
    } else {
      row.removeAttribute("aria-current");
    }
  });

  const segment = lesson.segments[index];
  elements.currentSentenceText.textContent = segment.text;
  elements.currentSentenceText.parentElement.querySelector(
    ".now-line-index",
  ).textContent = String(index + 1).padStart(2, "0");
  elements.dockSentence.textContent = `第 ${index + 1} / ${lesson.segments.length} 句`;
  updateBreakState();

  if (options.scroll && (window.innerWidth > 840 || state.breakPausedAt !== null)) {
    const activeRow = rows[index];
    if (activeRow && window.innerWidth > 840) {
      const targetTop =
        activeRow.offsetTop -
        elements.transcriptScroll.clientHeight / 2 +
        activeRow.clientHeight / 2;
      elements.transcriptScroll.scrollTo({
        top: Math.max(0, targetTop),
        behavior: "smooth",
      });
    }
  }
}

function updateBreakState() {
  const lesson = getCurrentLesson();
  document.querySelectorAll(".break-value").forEach((node) => {
    node.textContent = String(state.breakEvery);
  });
  elements.breakSummary.textContent = `每 ${state.breakEvery} 句暂停`;

  if (!lesson) return;
  const current =
    state.breakPausedAt ??
    state.currentSegmentIndex;
  const groupStart =
    state.pauseGroupStart ?? Math.min(current, lesson.segments.length - 1);
  const groupEnd = Math.min(
    lesson.segments.length - 1,
    groupStart + state.breakEvery - 1,
  );
  const remaining = Math.max(0, groupEnd - current + 1);
  const hasPaused = state.breakPausedAt !== null && elements.audio.paused;

  elements.breakState.innerHTML = hasPaused
    ? `
      <span class="break-state-icon"><svg><use href="#i-pause"></use></svg></span>
      <span>
        <strong>本组完成</strong>
        <small>${state.repeatGroup ? "循环本组" : "播放继续下一组"}</small>
      </span>
    `
    : `
      <span class="break-state-icon"><svg><use href="#i-pause"></use></svg></span>
      <span>
        <strong>句尾自动暂停</strong>
        <small>本组剩余 ${remaining} 句</small>
      </span>
    `;

  elements.dockState.textContent = hasPaused
    ? state.repeatGroup
      ? "本组完成 · 将循环"
      : "本组完成 · 继续播放"
    : "句尾自动暂停";
}

function updateSpeedUI() {
  const label = state.speed.toFixed(2).replace(/0$/, "");
  document.querySelectorAll(".speed-value").forEach((node) => {
    node.textContent = `${label}×`;
  });
}

function updateProgressUI() {
  const lesson = getCurrentLesson();
  if (!lesson) return;
  const duration =
    Number.isFinite(elements.audio.duration) && elements.audio.duration > 0
      ? elements.audio.duration
      : lesson.duration;
  const current = clamp(elements.audio.currentTime || 0, 0, duration || 0);
  const ratio = duration > 0 ? current / duration : 0;

  elements.currentTime.textContent = formatTime(current);
  elements.durationTime.textContent = formatTime(duration);
  elements.progressRange.value = String(Math.round(ratio * 1000));
  elements.dockProgress.style.width = `${ratio * 100}%`;

  const activeBar = Math.round(ratio * Math.max(0, state.waveformBars.length - 1));
  state.waveformBars.forEach((bar, index) => {
    bar.classList.toggle("is-played", index < activeBar);
    bar.classList.toggle("is-current", index === activeBar);
  });

  if (elements.calibrateDialog.open) {
    elements.calibrateCurrentTime.textContent = formatTime(current);
  }

  const now = Date.now();
  if (now - state.lastPositionSave > 2400) {
    state.preferences.positions[lesson.id] = {
      currentTime: current,
      progress: duration > 0 ? ratio : 0,
      updatedAt: now,
    };
    state.lastPositionSave = now;
    persistPreferences();
  }
}

function renderAlignmentStatus(lesson) {
  const alignment = lesson.alignment ?? {
    method: "estimated",
    confidence: 0.2,
  };
  elements.alignmentButton.classList.remove("is-low", "is-manual");

  if (alignment.method === "timed") {
    elements.alignmentLabel.textContent = "时间轴精确同步";
  } else if (alignment.method === "manual") {
    elements.alignmentLabel.textContent = "句子边界已手动校准";
    elements.alignmentButton.classList.add("is-manual");
  } else if (
    alignment.method === "audio" &&
    alignment.confidence >= 0.62
  ) {
    elements.alignmentLabel.textContent = "自然停顿对齐 · 较准确";
  } else if (alignment.method === "audio") {
    elements.alignmentLabel.textContent = "自然停顿对齐 · 建议校准";
    elements.alignmentButton.classList.add("is-low");
  } else {
    elements.alignmentLabel.textContent = "按句长估算 · 建议校准";
    elements.alignmentButton.classList.add("is-low");
  }
  elements.alignmentButton.title = `${elements.alignmentLabel.textContent}。点击校准。`;
}

function renderAllLessons() {
  renderLibrary();
  renderProgress();
  elements.progressLessons.textContent = String(state.lessons.length);
}

function renderLibrary() {
  const currentId = state.currentLessonId;
  elements.builtinCount.textContent = `${demoLessons.length} 段内置 · 随时离线播放`;
  elements.lessonGrid.innerHTML = state.lessons
    .map((lesson) => {
      const position = state.preferences.positions[lesson.id];
      const progress = clamp((position?.progress ?? 0) * 100, 0, 100);
      const theme = lesson.theme ?? themeForId(lesson.id);
      return `
        <article class="lesson-card ${lesson.id === currentId ? "is-current" : ""}"
          data-open-lesson="${escapeAttribute(lesson.id)}" tabindex="0" role="button"
          aria-label="打开 ${escapeAttribute(lesson.title)}">
          ${lesson.id === currentId ? '<span class="lesson-current-label">正在听</span>' : ""}
          <div class="lesson-cover" data-theme="${theme}">
            <div class="lesson-cover-top">
              <span>FIELD NOTES</span>
              <span>${escapeHtml(lesson.level ?? "—")} · ${escapeHtml(lesson.accent ?? "EN")}</span>
            </div>
            <span class="lesson-cover-disc"></span>
            <strong>${formatCoverTitle(lesson.title)}</strong>
          </div>
          <div class="lesson-info">
            <div class="lesson-tags">
              <span>${escapeHtml(lesson.category ?? "我的素材")}</span>
              <span>${escapeHtml(lesson.level ?? "自定义")}</span>
              <span>${formatDurationLabel(lesson.duration)}</span>
            </div>
            <h4>${escapeHtml(lesson.title)}</h4>
            <p>${escapeHtml(lesson.subtitle ?? `${lesson.segments.length} 句 · 本地素材`)}</p>
            <div class="lesson-progress" style="--progress:${progress.toFixed(1)}%">
              <span></span>
            </div>
          </div>
        </article>
      `;
    })
    .join("");

  elements.lessonGrid.querySelectorAll("[data-open-lesson]").forEach((card) => {
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openLesson(card.dataset.openLesson);
      }
    });
  });
}

function renderProgress() {
  const todayMinutes = Math.floor(state.studySeconds / 60);
  elements.progressToday.textContent = String(todayMinutes);
  elements.progressLessons.textContent = String(state.lessons.length);
  renderWeekChart();

  const recent = [...state.lessons]
    .map((lesson) => ({
      lesson,
      updatedAt: state.preferences.positions[lesson.id]?.updatedAt ?? 0,
      progress: state.preferences.positions[lesson.id]?.progress ?? 0,
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 4);

  elements.historyList.innerHTML = recent
    .map(
      ({ lesson, progress }) => `
        <div class="history-list-row">
          <span class="history-number">${escapeHtml(lesson.episode ?? "•")}</span>
          <span>
            <strong>${escapeHtml(lesson.title)}</strong>
            <small>${lesson.category ?? "我的素材"} · 完成 ${Math.round(progress * 100)}%</small>
          </span>
          <button type="button" data-open-lesson="${escapeAttribute(lesson.id)}" aria-label="继续 ${escapeAttribute(lesson.title)}">
            <svg><use href="#i-play"></use></svg>
          </button>
        </div>
      `,
    )
    .join("");
}

function renderWeekChart() {
  if (!elements.weekChart) return;
  const labels = ["一", "二", "三", "四", "五", "六", "日"];
  const sampleMinutes = [12, 18, 7, 23, 16, 9];
  const today = new Date();
  const jsDay = today.getDay();
  const todayIndex = jsDay === 0 ? 6 : jsDay - 1;
  const values = [...sampleMinutes];
  values.splice(todayIndex, 0, Math.floor(state.studySeconds / 60));
  const max = Math.max(30, ...values);

  elements.weekChart.innerHTML = labels
    .map((label, index) => {
      const minutes = values[index] ?? 0;
      return `
        <div class="week-day ${index === todayIndex ? "is-today" : ""}">
          <strong>${minutes}</strong>
          <span class="week-bar" style="--height:${Math.max(6, (minutes / max) * 130)}px"></span>
          <span>${label}</span>
        </div>
      `;
    })
    .join("");
}

function renderGoal() {
  const minutes = Math.floor(state.studySeconds / 60);
  const percent = clamp((minutes / GOAL_MINUTES) * 100, 0, 100);
  elements.goalMinutes.textContent = `${minutes} / ${GOAL_MINUTES} 分钟`;
  elements.goalRing.style.setProperty("--goal-progress", `${percent}%`);
}

function updateStudyTime() {
  if (elements.audio.paused) {
    state.lastStudyTick = null;
    return;
  }
  const now = performance.now();
  if (state.lastStudyTick !== null) {
    const delta = clamp((now - state.lastStudyTick) / 1000, 0, 1);
    state.studySeconds += delta;
    ensureStudyDate();
    renderGoal();
    if (elements.progressToday) {
      elements.progressToday.textContent = String(
        Math.floor(state.studySeconds / 60),
      );
    }
  }
  state.lastStudyTick = now;
}

function flushStudyTime() {
  if (state.lastStudyTick !== null && !elements.audio.paused) {
    updateStudyTime();
  }
  state.lastStudyTick = null;
  state.preferences.study = {
    date: localDateKey(),
    seconds: Math.round(state.studySeconds),
  };
  persistPreferences();
}

function ensureStudyDate() {
  const today = localDateKey();
  if (state.preferences.study?.date !== today) {
    state.preferences.study = { date: today, seconds: 0 };
    state.studySeconds = 0;
  }
}

function openImportDialog() {
  activeFile = null;
  elements.importForm.reset();
  elements.audioFileName.textContent = "选择音频文件";
  elements.alignmentNote.innerHTML = `
    <svg><use href="#i-spark"></use></svg>
    <p>普通原文会自动检测音频停顿并估算句子边界；SRT 文件则直接使用精确时间轴。</p>
  `;
  elements.saveLessonButton.disabled = false;
  elements.saveLessonButton.classList.remove("is-loading");
  elements.saveLessonButton.querySelector("span").textContent =
    "保存并开始精听";
  openDialog(elements.importDialog);
}

function handleAudioFileSelection() {
  const file = elements.audioFileInput.files?.[0] ?? null;
  activeFile = file;
  if (!file) {
    elements.audioFileName.textContent = "选择音频文件";
    return;
  }
  elements.audioFileName.textContent = `${file.name} · ${formatFileSize(file.size)}`;
  if (!elements.lessonNameInput.value.trim()) {
    elements.lessonNameInput.value = file.name.replace(/\.[^.]+$/, "");
  }
}

async function handleSrtSelection() {
  const file = elements.srtFileInput.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    elements.transcriptInput.value = text;
    if (looksLikeSrt(text) || /-->/.test(text)) {
      elements.alignmentNote.innerHTML = `
        <svg><use href="#i-check"></use></svg>
        <p>已识别字幕时间轴。保存后将直接使用文件中的句子边界，不再估算。</p>
      `;
      showToast("已导入字幕时间轴");
    } else {
      elements.alignmentNote.innerHTML = `
        <svg><use href="#i-file"></use></svg>
        <p>已读取文本，但没有找到时间戳，将使用自然停顿检测。</p>
      `;
    }
  } catch (error) {
    console.error(error);
    showToast("无法读取字幕文件");
  }
}

async function handleImportSubmit(event) {
  event.preventDefault();
  const file = activeFile ?? elements.audioFileInput.files?.[0];
  const transcript = elements.transcriptInput.value.trim();

  if (!file) {
    showToast("请先选择音频文件");
    elements.fileDrop.classList.add("is-dragging");
    window.setTimeout(
      () => elements.fileDrop.classList.remove("is-dragging"),
      800,
    );
    return;
  }
  if (!transcript) {
    showToast("请粘贴英文原文或导入 SRT");
    elements.transcriptInput.focus();
    return;
  }
  if (file.size > 50 * 1024 * 1024) {
    showToast("音频超过 50 MB，请先压缩后再上传");
    return;
  }

  setImportLoading(true);
  try {
    const duration = await readAudioDuration(file);
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error("无法读取音频时长");
    }

    let segments;
    let alignment;
    if (looksLikeSrt(transcript) || /-->/.test(transcript)) {
      segments = normalizeSegments(parseSrt(transcript), duration);
      if (!segments.length) {
        throw new Error("字幕时间轴无法解析");
      }
      alignment = {
        method: "timed",
        confidence: 1,
        pauseCount: segments.length - 1,
      };
    } else {
      const sentenceCount = splitSentences(transcript).length;
      if (!sentenceCount) throw new Error("没有检测到英文句子");
      if (duration > 30 * 60) {
        segments = estimateSegments(transcript, duration);
        alignment = {
          method: "estimated",
          confidence: 0,
          pauseCount: 0,
        };
      } else {
        try {
          await nextPaint();
          const decoded = await decodeAudioFile(file);
          await nextPaint();
          const mono = mixToMono(decoded);
          const result = alignSegmentsToAudio(
            transcript,
            duration,
            mono,
            decoded.sampleRate,
          );
          segments = result.segments;
          alignment = {
            method: result.method,
            confidence: result.confidence,
            pauseCount: result.pauseCount,
          };
        } catch (error) {
          console.warn("Audio pause analysis failed; using estimated timing.", error);
          segments = estimateSegments(transcript, duration);
          alignment = {
            method: "estimated",
            confidence: 0,
            pauseCount: 0,
          };
        }
      }
      if (!segments.length) {
        segments = estimateSegments(transcript, duration);
        alignment = {
          method: "estimated",
          confidence: 0,
          pauseCount: 0,
        };
      }
    }

    const title =
      elements.lessonNameInput.value.trim() ||
      file.name.replace(/\.[^.]+$/, "") ||
      "我的听力";
    const url = URL.createObjectURL(file);
    const lesson = {
      id: createId("user"),
      title,
      subtitle: `本地导入 · ${segments.length} 句`,
      description: "保存在本机的自定义听力素材。",
      category: "我的素材",
      level: "自定义",
      accent: "EN",
      audioBlob: file,
      audioUrl: url,
      duration,
      episode: String(state.lessons.length + 1).padStart(2, "0"),
      theme: themeForId(title),
      isUser: true,
      alignment,
      segments,
      createdAt: Date.now(),
    };

    try {
      await putLesson(lesson);
    } catch (error) {
      console.warn("Could not persist lesson.", error);
      showToast("音频已载入，但本地持久化失败");
    }

    state.objectUrls.set(lesson.id, url);
    state.userLessons.push(lesson);
    state.lessons.push(lesson);
    closeDialog(elements.importDialog);
    renderAllLessons();
    await loadLesson(lesson.id, { restorePosition: false });
    setView("player");

    if (alignment.method === "estimated") {
      showToast("已保存。当前只能按句长估算，建议校准句子边界");
    } else if (alignment.method === "audio" && alignment.confidence < 0.42) {
      showToast("已保存。检测到背景声较多，建议校准句子边界");
    } else if (alignment.method === "timed") {
      showToast("已导入 SRT，句子时间轴精确同步");
    } else {
      showToast(
        `已完成句子对齐，检测到 ${alignment.pauseCount} 个自然停顿`,
      );
    }
  } catch (error) {
    console.error(error);
    showToast(error.message || "导入失败，请检查文件");
  } finally {
    setImportLoading(false);
  }
}

function setImportLoading(isLoading) {
  elements.saveLessonButton.disabled = isLoading;
  elements.saveLessonButton.classList.toggle("is-loading", isLoading);
  elements.saveLessonButton.querySelector("span").textContent = isLoading
    ? "正在分析音频停顿…"
    : "保存并开始精听";
}

function openCalibrationFromPlayer() {
  openCalibration();
}

function openCalibration() {
  const lesson = getCurrentLesson();
  if (!lesson) return;
  if (!elements.audio.paused) elements.audio.pause();

  state.breakPausedAt = null;
  state.pauseAt = null;
  state.calibration = {
    index: 0,
    count: 0,
    workingSegments: lesson.segments.map((segment) => ({ ...segment })),
    originalSegments: lesson.segments.map((segment) => ({ ...segment })),
  };
  elements.audio.currentTime = 0;
  updateCalibrationUI();
  openDialog(elements.calibrateDialog);
}

function updateCalibrationUI() {
  const calibration = state.calibration;
  const lesson = getCurrentLesson();
  if (!calibration || !lesson) return;

  if (calibration.index >= lesson.segments.length) {
    elements.calibrateSentenceIndex.textContent = "全部完成";
    elements.calibrateSentenceText.textContent =
      "句子边界已经标记。点击“完成校准”保存结果。";
    elements.calibrateCount.textContent = String(calibration.count);
    elements.calibrateCurrentTime.textContent = formatTime(
      elements.audio.currentTime,
    );
    elements.calibrateMarkButton.disabled = true;
    elements.calibrateSkipButton.disabled = true;
    return;
  }

  const index = clamp(calibration.index, 0, lesson.segments.length - 1);
  const segment = calibration.workingSegments[index];
  elements.calibrateSentenceIndex.textContent = `第 ${index + 1} / ${
    lesson.segments.length
  } 句`;
  elements.calibrateSentenceText.textContent = segment?.text ?? "校准完成";
  elements.calibrateCount.textContent = String(calibration.count);
  elements.calibrateCurrentTime.textContent = formatTime(
    elements.audio.currentTime,
  );
  elements.calibrateMarkButton.disabled = !segment;
  elements.calibrateSkipButton.disabled = !segment;
}

function markCalibrationBoundary() {
  const calibration = state.calibration;
  if (!calibration) return;
  const segments = calibration.workingSegments;
  const index = calibration.index;
  const current = elements.audio.currentTime;
  if (!segments[index]) return;

  if (current <= segments[index].start + 0.12) {
    showToast("请先播放一段，再标记句尾");
    return;
  }

  if (!elements.audio.paused) elements.audio.pause();
  segments[index].end = current;
  if (segments[index + 1]) {
    segments[index + 1].start = current;
  }
  calibration.count += 1;
  calibration.index += 1;
  state.breakPausedAt = null;
  state.pauseAt = null;
  state.pauseGroupStart = Math.min(
    calibration.index,
    segments.length - 1,
  );
  state.pauseGroupEnd = state.pauseGroupStart;

  if (calibration.index < segments.length) {
    elements.audio.currentTime = segments[calibration.index].start;
  } else {
    elements.audio.currentTime = Math.min(
      elements.audio.duration,
      segments.at(-1).end,
    );
  }
  updateCalibrationUI();
  showToast(`第 ${index + 1} 句边界已标记`);
}

function skipCalibrationSentence() {
  const calibration = state.calibration;
  if (!calibration) return;
  if (!elements.audio.paused) elements.audio.pause();
  calibration.index += 1;
  state.breakPausedAt = null;
  state.pauseAt = null;
  state.pauseGroupStart = Math.min(
    calibration.index,
    calibration.workingSegments.length - 1,
  );
  state.pauseGroupEnd = state.pauseGroupStart;
  const next = calibration.workingSegments[calibration.index];
  if (next) elements.audio.currentTime = next.start;
  updateCalibrationUI();
}

async function saveCalibration() {
  const calibration = state.calibration;
  const lesson = getCurrentLesson();
  if (!calibration || !lesson) return;

  if (calibration.count > 0) {
    const normalized = normalizeSegments(
      calibration.workingSegments,
      lesson.duration,
    );
    lesson.segments = normalized;
    lesson.alignment = {
      method: "manual",
      confidence: 1,
      pauseCount: normalized.length - 1,
    };
    state.preferences.timelines[lesson.id] = normalized;
    state.preferences.positions[lesson.id] = {
      currentTime: 0,
      progress: 0,
      updatedAt: Date.now(),
    };

    if (lesson.isUser) {
      try {
        await putLesson(lesson);
      } catch (error) {
        console.warn("Could not save calibrated lesson.", error);
      }
    }

    state.currentSegmentIndex = 0;
    renderTranscript(lesson);
    renderAlignmentStatus(lesson);
    updateActiveSegment(0, { scroll: false });
    persistPreferences();
    showToast("句子边界已保存在本机");
  }

  state.calibration = null;
  closeDialog(elements.calibrateDialog);
  state.breakPausedAt = null;
  state.pauseAt = null;
  elements.audio.currentTime = lesson.segments[0]?.start ?? 0;
  updateProgressUI();
}

async function deleteCurrentLesson() {
  const lesson = getCurrentLesson();
  if (!lesson?.isUser) return;
  const confirmed = window.confirm(
    `确定删除“${lesson.title}”吗？本机保存的音频也会一并删除。`,
  );
  if (!confirmed) return;

  try {
    await deleteLessonFromDb(lesson.id);
  } catch (error) {
    console.warn("Could not delete lesson from IndexedDB.", error);
  }

  const url = state.objectUrls.get(lesson.id) ?? lesson.audioUrl;
  if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
  state.objectUrls.delete(lesson.id);
  state.userLessons = state.userLessons.filter((item) => item.id !== lesson.id);
  state.lessons = state.lessons.filter((item) => item.id !== lesson.id);
  delete state.preferences.positions[lesson.id];
  delete state.preferences.timelines[lesson.id];
  closeDialog(elements.optionsDialog);
  renderAllLessons();

  await loadLesson(demoLessons[0].id, { restorePosition: false });
  setView("player");
  showToast("素材已从本机删除");
}

function hydrateUserLesson(lesson) {
  const audioUrl = URL.createObjectURL(lesson.audioBlob);
  state.objectUrls.set(lesson.id, audioUrl);
  return { ...lesson, audioUrl };
}

async function repairPersistedLessons(lessons) {
  for (const lesson of lessons) {
    const repairedSegments = repairBrokenSegmentBreaks(lesson.segments);
    const changed =
      repairedSegments.length !== lesson.segments.length ||
      repairedSegments.some(
        (segment, index) =>
          segment.text !== lesson.segments[index]?.text ||
          segment.start !== lesson.segments[index]?.start ||
          segment.end !== lesson.segments[index]?.end,
      );
    if (!changed) continue;

    lesson.segments = repairedSegments;
    lesson.alignment = {
      ...(lesson.alignment ?? {}),
      pauseCount: Math.max(0, repairedSegments.length - 1),
    };
    try {
      await putLesson(lesson);
    } catch (error) {
      console.warn("Could not persist repaired timeline.", error);
    }
  }
}

function applyStoredTimelines() {
  for (const lesson of demoLessons) {
    const timeline = state.preferences.timelines?.[lesson.id];
    if (Array.isArray(timeline) && timeline.length) {
      lesson.segments = timeline;
      lesson.alignment = {
        method: "manual",
        confidence: 1,
        pauseCount: timeline.length - 1,
      };
    }
  }
}

function hydratePreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (saved && typeof saved === "object") {
      state.preferences = {
        ...structuredCloneSafe(defaultPreferences),
        ...saved,
        positions: { ...(saved.positions ?? {}) },
        timelines: { ...(saved.timelines ?? {}) },
        study: { ...(saved.study ?? defaultPreferences.study) },
      };
    }
  } catch (error) {
    console.warn("Preferences could not be read.", error);
  }

  ensureStudyDate();
  state.studySeconds = state.preferences.study.seconds || 0;
  state.currentLessonId =
    state.preferences.currentLessonId || demoLessons[0].id;
  state.breakEvery = BREAK_STEPS.includes(state.preferences.breakEvery)
    ? state.preferences.breakEvery
    : 1;
  state.speed = SPEED_STEPS.includes(state.preferences.speed)
    ? state.preferences.speed
    : 1;
  state.repeatGroup = Boolean(state.preferences.repeatGroup);
  elements.audio.playbackRate = state.speed;
}

function persistPreferences(immediate = false) {
  const write = () => {
    state.preferences.currentLessonId = state.currentLessonId;
    state.preferences.breakEvery = state.breakEvery;
    state.preferences.speed = state.speed;
    state.preferences.repeatGroup = state.repeatGroup;
    state.preferences.study = {
      date: localDateKey(),
      seconds: Math.round(state.studySeconds),
    };
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(state.preferences),
      );
    } catch (error) {
      console.warn("Preferences could not be saved.", error);
    }
  };

  if (immediate) {
    write();
    return;
  }
  window.clearTimeout(persistPreferences.timer);
  persistPreferences.timer = window.setTimeout(write, 220);
}

function getCurrentLesson() {
  return state.lessons.find((lesson) => lesson.id === state.currentLessonId);
}

function openDialog(dialog) {
  if (!dialog || dialog.open) return;
  dialog.showModal();
  document.body.classList.add("has-dialog");
}

function closeDialog(dialog) {
  if (!dialog?.open) return;
  dialog.close();
  if (!document.querySelector("dialog[open]")) {
    document.body.classList.remove("has-dialog");
  }
  if (dialog === elements.calibrateDialog) {
    state.calibration = null;
  }
}

function showToast(message) {
  elements.toastText.textContent = message;
  elements.toast.classList.add("is-visible");
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => {
    elements.toast.classList.remove("is-visible");
  }, 2600);
}

async function installApp() {
  if (!state.deferredInstallPrompt) {
    showToast("请使用浏览器菜单中的“安装应用”");
    return;
  }
  state.deferredInstallPrompt.prompt();
  await state.deferredInstallPrompt.userChoice;
  state.deferredInstallPrompt = null;
  elements.installBtn.hidden = true;
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("./sw.js").catch((error) => {
      console.warn("Service worker registration failed.", error);
    });
  }
}

function openDatabase() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

async function getAllLessons() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result ?? []);
    request.onerror = () => reject(request.error);
  });
}

async function putLesson(lesson) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(lesson);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

async function deleteLessonFromDb(id) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

async function readAudioDuration(file) {
  const url = URL.createObjectURL(file);
  const probe = new Audio();
  probe.preload = "metadata";

  try {
    return await new Promise((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new Error("读取音频超时")),
        15000,
      );
      probe.addEventListener(
        "loadedmetadata",
        () => {
          window.clearTimeout(timer);
          resolve(probe.duration);
        },
        { once: true },
      );
      probe.addEventListener(
        "error",
        () => {
          window.clearTimeout(timer);
          reject(new Error("浏览器不支持这个音频格式"));
        },
        { once: true },
      );
      probe.src = url;
      probe.load();
    });
  } finally {
    probe.removeAttribute("src");
    probe.load();
    URL.revokeObjectURL(url);
  }
}

async function decodeAudioFile(file) {
  const AudioContextClass =
    window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    throw new Error("当前浏览器不支持音频停顿分析");
  }
  const context = new AudioContextClass();
  try {
    return await context.decodeAudioData(await file.arrayBuffer());
  } finally {
    await context.close().catch(() => {});
  }
}

function mixToMono(audioBuffer) {
  const channelCount = audioBuffer.numberOfChannels;
  const length = audioBuffer.length;
  const mono = new Float32Array(length);

  for (let channel = 0; channel < channelCount; channel += 1) {
    const samples = audioBuffer.getChannelData(channel);
    for (let index = 0; index < length; index += 1) {
      mono[index] += samples[index] / channelCount;
    }
  }
  return mono;
}

function formatCoverTitle(title) {
  const words = String(title).split(/\s+/);
  if (words.length === 1) return escapeHtml(title);
  const breakAt = Math.ceil(words.length / 2);
  return `${escapeHtml(words.slice(0, breakAt).join(" "))}<br>${escapeHtml(
    words.slice(breakAt).join(" "),
  )}`;
}

function accentLabel(accent) {
  if (accent === "US") return "美式发音";
  if (accent === "UK") return "英式发音";
  return "英语听力";
}

function themeForId(value) {
  const themes = ["citrus", "sky", "coral"];
  return themes[hashString(String(value)) % themes.length];
}

function hashString(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function formatFileSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function localDateKey() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttribute(value) {
  return escapeHtml(value).replaceAll("`", "&#096;");
}

function structuredCloneSafe(value) {
  return JSON.parse(JSON.stringify(value));
}

function nextPaint() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => window.setTimeout(resolve, 0));
  });
}
