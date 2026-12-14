import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function compareHosted(expected, served, preflight) {
  const tools = served.result?.tools ?? served.tools;
  if (!Array.isArray(tools) || served.nextCursor || served.result?.nextCursor) throw Error('Supply all tools/list pages.');
  const byName = new Map(tools.map(t=>[t.name,t]));
  if (byName.size !== tools.length || tools.some(t=>!t.name)) throw Error('Invalid or duplicate tool names.');
  const missing=[], extra=[], missingInputs=[];
  for(const tool of expected.tools) {
    const live=byName.get(tool.name);
    if(!live) missing.push(tool.name);
    else for(const key of Object.keys(tool.inputSchema.properties ?? {})){
      if(!Object.hasOwn(live.inputSchema?.properties ?? {},key)) missingInputs.push(tool.name+'.'+key);
    }
  }
  for (const name of byName.keys()) if(!expected.tools.some(t=>t.name===name))extra.push(name);
  const policy=preflight?.dotBridge;
  const warnings=[];
  if(!policy?.policy)warnings.push('Bridge policy unavailable');
  const link=byName.get('gh_subissue_link');
  if(link && link.inputSchema?.properties?.apply?.type !== 'boolean')warnings.push('Missing explicit sub-issue preview control');
  if(policy?.routineWrites?.includes('gh_subissue_link')) warnings.push('Review dual-mode write allowlisting');
  if(policy?.policy==='routine-project-writes-v1')warnings.push('Legacy policy requires an independent read-only preview test');
  return {expected:expected.tools.length,served:byName.size,missing,extra,missingInputs,warnings,
    reviewRequired:!!(missing.length+extra.length+missingInputs.length+warnings.length)};
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const read=p=>JSON.parse(readFileSync(p,'utf8'));
  const summary=compareHosted(read(new URL('../contracts/tools.json',import.meta.url)),read(process.argv[2]),read(process.argv[3]));
  console.log(JSON.stringify(summary,null,2));
  if(summary.reviewRequired)process.exitCode=1;
}
