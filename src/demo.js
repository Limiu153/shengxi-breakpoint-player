import { cet4BuiltinLessons } from "./cet4-builtins.js";

const foundationLessons = [
  {
    id: "coffee-river",
    title: "Coffee by the River",
    subtitle: "河边的咖啡店",
    description: "一段关于慢下来、听见生活细节的独白。",
    category: "日常美语",
    level: "B1",
    accent: "EN",
    audioUrl: "./assets/audio/coffee-river.wav",
    duration: 50.41,
    episode: "01",
    theme: "citrus",
    alignment: {
      method: "timed",
      confidence: 1,
      pauseCount: 7,
    },
    segments: [
      {
        text: "Last weekend, I found a tiny coffee shop near the river.",
        start: 0,
        end: 6.4,
      },
      {
        text: "The owner told me it had opened only three months earlier.",
        start: 6.86,
        end: 12.68,
      },
      {
        text: "He learned to roast beans while living in Melbourne.",
        start: 13.14,
        end: 18.39,
      },
      {
        text: "Every cup on the menu comes with a handwritten note.",
        start: 18.85,
        end: 24.35,
      },
      {
        text: 'Mine said, "Take your time. The morning can wait."',
        start: 24.81,
        end: 31.13,
      },
      {
        text: "I stayed for an hour and watched the rain drift past the window.",
        start: 31.59,
        end: 37.67,
      },
      {
        text: "By the time I left, the streets were glowing with light.",
        start: 38.13,
        end: 44.08,
      },
      {
        text: "It was the quietest afternoon I had enjoyed in months.",
        start: 44.54,
        end: 50.41,
      },
    ],
  },
  {
    id: "night-train",
    title: "The Night Train",
    subtitle: "夜班列车",
    description: "在末班车上，与陌生人共享一段安静的旅程。",
    category: "故事听力",
    level: "B1",
    accent: "EN",
    audioUrl: "./assets/audio/night-train.wav",
    duration: 34.32,
    episode: "02",
    theme: "sky",
    alignment: {
      method: "timed",
      confidence: 1,
      pauseCount: 5,
    },
    segments: [
      {
        text: "The last train left the station at eleven forty.",
        start: 0,
        end: 5.05,
      },
      {
        text: "I found an empty carriage at the very end.",
        start: 5.51,
        end: 10.14,
      },
      {
        text: "Across from me, an old man was reading a letter.",
        start: 10.6,
        end: 16.45,
      },
      {
        text: "He smiled when he noticed that I was watching.",
        start: 16.91,
        end: 21.9,
      },
      {
        text: '"Some journeys are better without a destination," he said.',
        start: 22.36,
        end: 28.54,
      },
      {
        text: "For once, I decided not to check the time.",
        start: 29,
        end: 34.32,
      },
    ],
  },
  {
    id: "better-meeting",
    title: "A Better Meeting",
    subtitle: "更好的周会",
    description: "用清楚的沟通，让团队会议不再消耗彼此。",
    category: "职场英语",
    level: "B2",
    accent: "EN",
    audioUrl: "./assets/audio/better-meeting.wav",
    duration: 35.93,
    episode: "03",
    theme: "coral",
    alignment: {
      method: "timed",
      confidence: 1,
      pauseCount: 5,
    },
    segments: [
      {
        text: "Our weekly meeting always started in the same way.",
        start: 0,
        end: 5.35,
      },
      {
        text: "Everyone shared one win and one problem.",
        start: 5.81,
        end: 10.41,
      },
      {
        text: "Today, I finally mentioned the delay in our schedule.",
        start: 10.87,
        end: 16.62,
      },
      {
        text: "Instead of arguing, the team began asking useful questions.",
        start: 17.08,
        end: 23.97,
      },
      {
        text: "We left with a smaller plan and a clearer deadline.",
        start: 24.43,
        end: 29.9,
      },
      {
        text: "It turns out that honesty can save everyone time.",
        start: 30.36,
        end: 35.93,
      },
    ],
  },
];

export const demoLessons = [...cet4BuiltinLessons, ...foundationLessons];
