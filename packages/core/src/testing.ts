import type { Sample } from './telemetry';

/** A whole short flight at `step` seconds a sample: gate, taxi, takeoff, cruise, landing, gate. */
export function sampleFlight(start = 1_000_000, step = 1, scale = 1): Sample[] {
  const out: Sample[] = [];
  const FIELD = 300;
  for (let i = 0; i * step <= 1500 * scale; i++) {
    const t = (i * step) / scale;
    const lerp = (a: number, b: number, x: number, y: number) =>
      x + (y - x) * Math.min(1, Math.max(0, (t - a) / (b - a)));
    const alt =
      t < 250
        ? FIELD
        : t < 600
          ? lerp(250, 600, FIELD, 9000)
          : t < 900
            ? 9000
            : t < 1300
              ? lerp(900, 1300, 9000, FIELD)
              : FIELD;
    const onGround = t < 250 || t >= 1300;
    const gs =
      t < 60
        ? 0
        : t < 215
          ? 15
          : t < 250
            ? lerp(215, 250, 15, 140)
            : t < 1300
              ? 220
              : t < 1330
                ? lerp(1300, 1330, 130, 15)
                : t < 1450
                  ? 15
                  : 0;
    out.push({
      at: start + i * step * 1000,
      lat: 32.7 + t / 5000,
      lon: -16.8 + t / 4000,
      alt,
      agl: alt - FIELD,
      gs,
      ias: gs,
      vs: onGround ? 0 : t < 600 ? 1490 : t < 900 ? 0 : t < 1290 ? -1300 : -180,
      heading: 90,
      pitch: 0,
      bank: t > 700 && t < 720 ? 28 : 0,
      onGround,
      brake: t < 50 || t > 1455,
      engines: t < 20 ? 0 : t < 40 ? 1 : t < 1480 ? 2 : 0,
      autopilot: t > 300 && t < 1200,
      gear: t < 262 || t > 1150,
      flaps: 0,
    });
  }
  return out;
}
