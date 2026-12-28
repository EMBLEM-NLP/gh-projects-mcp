import { z } from 'zod';
import { gql } from './gql.mjs';

import { exportProject as exportProjectCore } from './project-export-core.mjs';
export { projectQuery, pageQuery } from './project-export-core.mjs';

// Production wrapper retains default native transport; shared core requires explicit reader.
export function exportProject(input, request = gql) {
  return exportProjectCore(input, request);
}

export function registerProjectExportTools(server) {
  server.registerTool('gh_project_export', {
    description: 'Read all pages of project field definitions, views, status updates and items with status, parent and progress. JSON or CSV. Fails on pagination gaps. Excludes private content unavailable to the viewer.',
    inputSchema: {
      owner: z.string().regex(/^[a-zA-Z0-9_-]+$/),
      number: z.number().int().positive().max(2147483647),
      archive: z.enum(['active','archived','all']).default('active'),
      pageSize: z.number().int().min(1).max(100).default(50),
      statusField: z.string().min(1).max(100).default('Status'),
      format: z.enum(['json','csv']).default('json'),
    },
    annotations: {readOnlyHint:true, destructiveHint:false, idempotentHint:true, openWorldHint:true},
  }, async input => {
    try {
      return {content:[{type:'text', text:await exportProject(input)}]};
    } catch (error) {
      return {isError:true, content:[{type:'text', text:error.message}]};
    }
  });
}
