#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import process from 'node:process';

const usage = 'Usage: node scripts/project-completion-evidence.mjs --current snapshot.json [--previous snapshot.json] [--evidence evidence.json] [--check]';
const dispositions = new Set(['verified', 'partial', 'unverified', 'superseded']);
const terminalStates = new Set(['closed', 'merged']);
const lower = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
function fail(message) { throw new Error(message); }
function text(value) { return typeof value === 'string' && value.trim() ? value : null; }
function sourceUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !!u.hostname && !u.username && !u.password;
  } catch { return false; }
}
function timestamp(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value) && Number.isFinite(Date.parse(value));
}
function terminal(item) {
  return [lower(item.projectStatus) === 'done' ? 'project_done' : null,
    terminalStates.has(lower(item.repositoryState)) ? 'repository_' + lower(item.repositoryState) : null].filter(Boolean);
}
function loadSnapshot(input) {
  const pages = Array.isArray(input) ? input : [input];
  if (!pages.length) fail('At least one unfiltered project snapshot page is required.');
  const projectId = text(pages[0]?.project?.id);
  if (!projectId) fail('Expected project.id in a gh_project_snapshot response.');
  const total = pages[0]?.items?.githubConnectionTotalCount;
  if (!Number.isInteger(total) || total < 0) fail('Snapshot total count is missing.');
  const items = new Map();
  const cursors = new Set();
  for (const [index, page] of pages.entries()) {
    const section = page?.items;
    const more = index < pages.length - 1;
    if (page?.project?.id !== projectId || section?.query !== null || !Array.isArray(section.nodes)
      || section.returnedCount !== section.nodes.length || section.githubConnectionTotalCount !== total
      || section.hasNextPage !== more || (more ? !text(section.nextCursor) : section.nextCursor != null)) {
      fail('Expected all unfiltered pages, in order, from a single Project. Recapture them if the total changed.');
    }
    if (more && cursors.has(section.nextCursor)) fail('Repeated continuation cursor.');
    if (more) cursors.add(section.nextCursor);
    for (const row of section.nodes) {
      if (!text(row?.id) || items.has(row.id) || typeof row.archived !== 'boolean'
        || !['ISSUE', 'PULL_REQUEST', 'DRAFT_ISSUE', 'REDACTED'].includes(row.type)) {
        fail('Missing, unsupported or duplicate project item.');
      }
      const state = text(row.content?.state);
      const visibilityGap = row.type === 'REDACTED' || (row.type !== 'DRAFT_ISSUE' && !state);
      items.set(row.id, {
        id: row.id, type: row.type, archived: row.archived,
        contentId: text(row.content?.id), url: sourceUrl(row.content?.url) ? row.content.url : null,
        projectStatus: text(row.status?.name), repositoryState: state,
        visibilityGap,
      });
    }
  }
  if (items.size !== total) fail('Snapshot is incomplete; capture every page before auditing.');
  return { projectId, items };
}
function loadEvidence(input) {
  if (input?.schemaVersion !== 1 || !Array.isArray(input.records)) fail('Expected evidence schemaVersion 1 and a records array.');
  const records = new Map();
  for (const rec of input.records) {
    if (!text(rec?.itemId) || !dispositions.has(rec.disposition) || !text(rec.summary)
      || !Array.isArray(rec.links) || !rec.links.every(sourceUrl) || records.has(rec.itemId)) fail('Invalid or duplicate completion evidence record.');
    if (rec.disposition !== 'unverified' && rec.links.length === 0) fail('Concrete evidence or a replacement link is required for this disposition.');
    const transition = rec.transition ?? null;
    if (transition && (!sourceUrl(transition.source) || (!text(transition.actor) && !timestamp(transition.occurredAt))
      || (transition.actor != null && !text(transition.actor)) || (transition.occurredAt != null && !timestamp(transition.occurredAt)))) {
      fail('An actor or UTC event timestamp must include a source link.');
    }
    records.set(rec.itemId, { disposition: rec.disposition, summary: rec.summary, links: rec.links,
      transition: transition ? { source: transition.source, actor: text(transition.actor), occurredAt: transition.occurredAt ?? null } : null });
  }
  return records;
}
function buildReport(now, previous, evidence) {
  if (previous && previous.projectId !== now.projectId) fail('Snapshots belong to different Projects.');
  const audit = [];
  const changes = [];
  for (const item of now.items.values()) {
    const prior = previous?.items.get(item.id);
    const currentTerminal = terminal(item);
    const priorTerminal = prior ? terminal(prior) : [];
    // A past receipt must not verify a new close, a move back to Done, or replacement content.
    const staleEvidence = Boolean(prior && (prior.contentId !== item.contentId ||
      currentTerminal.some(reason => !priorTerminal.includes(reason))));
    const evidenceRecord = evidence.get(item.id) ?? null;
    if (currentTerminal.length || item.visibilityGap) {
      audit.push({ ...item, completionSignals: currentTerminal,
        disposition: item.visibilityGap ? 'visibility_gap'
          : evidenceRecord ? staleEvidence ? 'needs_evidence_review' : evidenceRecord.disposition : 'missing',
        evidence: evidenceRecord });
    }
    if (!previous) continue;
    if (!prior) changes.push({ itemId: item.id, kind: 'added', current: item });
    else {
      const fields = ['type', 'archived', 'contentId', 'projectStatus', 'repositoryState'];
      const changesForItem = Object.fromEntries(fields.filter(field => prior[field] !== item[field])
        .map(field => [field, { from: prior[field], to: item[field] }]));
      if (Object.keys(changesForItem).length) changes.push({ itemId: item.id, kind: 'changed', fields: changesForItem });
    }
  }
  if (previous) for (const item of previous.items.values()) {
    if (!now.items.has(item.id)) changes.push({ itemId: item.id, kind: 'absent_from_current_snapshot' });
  }
  const counts = Object.fromEntries([...dispositions, 'missing', 'needs_evidence_review', 'visibility_gap']
    .map(name => [name, audit.filter(row => row.disposition === name).length]));
  return { schemaVersion: 1, projectId: now.projectId, compared: !!previous, items: now.items.size,
    audited: audit.length, counts, changes, audit, evidenceOutsideSnapshot: [...evidence.keys()].filter(id => !now.items.has(id)) };
}
async function json(file) { return JSON.parse(await readFile(file, 'utf8')); }
async function main(args) {
  if (args.length === 1 && args[0] === '--help') { process.stdout.write(usage + '\n'); return; }
  const options = {};
  for (let i = 0; i < args.length; i += 1) {
    const key = args[i];
    if (Object.hasOwn(options, key) || !['--current', '--previous', '--evidence', '--check'].includes(key)) fail(usage);
    if (key === '--check') options[key] = true;
    else {
      const path = args[++i];
      if (!path || path.startsWith('--')) fail(usage);
      options[key] = path;
    }
  }
  if (!options['--current']) fail(usage);
  const current = loadSnapshot(await json(options['--current']));
  const previous = options['--previous'] ? loadSnapshot(await json(options['--previous'])) : null;
  const evidence = options['--evidence'] ? loadEvidence(await json(options['--evidence'])) : new Map();
  const report = buildReport(current, previous, evidence);
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (options['--check'] && (report.audit.some(row => !['verified', 'superseded'].includes(row.disposition))
    || report.evidenceOutsideSnapshot.length)) process.exitCode = 1;
}

main(process.argv.slice(2)).catch(error => { process.stderr.write(error.message + '\n'); process.exitCode = 2; });

