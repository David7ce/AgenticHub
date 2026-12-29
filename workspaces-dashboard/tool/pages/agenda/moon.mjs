// moon.mjs — when the Moon is new, at first quarter, full or at last quarter. The formula
// is Meeus, "Astronomical Algorithms", chapter 49, with its main terms: good to minutes.
// Dependency-free: the build tests it and the page runs the same source.

export const MOON_PHASES = ['new', 'first', 'full', 'last'];

// Amplitudes in days; each row is [amplitude, M, M', F] multiples of the arguments.
const NEW_AND_FULL = [
  [-0.40720, -0.40614, 0, 1, 0], [0.17241, 0.17302, 1, 0, 0], [0.01608, 0.01614, 0, 2, 0], [0.01039, 0.01043, 0, 0, 2],
  [0.00739, 0.00734, -1, 1, 0], [-0.00514, -0.00515, 1, 1, 0], [0.00208, 0.00209, 2, 0, 0], [-0.00111, -0.00111, 0, 1, -2],
];
const QUARTER = [
  [-0.62801, 0, 1, 0], [0.17172, 1, 0, 0], [-0.01183, 1, 1, 0], [0.00862, 0, 2, 0], [0.00804, 0, 0, 2],
  [0.00454, -1, 1, 0], [0.00204, 2, 0, 0], [-0.00180, 0, 1, -2], [-0.00070, 0, 1, 2], [-0.00040, 0, 3, 0],
  [-0.00034, -1, 2, 0], [0.00032, 1, 0, 2], [0.00032, 1, 0, -2], [-0.00028, 2, 1, 0], [0.00027, 1, 2, 0],
];

const sin = (deg) => Math.sin(deg * Math.PI / 180);
const cos = (deg) => Math.cos(deg * Math.PI / 180);

/** The instant (ms since 1970) of phase `quarter`, counted in quarters since January 2000. */
function phaseTime(quarter) {
  const k = quarter / 4;
  const kind = ((quarter % 4) + 4) % 4;
  const t = k / 1236.85;
  const e = 1 - 0.002516 * t - 0.0000074 * t * t;
  const m = 2.5534 + 29.10535670 * k - 0.0000014 * t * t;
  const mp = 201.5643 + 385.81693528 * k + 0.0107582 * t * t;
  const f = 160.7108 + 390.67050284 * k - 0.0016118 * t * t;
  const omega = 124.7746 - 1.56375588 * k + 0.0020672 * t * t;
  const term = (amplitude, a, b, c) => amplitude * e ** Math.abs(a) * sin(a * m + b * mp + c * f);
  let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * t * t;
  if (kind % 2 === 0) {
    for (const [newMoon, full, a, b, c] of NEW_AND_FULL) jde += term(kind ? full : newMoon, a, b, c);
  } else {
    for (const row of QUARTER) jde += term(...row);
    jde -= 0.00017 * sin(omega);
    const w = 0.00306 - 0.00038 * e * cos(m) + 0.00026 * cos(mp);
    jde += kind === 1 ? w : -w;
  }
  // Julian ephemeris day to Unix time; the clock runs about 69 s behind ephemeris time.
  return (jde - 2440587.5) * 864e5 - 69e3;
}

/** The phase that falls in [start, end), as its name, or null. */
export function moonPhase(start, end) {
  const near = Math.round((start - Date.UTC(2000, 0, 6, 18)) / (29.530588861 * 864e5 / 4));
  for (let q = near - 1; q <= near + 1; q++) {
    const time = phaseTime(q);
    if (time >= start && time < end) return MOON_PHASES[((q % 4) + 4) % 4];
  }
  return null;
}
