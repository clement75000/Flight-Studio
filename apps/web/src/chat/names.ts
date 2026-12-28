import type { ChatKind } from '@flight-studio/core';

export const NAMES: Record<ChatKind, string> = {
  plan: 'Shot plan',
  cut: 'First cut',
  note: 'Note to the editor',
  critic: 'The critic',
  publish: 'Publish kit',
  question: 'Question',
  style: 'Your house style',
  music: 'Music',
  narrate: 'Narration',
  effects: 'Sound effects',
  shorts: 'Shorts',
  highlight: 'Highlight',
  charts: 'Charts',
  opener: 'Opening',
};
/** Before a flight there is only the talk about its shot plan. */
export const NEXT = 'next';
