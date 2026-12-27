import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { gh } from './gql.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const repository = 'EMBLEM-NLP/gh-projects-mcp';
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const time = z.string().datetime({ offset: true });
const toolNames = () => z.array(z.string().regex(/^gh_[a-z0-9_]{1,100}$/)).max(500)
  .refine(names => new Set(names).size === names.length, 'Duplicate tool names');

function checkout() {
  const git = (...args) => execFileSync('git', args, {
    cwd: root, encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
  try {
    // Never identify a parent repository as the running package.
    if (git('rev-parse', '--show-prefix') !== '') return {};
    return {
      commit: git('rev-parse', 'HEAD'),
      dirty: Boolean(git('status', '--porcelain', '--untracked-files=no')),
    };
  } catch { return {}; }
}

export function captureRuntime(env, local) {
  const pinned = sha.safeParse(env.GH_PROJECTS_BUILD_SHA).data;
  const git = sha.safeParse(local.commit).data;
  const conflict = Boolean(pinned && git && pinned !== git);
  return {
    commit: conflict ? null : git ?? pinned ?? null,
    source: conflict ? 'conflict' : git ? 'checkout' : pinned ? 'build' : 'unknown',
    trackedChanges: local.dirty ?? null,
    builtAt: time.safeParse(env.GH_PROJECTS_BUILT_AT).data ?? null,
    deployedAt: time.safeParse(env.GH_PROJECTS_DEPLOYED_AT).data ?? null,
  };
}

// Capture once per process, including when HTTP constructs a server per request.
const runtime = Object.freeze(captureRuntime(process.env, checkout()));

export function deploymentDrift(snapshot, run = gh) {
  const result = { repository, branch: 'main', commit: snapshot.commit,
    main: null, status: 'unknown', checkedAt: new Date().toISOString() };
  if (!snapshot.commit) return { ...result, reason: snapshot.source === 'conflict' ? 'revision_conflict' : 'revision_unknown' };
  try {
    const response = run('api', '/repos/' + repository + '/commits/main');
    result.main = sha.parse(JSON.parse(response.stdout).sha);
  } catch {
    return { ...result, reason: 'main_unavailable' };
  }
  result.status = snapshot.commit !== result.main ? 'different' :
    snapshot.trackedChanges ? 'modified' : 'same_commit';
  return result;
}

export function inventory(registry, { surface, observed, restricted } = {}) {
  const registered = Object.keys(registry).sort();
  const exposed = registered.filter(name => registry[name].enabled);
  const disabled = registered.filter(name => !registry[name].enabled);
  return {
    registered, exposed, restricted: disabled,
    counts: { registered: registered.length, exposed: exposed.length, restricted: disabled.length },
    client: observed === undefined ? null : {
      surface, evidence: 'caller-supplied', exposed: observed, restricted: restricted ?? null,
      missing: exposed.filter(name => !observed.includes(name)),
      extra: observed.filter(name => !exposed.includes(name)),
    },
  };
}

export function registerDeploymentTools(server, { version, transport }) {
  const result = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
  const annotations = { readOnlyHint: true, destructiveHint: false };
  server.registerTool('gh_runtime_version', {
    description: 'Report startup revision, server version, transport and optional build and deployment timestamps. Null means unavailable.',
    inputSchema: {}, annotations,
  }, () => result({ version, transport, ...runtime, dispatchPolicy: server.dispatchPolicy }));
  server.registerTool('gh_tool_inventory', {
    description: 'List registered, exposed and disabled server tools. Optionally supply a client surface and complete observed names plus known policy restrictions. Missing names do not imply policy denial.',
    inputSchema: {
      surface: z.enum(['chatgpt', 'dot', 'bridge', 'other']).optional(),
      observed: toolNames().optional(), restricted: toolNames().optional(),
    }, annotations,
  }, input => {
    if ((input.surface === undefined) !== (input.observed === undefined) ||
        (input.restricted && !input.observed)) {
      return { ...result('Supply surface and observed together for client evidence.'), isError: true };
    }
    // The pinned SDK filters this registry by enabled for tools/list.
    // Integration tests compare both results, including disabled registrations.
    return result({ ...inventory(server._registeredTools, input), dispatchPolicy: server.dispatchPolicy,
      deniedOperations: server.deniedOperations });
  });
  server.registerTool('gh_deployment_drift', {
    description: 'Compare the running revision with EMBLEM-NLP/gh-projects-mcp main via a read-only GitHub request. Different does not imply behind.',
    inputSchema: {}, annotations,
  }, () => result(deploymentDrift(runtime)));
}
