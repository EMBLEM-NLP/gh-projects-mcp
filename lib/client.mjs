// Public JS SDK: one MCP client for both supported transports. No direct GitHub
// implementation, and no entitlement here can grant GitHub permissions.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { projectsHttpFetch } from './client-http-retry.mjs';
import { approvalMetadata } from './approval-contract.mjs';
export { verifySurface } from './surface-parity.mjs';

const contract = JSON.parse(readFileSync(new URL('../contracts/tools.json', import.meta.url), 'utf8'));
const byName = new Map(contract.tools.map(t => [t.name, t]));
// Private export needs a separate owner-only contract. Neither SDK approval nor
// a permissive legacy server may turn it into a normal read or write.
const privateExport = 'gh_project_export';
const read = new Set([
  'gh_auth_status','gh_deployment_drift','gh_issue_inspect','gh_issue_list','gh_pr_list','gh_preflight',
  'gh_project_access','gh_project_field_list','gh_project_issue_fields',
  'gh_project_item_list','gh_project_item_scope','gh_project_list','gh_project_snapshot','gh_project_view',
  'gh_project_views_list','gh_project_workflow_list','gh_project_workflow_view','gh_resource_links',
  'gh_runtime_version','gh_status_update_list','gh_tool_inventory',
]);
function staticRead(name) {
  const t = byName.get(name);
  return read.has(name) && !!t && !t.conditionalApproval && !t.confirmationRequired && !t.destructive;
}
function normalize(x) {
  if (Array.isArray(x)) return x.map(normalize);
  if (!x || typeof x !== 'object') return x;
  return Object.fromEntries(Object.keys(x).sort().map(k => [k, normalize(x[k])]));
}
const same = (a,b) => JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
function freeze(x) { if (x && typeof x === 'object') { Object.values(x).forEach(freeze); Object.freeze(x); } return x; }
function snapshot(args) {
  if (!args || typeof args !== 'object' || Array.isArray(args) || ![Object.prototype, null].includes(Object.getPrototypeOf(args))) throw new TypeError('Tool arguments must be a JSON object');
  // JSON round-trip binds the approval and the actual call to the same payload.
  return freeze(JSON.parse(JSON.stringify(args)));
}
export function describeTool(name) {
  const t = byName.get(name);
  if (!t) throw new Error('Unknown tool in committed contract');
  return structuredClone({ ...t, access: name === privateExport ? 'locked' :
    t.conditionalApproval ? 'conditional' : read.has(name) ? 'read' : 'approval-required' });
}
export function toolCatalog() { return contract.tools.map(t => describeTool(t.name)); }
export function requiresApproval(name, args) {
  const t = describeTool(name);
  if (t.conditionalApproval) {
    const {parameter, bind} = t.conditionalApproval;
    if (Object.hasOwn(args,parameter) && typeof args[parameter] !== 'boolean') throw new TypeError('Invalid conditional approval parameter');
    if (!bind.every(k => typeof args[k] === 'string' && args[k].length > 0)) throw new Error('Conditional approval requires exact bound IDs');
    return args[parameter] === true;
  }
  if (t.confirmationRequired && args.confirm !== true) throw new Error('Explicit confirm:true is required by the existing tool contract');
  return t.access !== 'read';
}
async function listAll(client) {
  const tools = [], seen = new Set(); let cursor;
  do {
    const page = await client.listTools(cursor ? {cursor} : {});
    if (!Array.isArray(page.tools)) throw new Error('Invalid remote tool inventory');
    tools.push(...page.tools);
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor)) throw new Error('Repeated tools/list cursor');
    if (cursor) seen.add(cursor);
    if (tools.length > 1000 || seen.size > 100) throw new Error('Tool inventory limit exceeded');
  } while (cursor);
  return tools;
}
export async function assertClientContract(client) {
  const live = await listAll(client);
  if (live.length !== contract.toolCount || new Set(live.map(t => t.name)).size !== live.length) throw new Error('Tool inventory differs from the committed contract');
  for (const t of live) {
    const expected = byName.get(t.name);
    const current = { description: t.description ?? '', inputSchema: t.inputSchema, outputSchema: t.outputSchema, ...approvalMetadata(t) };
    if (!expected || !same(current, {description:expected.description,inputSchema:expected.inputSchema,outputSchema:expected.outputSchema,
      confirmationRequired:expected.confirmationRequired,destructive:expected.destructive,conditionalApproval:expected.conditionalApproval})) {
      throw new Error('Live tool schema or approval policy differs from the committed contract');
    }
  }
  return toolCatalog();
}
// Adapter is also injectable for hosts that own transport lifecycle and consent.
export function projectsClient(client, { coalesceReads = false } = {}) {
  // Owned HTTP sessions have exactly one endpoint and bearer identity. Don't
  // share reads across sessions or external host-managed lifecycle adapters.
  const inflight = new Map();
  let inventory;
  function list() {
    if (!coalesceReads) return assertClientContract(client);
    if (!inventory) {
      inventory = assertClientContract(client);
      const clear = () => { inventory = undefined; };
      inventory.then(clear, clear);
    }
    return inventory;
  }
  async function perform(name, bound, approve) {
    await list();
    if (requiresApproval(name, bound)) {
      if (typeof approve !== 'function' || await approve(Object.freeze({name, arguments:bound})) !== true) throw new Error('Exact-call approval required');
    }
    // Reuse the same immutable JSON payload. Do not synthesize confirm/apply.
    return client.callTool({name, arguments:bound});
  }
  return Object.freeze({
    list: async () => structuredClone(await list()),
    async call(name, args = {}, { approve } = {}) {
      // A local approval cannot authorize private file export, even on older servers.
      if (name === privateExport) throw new Error('Private export is locked in the SDK');
      const bound = snapshot(args);
      if (!coalesceReads || !staticRead(name)) return perform(name, bound, approve);
      const key = JSON.stringify([name, normalize(bound)]);
      if (!inflight.has(key)) {
        const task = perform(name, bound, approve);
        inflight.set(key, task);
        const clear = () => { inflight.delete(key); };
        task.then(clear, clear);
      }
      return structuredClone(await inflight.get(key));
    },
    close: () => client.close(),
  });
}
export async function connectProjects({ url, token, env = process.env } = {}) {
  let transport;
  if (url) {
    const endpoint = new URL(url);
    const loopback = ['localhost','127.0.0.1','[::1]'].includes(endpoint.hostname);
    if (endpoint.username || endpoint.password || endpoint.hash || endpoint.search ||
        !(endpoint.protocol === 'https:' || (endpoint.protocol === 'http:' && loopback))) throw new Error('Remote MCP URL must use HTTPS (HTTP allowed for loopback) without credentials, query or fragment');
    if (typeof token !== 'string' || !/^\S+$/.test(token)) throw new Error('A remote bearer credential is required');
    transport = new StreamableHTTPClientTransport(endpoint, {
      requestInit: { headers: { Authorization: `Bearer ${token}` }, redirect: 'error' },
      fetch: projectsHttpFetch(staticRead),
    });
  } else {
    transport = new StdioClientTransport({ command:process.execPath, args:[fileURLToPath(new URL('../server.mjs',import.meta.url))],
      env:Object.fromEntries(Object.entries(env).filter(([,v])=>typeof v==='string')), stderr:'pipe' });
  }
  const client = new Client({ name:'gh-projects-sdk',version:contract.serverVersion });
  try { await client.connect(transport); await assertClientContract(client); return projectsClient(client, { coalesceReads: !!url }); }
  catch (error) { await client.close().catch(()=>{}); throw error; }
}
