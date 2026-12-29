// sky.mjs — the four Moon phases, the four starts of the seasons and the clock changes. The formulas are
// Meeus, "Astronomical Algorithms", chapters 49 (main terms) and 27: good to minutes.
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

/** Named as seen from the northern hemisphere. */
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];

// Mean instant of each season as a polynomial of the millennia since 2000.
const MEAN_SEASONS = [
  [2451623.80984, 365242.37404, 0.05169, -0.00411, -0.00057], [2451716.56767, 365241.62603, 0.00325, 0.00888, -0.00030],
  [2451810.21715, 365242.01767, -0.11575, 0.00337, 0.00078], [2451900.05952, 365242.74049, -0.06223, -0.00823, 0.00032],
];
// Periodic terms: amplitude, phase and rate.
const SEASON_TERMS = [
  [485, 324.96, 1934.136], [203, 337.23, 32964.467], [199, 342.08, 20.186], [182, 27.85, 445267.112],
  [156, 73.14, 45036.886], [136, 171.52, 22518.443], [77, 222.54, 65928.934], [74, 296.72, 3034.906],
  [70, 243.58, 9037.513], [58, 119.81, 33718.147], [52, 297.17, 150.678], [50, 21.02, 2281.226],
  [45, 247.54, 29929.562], [44, 325.15, 31555.956], [29, 60.93, 4443.417], [18, 155.12, 67555.328],
  [17, 288.79, 4562.452], [16, 198.04, 62894.029], [14, 199.76, 31436.921], [12, 95.39, 14577.848],
  [12, 287.11, 31931.756], [12, 320.81, 34777.259], [9, 227.73, 1222.114], [8, 15.45, 16859.074],
];

/** The instant (ms since 1970) at which season number `index` of `year` starts. */
function seasonTime(year, index) {
  const y = (year - 2000) / 1000;
  const mean = MEAN_SEASONS[index].reduce((sum, c, power) => sum + c * y ** power, 0);
  const t = (mean - 2451545) / 36525;
  const w = 35999.373 * t - 2.47;
  const sum = SEASON_TERMS.reduce((total, [a, b, c]) => total + a * cos(b + c * t), 0);
  const jde = mean + 0.00001 * sum / (1 + 0.0334 * cos(w) + 0.0007 * cos(2 * w));
  return (jde - 2440587.5) * 864e5 - 69e3;
}

/** The season that starts in [start, end), as its name, or null. */
export function seasonStart(start, end) {
  const year = new Date(start).getUTCFullYear();
  for (const y of [year, year + 1]) {
    const index = SEASONS.findIndex((_, i) => { const time = seasonTime(y, i); return time >= start && time < end; });
    if (index >= 0) return SEASONS[index];
  }
  return null;
}

/**
 * What the sky and the clock do between two local midnights (Dates): a Moon phase, the
 * start of a season and `forward` or `back` when the clocks of this time zone change.
 */
export function marksOn(start, end) {
  const shift = end.getTimezoneOffset() - start.getTimezoneOffset();
  return [moonPhase(start.getTime(), end.getTime()), seasonStart(start.getTime(), end.getTime()),
    shift ? (shift < 0 ? 'forward' : 'back') : null].filter(Boolean);
}
