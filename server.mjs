#!/usr/bin/env node
/**
 * gh-projects-mcp — stdio entrypoint (Claude Code, Codex CLI/Desktop, and
 * any MCP client that can launch a local subprocess).
 *
 * All tool/domain registration lives in lib/server-factory.mjs so this file
 * and the remote HTTP entrypoint (lib/http-transport.mjs / server-http.mjs,
 * #60) connect the exact same `McpServer` to different transports — no
 * remote-only tool implementation.
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createMcpServer } from './lib/server-factory.mjs';
import { listGitHubMcpProjects } from './lib/github-mcp-project-list.mjs';

const listProjects = process.env.GH_PROJECTS_LIST_BACKEND === 'github-mcp'
  ? (owner) => listGitHubMcpProjects(owner, { token: process.env.GH_PROJECTS_TOKEN })
  : undefined;
const server = createMcpServer({ transport: 'stdio', listProjects });
const transport = new StdioServerTransport();
await server.connect(transport);
