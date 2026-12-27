// Disconnected synthetic observations only. MATCH says nothing about the source,
// freshness, approval or execution of the proposed title change.
import { isDeepStrictEqual as same } from 'node:util';

function requireEvidence(ok) {
  if (!ok) throw Error('Incomplete iteration evidence');
}

function record(value, keys) {
  const names = keys.split(' ');
  requireEvidence(value && Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === names.length && names.every(key => {
      const d = Object.getOwnPropertyDescriptor(value, key);
      return d?.enumerable && Object.hasOwn(d, 'value');
    }));
}

const positive = n => Number.isInteger(n) && n > 0 && n <= 2147483647;
const identifier = x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(x);
const title = x => typeof x === 'string' && x.trim().length > 0;

function day(value) {
  requireEvidence(typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && !value.startsWith('0000'));
  const ms = Date.parse(value);
  requireEvidence(new Date(ms).toISOString() === value + 'T00:00:00.000Z');
  return ms / 86400000;
}

// Normalized observations use ISO weekday numbering and ascending periods.
// Breaks and custom durations are allowed. A break cannot cover an overlap.
function observe(target, snapshot, expectedTitle) {
  record(snapshot, 'projectId fieldId complete configuration active archived');
  requireEvidence(snapshot.projectId === target.projectId && snapshot.fieldId === target.fieldId &&
    snapshot.complete === true);
  const config = snapshot.configuration;
  record(config, 'duration startDay completedIterations iterations');
  requireEvidence(positive(config.duration) && positive(config.startDay) && config.startDay <= 7);
  const periods = new Set();
  let end = -Infinity;
  let selected = -1;
  for (const group of [config.completedIterations, config.iterations]) {
    requireEvidence(Array.isArray(group));
    for (const [index, period] of group.entries()) {
      record(period, 'id title startDate duration');
      requireEvidence(identifier(period.id) && !periods.has(period.id) &&
        title(period.title) && positive(period.duration));
      periods.add(period.id);
      const start = day(period.startDate);
      requireEvidence(start >= end);
      end = start + period.duration;
      requireEvidence(end <= day('9999-12-31') + 1);
      if (period.id === target.iterationId) {
        requireEvidence(group === config.iterations && period.title === expectedTitle);
        selected = index;
      }
    }
  }
  requireEvidence(selected >= 0);

  // Explicit null means a complete observation of an unassigned field.
  // A missing value or a truncated field list cannot stand in for null.
  const items = new Set();
  for (const archive of ['active', 'archived']) {
    const connection = snapshot[archive];
    record(connection, 'complete totalCount nodes');
    requireEvidence(connection.complete === true && Array.isArray(connection.nodes) &&
      connection.totalCount === connection.nodes.length);
    for (const item of connection.nodes) {
      record(item, 'id isArchived fieldId complete iterationId');
      requireEvidence(identifier(item.id) && /^PVTI_.+/.test(item.id) && !items.has(item.id) &&
        item.isArchived === (archive === 'archived') && item.fieldId === target.fieldId &&
        item.complete === true && (item.iterationId === null ||
          (periods.has(item.iterationId) && item.iterationId !== target.iterationId)));
      items.add(item.id);
    }
  }
  return selected;
}

export function compareIterationEvidence(target, before, after) {
  try {
    record(target, 'projectId fieldId iterationId beforeTitle afterTitle');
    requireEvidence(identifier(target.projectId) && /^PVT_.+/.test(target.projectId) &&
      identifier(target.fieldId) && /^PVTIF_.+/.test(target.fieldId) &&
      identifier(target.iterationId) && title(target.beforeTitle) && title(target.afterTitle) &&
      target.beforeTitle !== target.afterTitle);
    const selected = observe(target, before, target.beforeTitle);
    requireEvidence(observe(target, after, target.afterTitle) === selected);
    const expected = structuredClone(before);
    expected.configuration.iterations[selected].title = target.afterTitle;
    return same(expected, after) ? 'MATCH' : 'UNKNOWN';
  } catch {
    return 'UNKNOWN';
  }
}
