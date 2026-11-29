// The export of several clips at once: what each clip gives, as zones of its file.

export const AROUND = [5, 10, 15, 30]; // Seconds before and after a moment.

/**
 * The parts of a file around its moments of the given kinds: `before` seconds before each one and
 * `after` seconds after, kept inside the file. Parts that touch or overlap become one, so two kills
 * close together give a single extract. Returns [{ start, end, time }] in file order, where `time` is
 * the first moment of the part (it names the file).
 */
export function momentSpans(moments, { kinds, before, after, duration }) {
  const times = (Array.isArray(moments) ? moments : [])
    .filter((moment) => kinds.includes(moment.kind) && Number.isFinite(moment.time) && moment.time >= 0 && moment.time <= duration)
    .map((moment) => moment.time)
    .sort((a, b) => a - b);
  const spans = [];
  for (const time of times) {
    const start = Math.max(0, time - before);
    const end = Math.min(duration, time + after);
    const last = spans.at(-1);
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else if (end - start > 0.05) spans.push({ start, end, time });
  }
  return spans;
}

/** "0m42s", for the name of an extract: short, sorts well, and safe in a file name. */
export function partName(time) {
  const whole = Math.max(0, Math.floor(time));
  return `${Math.floor(whole / 60)}m${String(whole % 60).padStart(2, '0')}s`;
}
