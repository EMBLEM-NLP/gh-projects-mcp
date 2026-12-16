// Offline acceptance check; it does not authenticate, dispatch or grant access.
// Input must be actual tools/list, gh_preflight and runtime receipts collected
// independently on each surface, not reconstructed from the source manifest.
import { readFileSync } from 'node:fs';
import { POLICY_ID, routineWrites, conditionalTool } from './project-operation-policy.mjs';

const manifest = JSON.parse(readFileSync(new URL('../contracts/tools.json', import.meta.url)));
const surfaces = ['chatgpt','codex','codex-cloud','dot'];
function normalized(value, key) {
  if (Array.isArray(value)) {
    const values = value.map(v => normalized(v));
    return ['required','enum'].includes(key) ? values.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))) : values;
  }
  if (!value || typeof value !== 'object') return value;
  // Descriptive annotations may differ by client; validation semantics may not.
  const isPropertyMap = ['properties','patternProperties','$defs','definitions'].includes(key);
  return Object.fromEntries(Object.keys(value).filter(k => isPropertyMap || !['description','title','$schema'].includes(k))
    .sort().map(k => [k,normalized(value[k],k)]));
}
const same = (a,b) => JSON.stringify(normalized(a)) === JSON.stringify(normalized(b));
const sorted = xs => [...xs].sort();
export function compareHosted(expected, served, preflight) {
  const tools = served?.result?.tools ?? served?.tools;
  if (!Array.isArray(tools) || served.nextCursor || served.result?.nextCursor) throw Error('Supply all tools/list pages.');
  const byName = new Map(tools.map(t=>[t.name,t]));
  if (byName.size !== tools.length || tools.some(t=>typeof t.name!=='string'||!t.name)) throw Error('Invalid or duplicate tool names.');
  const missing=[], extra=[], missingInputs=[], schemaDrift=[], warnings=[];
  for (const tool of expected.tools) {
    const live = byName.get(tool.name);
    if (!live) { missing.push(tool.name); continue; }
    for (const key of Object.keys(tool.inputSchema.properties ?? {}))
      if (!Object.hasOwn(live.inputSchema?.properties ?? {},key)) missingInputs.push(tool.name+'.'+key);
    if (!same(live.inputSchema,tool.inputSchema) || !same(live.outputSchema,tool.outputSchema)) schemaDrift.push(tool.name);
  }
  for (const name of byName.keys()) if (!expected.tools.some(t=>t.name===name)) extra.push(name);
  const policy = preflight?.dotBridge ?? preflight?.projectOperationPolicy;
  if (policy?.policy !== POLICY_ID) warnings.push('Scoped approval profile not verified: '+POLICY_ID);
  if (!Array.isArray(policy?.routineWrites) || !same(sorted(policy.routineWrites),sorted(routineWrites)))
    warnings.push('Routine operation profile differs from the candidate');
  if (!same(policy?.conditionalApproval,{tool:conditionalTool,parameter:'apply',equals:true,otherwise:'readOnly',bind:['parentNodeId','childNodeId']}))
    warnings.push('Exact-pair conditional approval not verified');
  if (policy?.destructiveWrites !== 'locked') warnings.push('Destructive-write lock not verified');
  return {expected:expected.tools.length,served:byName.size,missing,extra,missingInputs,schemaDrift,warnings,
    reviewRequired:!!(missing.length+extra.length+missingInputs.length+schemaDrift.length+warnings.length)};
}
export function verifySurface({surface, served, preflight, runtime, expectedRevision}) {
  if (!surfaces.includes(surface)) throw Error('Specify an independent client surface');
  if (!/^[0-9a-f]{40}$/.test(expectedRevision ?? '')) throw Error('Supply the expected full Git revision');
  const result = compareHosted(manifest,served,preflight);
  const readiness = ['rest','graphql','projectsRead','projectsWrite','issuePr'].every(k=>preflight?.[k]==='ready') && preflight?.details?.live===true;
  const revisionMatched = runtime?.commit===expectedRevision && runtime?.version===manifest.serverVersion && runtime?.trackedChanges!==true;
  if (!readiness) result.warnings.push('Fresh live backend preflight not verified');
  if (!revisionMatched) result.warnings.push('Runtime revision/version not verified');
  return {surface,expectedRevision,revisionMatched,readiness,...result,
    reviewRequired:result.reviewRequired||!readiness||!revisionMatched,
    // Even a clean receipt is NOT proof that approval dispatch or denial works.
    liveMutationAcceptance:'not-tested-by-this-check'};
}
