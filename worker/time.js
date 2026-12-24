// Eastern wall-clock <-> UTC conversion using the runtime's Intl (no libraries).
export const ZONE = 'America/New_York';

function wallParts(ms) {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone: ZONE, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms));
  const o = {};
  for (const x of p) if (x.type !== 'literal') o[x.type] = x.value;
  return Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour, +o.minute, +o.second);
}

// Offset (ms) of Eastern time at a UTC instant.
export function offsetAt(ms) { return wallParts(ms) - Math.floor(ms / 1000) * 1000; }

const HOUR = 3600000;

/**
 * Convert a wall-clock string "YYYY-MM-DDTHH:MM" (Eastern) to a UTC epoch (seconds).
 * preference: 'auto' | 'edt' (first, daylight) | 'est' (second, standard).
 * Returns { ok, epoch, error, ambiguous }.
 */
export function easternWallToUtc(wall, preference = 'auto') {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(wall || ''));
  if (!m) return { ok: false, error: 'Use format YYYY-MM-DD HH:MM (Eastern).' };
  const asUTC = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], 0, 0);
  const candidates = [];
  for (const guess of [-4 * HOUR, -5 * HOUR]) {
    const utc = asUTC - guess;
    if (wallParts(utc) === asUTC && !candidates.includes(utc)) candidates.push(utc);
  }
  if (candidates.length === 0) return { ok: false, error: 'That time does not exist on this date (daylight saving change).' };
  if (candidates.length === 2 && preference === 'auto') {
    return { ok: false, ambiguous: true, error: 'That hour happens twice (daylight saving ends). Choose EDT or EST.' };
  }
  candidates.sort((a, b) => a - b);
  let utc;
  if (candidates.length === 2) {
    utc = preference === 'est' ? candidates[1] : candidates[0];
  } else {
    utc = candidates[0];
  }
  return { ok: true, epoch: utc / 1000 };
}

/** Eastern wall string for a UTC epoch (seconds), with EDT/EST suffix. */
export function utcToEastern(epochSeconds) {
  const ms = epochSeconds * 1000;
  const w = new Date(wallParts(ms));
  const pad = (n) => String(n).padStart(2, '0');
  const off = offsetAt(ms);
  return `${w.getUTCFullYear()}-${pad(w.getUTCMonth() + 1)}-${pad(w.getUTCDate())}T${pad(w.getUTCHours())}:${pad(w.getUTCMinutes())}${off === -4 * HOUR ? ' EDT' : ' EST'}`;
}

export function formatEastern(epochSeconds) {
  const w = new Intl.DateTimeFormat('en-US', {
    timeZone: ZONE, weekday: 'short', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(new Date(epochSeconds * 1000));
  return w.replace(', ', ' · ');
}
