// Time-zone helpers without dependencies (Intl only). All org schedules use automation_settings.timezone
// (default America/Chicago), so 9:00 AM stays 9:00 AM across daylight-saving changes.

export function localParts(date, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(date).map((p) => [p.type, p.value])
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

const toMinutes = (hhmm) => {
  const [h, m] = String(hhmm ?? '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** True when `date` falls inside the quiet window (which may wrap midnight, e.g. 21:00-08:00). */
export function inQuietHours(date, timeZone, start = '21:00', end = '08:00') {
  const now = localParts(date, timeZone).minutes;
  const s = toMinutes(start);
  const e = toMinutes(end);
  if (s === e) return false;
  return s < e ? now >= s && now < e : now >= s || now < e;
}

/** Offset (minutes) of `timeZone` from UTC at `date`. */
function offsetMinutes(date, timeZone) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(date).map((x) => [x.type, x.value])
  );
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - date.getTime()) / 60000);
}

/** The next moment the local clock reads `hhmm` (e.g. the end of quiet hours), as a Date. */
export function nextLocalTime(date, timeZone, hhmm) {
  const target = toMinutes(hhmm);
  const local = localParts(date, timeZone);
  const dayOffset = local.minutes < target ? 0 : 1;
  const [y, m, d] = local.date.split('-').map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d + dayOffset, Math.floor(target / 60), target % 60));
  return new Date(guess.getTime() - offsetMinutes(guess, timeZone) * 60000);
}

/** Whole days from `isoDate` (YYYY-MM-DD) to `localDate` (YYYY-MM-DD). */
export function daysBetween(isoDate, localDate) {
  return Math.round((Date.parse(`${localDate}T00:00:00Z`) - Date.parse(`${String(isoDate).slice(0, 10)}T00:00:00Z`)) / 86400000);
}
