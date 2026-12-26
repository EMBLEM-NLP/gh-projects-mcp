import { createHash } from 'node:crypto';
import { posix } from 'node:path';

const hash = text => createHash('sha256').update(text).digest('hex');
const sourceBase = 'https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/';
const spec = 'https://github.com/open-knowledge-format/open-knowledge-format/blob/527e81aff55992be21507e97004286789126f88c/SPEC.md';
const encode = JSON.stringify;

function note({type,title,description,source,sourceHash,body}) {
  // JSON scalars/flow list are valid YAML, avoiding ambiguous punctuation or dates.
  return ['---','type: '+encode(type),'title: '+encode(title),'description: '+encode(description),
    'sources: '+encode([{id:'source',resource:source,title:'Exact source revision'}]),
    'x-emblem-source-sha256: '+encode(sourceHash),'x-emblem-evidence-tier: "source-documentation-only"',
    '---','',body,'','[^source]: Exact source revision.',''].join('\n');
}

function skillInstructions(source, skill, revision) {
  const body = source.replace(/^---\n[\s\S]*?\n---\n/, '').trim();
  if (!body) throw Error('Missing skill instructions');
  // Preserve canonical instructions and resolve repository-local Markdown links.
  return body.replace(/\]\((\.{1,2}\/[^)\s]+)\)/g, (_, href) => {
    const [path, anchor] = href.split('#', 2);
    const dest = posix.normalize(posix.join(posix.dirname(skill.path),path));
    if (dest.startsWith('../') || dest.startsWith('/')) throw Error('Source link escapes repository');
    const skillLink = dest.match(/^skills\/(gh-project-[a-z-]+)\/SKILL\.md$/);
    const target = skillLink ? skillLink[1]+'.md' : sourceBase+revision+'/'+dest;
    return ']('+target+(anchor?'#'+anchor:'')+')';
  });
}

export function buildOkfSkillBundle(readSource, revision) {
  if (!/^[a-f0-9]{40}$/.test(revision)) throw Error('Exact full Git revision required');
  const src = path => {
    const content = readSource(path);
    if (typeof content !== 'string' || !content.length) throw Error('Missing source '+path);
    return {content,url:sourceBase+revision+'/'+path,sha:hash(content)};
  };
  const toolSource = src('contracts/tools.json');
  const contract = JSON.parse(toolSource.content);
  const catalog = JSON.parse(src('contracts/skill-workflows.json').content);
  if (contract.tools.length!==61 || catalog.skills.length!==9) throw Error('Unexpected tool or skill count; review bundle contract');
  const files = {};
  const names = new Set();
  for (const tool of contract.tools) {
    if (!/^gh_[a-z_]+$/.test(tool.name) || names.has(tool.name)) throw Error('Invalid tool identity');
    names.add(tool.name);
    files['tools/'+tool.name+'.md']=note({type:'Tool',title:tool.name,description:tool.description,
      source:toolSource.url,sourceHash:toolSource.sha,body:'## Tool contract\n\n'+tool.description+'[^source]\n\n'
        +'This is source metadata, not deployed permission or live acceptance.\n\n```json\n'+JSON.stringify(tool,null,2)+'\n```'});
  }
  const seen = new Set();
  for (const skill of catalog.skills) {
    if (!/^gh-project-[a-z-]+$/.test(skill.name) || seen.has(skill.name) || skill.path!=='skills/'+skill.name+'/SKILL.md') throw Error('Invalid skill identity');
    seen.add(skill.name);
    const source = src(skill.path);
    if (!source.content.startsWith('---\nname: '+skill.name+'\n')) throw Error('Skill identity mismatch');
    if (!Array.isArray(skill.tools) || new Set(skill.tools).size!==skill.tools.length || skill.tools.some(name=>!names.has(name))) throw Error('Unregistered skill tool');
    const description = source.content.match(/^description: (.+)$/m)?.[1];
    if (!description) throw Error('Missing skill description');
    files['skills/'+skill.name+'.md']=note({type:'Skill',title:skill.name,description,source:source.url,sourceHash:source.sha,
      body:'## Skill\n\n'+description+'[^source]\n\n[Canonical instructions]('+source.url+').\n\n'
        +'Related tool concepts (source catalog, not a capability grant):\n\n'+skill.tools.map(name=>'- ['+name+'](../tools/'+name+'.md)').join('\n')+'\n\n## Canonical instructions\n\n'+skillInstructions(source.content,skill,revision)});
  }
  const agent = src('.claude/agents/gh-project-manager.md');
  files['agents/gh-project-manager.md']=note({type:'Agent',title:'gh-project-manager',description:'Canonical project-management delegation source',
    source:agent.url,sourceHash:agent.sha,body:'## Agent\n\n[Canonical agent instructions]('+agent.url+').[^source]\n\n[Canonical management skill](../skills/gh-project-manage.md).'});
  const paths = Object.keys(files).sort();
  files['index.md']='---\nokf_version: "0.3"\n---\n\n# GitHub Projects tooling\n\n'
    +'61 tool concepts, nine skill concepts, one agent concept. Source documentation only; no assertion of live execution, approval, or installed-consumer acceptance.\n\n'
    +'[Pinned OKF specification]('+spec+').\n\n'+paths.map(path=>'- ['+path.replace(/\.md$/,'')+']('+path+')').join('\n')+'\n';
  const records = Object.keys(files).sort().map(path=>({path,sha256:hash(files[path])}));
  files['manifest.json']=JSON.stringify({format:'OKF 0.3',sourceRevision:revision,conceptCount:paths.length,toolCount:names.size,skillCount:seen.size,agentCount:1,evidenceTier:'source-documentation-only',files:records},null,2)+'\n';
  return Object.fromEntries(Object.entries(files).sort(([a],[b])=>a.localeCompare(b)));
}
