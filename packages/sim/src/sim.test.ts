import { expect, it } from 'vitest';
import { toSample } from './index';

it('reads the variables in order, with nose up and right bank positive', () => {
  expect(
    toSample([1, 2, 3000, 2500, 140, 150, -200, 90, -5, 20, 0, 1, 1, 1, 0, 0, 1, 0, 2], 7),
  ).toEqual({
    at: 7,
    lat: 1,
    lon: 2,
    alt: 3000,
    agl: 2500,
    ias: 140,
    gs: 150,
    vs: -200,
    heading: 90,
    pitch: 5,
    bank: -20,
    onGround: false,
    brake: true,
    engines: 2,
    autopilot: true,
    gear: false,
    flaps: 2,
  });
});
