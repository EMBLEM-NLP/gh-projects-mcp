// Shared shipped MCP boundary. No grant, proposal, environment override or
// authenticated-person inference. Discovery is intentionally independent.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

const reads = new Set([
  'gh_auth_status', 'gh_deployment_drift', 'gh_issue_inspect', 'gh_issue_list',
  'gh_pr_list', 'gh_preflight', 'gh_project_access', 'gh_project_field_list',
  'gh_project_issue_fields', 'gh_project_item_list', 'gh_project_item_scope',
  'gh_project_list', 'gh_project_snapshot', 'gh_project_view', 'gh_project_views_list',
  'gh_project_workflow_list', 'gh_project_workflow_view', 'gh_resource_links',
  'gh_runtime_version', 'gh_status_update_list', 'gh_tool_inventory',
]);

// Review this pin together with the allowlist on any contract revision.
// Missing, malformed and unreviewed assets all lock every backend handler.
function loadContract() {
  try {
    const source = readFileSync(new URL('../contracts/tools.json', import.meta.url), 'utf8')
      .replaceAll('\r\n', '\n');
    if (createHash('sha256').update(source).digest('hex') !==
        '421259e206897a378e302e2ffb410b0d51bef8cb95ae6e66d437fbc72f0fffab') return null;
    const { tools } = JSON.parse(source);
    return new Map(tools.map(t => [t.name, t.inputSchema.properties]));
  } catch { return null; }
}

const unavailable = Object.freeze({ mode: 'unavailable', allowed: 0, denied: 61, writes: false });
const readOnly = Object.freeze({ mode: 'read-only', allowed: 21, denied: 40, writes: false });

export class ReadOnlyMcpServer extends McpServer {
  #contract = loadContract();
  #policy = unavailable;
  #sealed = false;
  #bindings = new Map();

  // Replace excluded callbacks at registration. They never enter the SDK's
  // tool table, even if an annotation says readOnlyHint or apply is omitted.
  #wrap(name, handler) {
    if (this.#sealed) throw Error('Shipped tool catalog is closed');
    const read = reads.has(name) ? handler : null;
    const guarded = async (args, extra) => {
      const policy = this.#policy;
      if (policy === unavailable || !read || !this.#knownInputs(name,args)) {
        const code = policy === unavailable ? 'POLICY_UNAVAILABLE' : 'OPERATION_DENIED';
        return { isError: true, content: [{ type: 'text', text: JSON.stringify({code, dispatchPolicy:policy}) }] };
      }
      return read(args,extra);
    };
    this.#bindings.set(name, guarded);
    return guarded;
  }

  tool(name, ...parts) {
    const handler = parts.pop();
    return super.tool(name, ...parts, this.#wrap(name, handler));
  }

  registerTool(name, config, handler) {
    return super.registerTool(name, config, this.#wrap(name, handler));
  }

  #knownInputs(name,args) {
    const properties = this.#contract?.get(name);
    return properties && (args === undefined || (args !== null && typeof args === 'object' &&
      !Array.isArray(args) && Object.keys(args).every(k => Object.hasOwn(properties,k))));
  }

  // The pinned SDK otherwise strips unrecognized keys before the callback.
  // This check is additional to registration denial, never a write grant.
  async validateToolInput(tool, args, name) {
    if (this.#policy === readOnly && reads.has(name) && !this.#knownInputs(name,args)) {
      throw Error('Unsupported read arguments');
    }
    return super.validateToolInput(tool,args,name);
  }

  sealCatalog() {
    this.#sealed = true;
    const names = Object.keys(this._registeredTools);
    // SDK registration handles normally allow callback replacement and
    // renaming. Keep enable/disable, but pin name -> guarded callback.
    for (const name of names) {
      const tool = this._registeredTools[name];
      if (!this.#bindings.has(name) || tool.handler !== this.#bindings.get(name)) {
        throw Error('Unprotected tool registration');
      }
      Object.defineProperty(tool, 'handler', {writable:false, configurable:false});
    }
    Object.freeze(this._registeredTools);
    if (names.length === 61 && this.#contract?.size === 61 && reads.size === 21 &&
        names.every(name => this.#contract.has(name)) &&
        [...reads].every(name => this.#contract.has(name))) this.#policy = readOnly;
    return this;
  }

  get deniedOperations() {
    return Object.keys(this._registeredTools)
      .filter(name => this.#policy === unavailable || !reads.has(name)).sort();
  }

  get dispatchPolicy() { return this.#policy; }
}
