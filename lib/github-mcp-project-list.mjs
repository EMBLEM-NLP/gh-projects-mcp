import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { redactSecrets } from './runtime-capabilities.mjs';

const ENDPOINT = 'https://api.githubcopilot.com/mcp/x/projects/readonly';
const REQUEST_OPTIONS = { timeout: 15000 };

function timestamp(value) {
  // GitHub's MCP server serializes absent timestamps with Go's zero time.
  return value && !value.startsWith('0001-01-01T') ? value : null;
}

function normalizeProject(project, login, ownerType) {
  if (typeof project?.node_id !== 'string' || !project.node_id
    || !Number.isSafeInteger(project.number) || project.number < 1
    || typeof project.title !== 'string') {
    throw new Error('Unexpected project in GitHub MCP response.');
  }

  const namespace = ownerType === 'org' ? 'orgs' : 'users';
  return {
    id: project.node_id,
    number: project.number,
    title: project.title,
    shortDescription: project.short_description ?? null,
    readme: null,
    closed: timestamp(project.closed_at) !== null,
    public: project.public ?? false,
    url: `https://github.com/${namespace}/${encodeURIComponent(login)}/projects/${project.number}`,
    createdAt: timestamp(project.created_at),
    updatedAt: timestamp(project.updated_at),
  };
}

async function resolveProjectOwner(owner, fetchRequest, authHeaders) {
  const response = await fetchRequest(`https://api.github.com/users/${encodeURIComponent(owner)}`, {
    headers: { ...authHeaders, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(REQUEST_OPTIONS.timeout),
  });
  if (!response.ok) throw new Error(`GitHub owner lookup failed (HTTP ${response.status}).`);

  const account = await response.json();
  if (typeof account?.login !== 'string' || !account.login
    || !['Organization', 'User'].includes(account.type)) {
    throw new Error('Unexpected GitHub owner metadata.');
  }
  return { login: account.login, ownerType: account.type === 'Organization' ? 'org' : 'user' };
}

export async function listGitHubMcpProjects(owner, {
  token,
  fetchRequest = globalThis.fetch,
} = {}) {
  if (!token) throw new Error('GH_PROJECTS_LIST_BACKEND=github-mcp requires GH_PROJECTS_TOKEN.');

  const authHeaders = { Authorization: `Bearer ${token}` };
  const request = (input, init) => fetchRequest(input, { ...init, redirect: 'error' });
  const client = new Client({ name: 'gh-projects-mcp', version: '1.0.0' });

  try {
    // The hosted MCP server tries both owner routes when owner_type is absent.
    // GitHub may return the same board from both routes with different labels.
    const { login, ownerType } = await resolveProjectOwner(owner, request, authHeaders);
    const transport = new StreamableHTTPClientTransport(new URL(ENDPOINT), {
      requestInit: { headers: authHeaders },
      fetch: request,
    });
    await client.connect(transport, REQUEST_OPTIONS);

    const projects = [];
    const cursors = new Set();
    let after;
    do {
      const result = await client.callTool({
        name: 'projects_list',
        arguments: {
          method: 'list_projects',
          owner: login,
          owner_type: ownerType,
          perPage: 50,
          ...(after ? { after } : {}),
        },
      }, undefined, REQUEST_OPTIONS);
      const text = result.content.find(item => item.type === 'text')?.text;
      if (result.isError) throw new Error(text || 'projects_list failed.');

      const payload = result.structuredContent ?? JSON.parse(text ?? 'null');
      const page = payload?.projects === null ? [] : payload?.projects;
      const pageInfo = payload?.pageInfo;
      if (!Array.isArray(page) || typeof pageInfo?.hasNextPage !== 'boolean') {
        throw new Error('Unexpected projects_list response.');
      }
      projects.push(...page.map(project => normalizeProject(project, login, ownerType)));
      after = pageInfo.hasNextPage ? pageInfo.nextCursor : undefined;
      if (pageInfo.hasNextPage) {
        if (typeof after !== 'string' || !after || cursors.has(after)) {
          throw new Error('projects_list did not return a new pagination cursor.');
        }
        cursors.add(after);
      }
    } while (after);
    return { projects, totalCount: projects.length };
  } catch (error) {
    throw new Error(`GitHub Projects MCP: ${redactSecrets(error?.message ?? error, [token])}`);
  } finally {
    await client.close();
  }
}
