import type { LandingChoice } from '@flight-studio/core';

export const LANDING: { id: LandingChoice; name: string; text: string }[] = [
  {
    id: 'critic',
    name: 'First cut and a critic',
    text: 'Claude makes a cut, then proposes how to make it better.',
  },
  { id: 'cut', name: 'First cut', text: 'Claude makes a cut, and waits for your notes.' },
  { id: 'nothing', name: 'Nothing', text: 'The footage is prepared. You ask Claude yourself.' },
];
