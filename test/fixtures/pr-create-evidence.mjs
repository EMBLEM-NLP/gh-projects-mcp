// Detached normalized observations. MATCH describes only supplied evidence.
// No authentication, causation, approval, dispatch or native collection.
import {isDeepStrictEqual as same, types} from 'node:util';
function need(ok){if(!ok)throw Error('Unknown evidence');}
function shape(o,names){
  const keys=names.split(' ');
  need(o && !types.isProxy(o) && Object.getPrototypeOf(o)===Object.prototype &&
    Reflect.ownKeys(o).length===keys.length && keys.every(k=>{
      const d=Object.getOwnPropertyDescriptor(o,k);
      return d?.enumerable && Object.hasOwn(d,'value');
    }));
}
function list(a){
  need(Array.isArray(a) && !types.isProxy(a) && Object.getPrototypeOf(a)===Array.prototype &&
    a.length<=1000 && Reflect.ownKeys(a).length===a.length+1);
  for(let i=0;i<a.length;i++){
    const d=Object.getOwnPropertyDescriptor(a,i);
    need(d?.enumerable && Object.hasOwn(d,'value'));
  }
  return a;
}
function rows(c){
  shape(c,'complete totalCount nodes');
  need(c.complete===true && list(c.nodes).length===c.totalCount);
  return c.nodes;
}
const unique=a=>need(new Set(a).size===a.length);
const id=x=>typeof x==='string' && /^[A-Za-z0-9_-]{1,128}$/.test(x);
const number=x=>Number.isSafeInteger(x) && x>0 && x<=2147483647;
const text=x=>typeof x==='string' && x.trim().length>0 && x===x.trim();
function ordered(a,b){
  need(id(a.observationId)&&id(b.observationId)&&a.observationId!==b.observationId &&
    Number.isSafeInteger(a.observedAt)&&Number.isSafeInteger(b.observedAt)&&
    a.observedAt>0&&a.observedAt<b.observedAt);
}
// Same-repository draft only. Explicit all-state inventory and stable branch tips.
const sha=x=>typeof x==='string'&&/^(?!0{40}$)[a-f0-9]{40}$/.test(x);
const branch=x=>typeof x==='string'&&/^refs\/heads\/[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(x)&&
  !x.includes('..')&&x.split('/').every(p=>p&&!p.startsWith('.')&&!p.endsWith('.lock')&&!p.endsWith('.'));
// Reject lazy or ambiguous evidence before equality checks. Bound traversal.
function plain(inputs){
  let budget=100000;
  function visit(x,depth){
    need(--budget>=0 && depth<=12);
    if(typeof x!=='object'||x===null){
      need(typeof x==='string'||typeof x==='boolean'||Number.isSafeInteger(x));
      return;
    }
    need(!types.isProxy(x));
    if(Array.isArray(x)){for(const y of list(x))visit(y,depth+1);return;}
    need(Object.getPrototypeOf(x)===Object.prototype);
    for(const k of Reflect.ownKeys(x)){
      const d=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string'&&d.enumerable&&Object.hasOwn(d,'value'));
      visit(d.value,depth+1);
    }
  }
  visit(inputs,0);
}
function inspect(s,repo){
  shape(s,'observationId observedAt repository allStates refs pulls');
  need(same(s.repository,repo)&&s.allStates===true);
  const refs=rows(s.refs);
  for(const r of refs){
    shape(r,'ref sha');
    need(branch(r.ref)&&sha(r.sha));
  }
  unique(refs.map(r=>r.ref));
  const prs=rows(s.pulls);
  for(const p of prs){
    shape(p,'prId number headRepositoryId baseRepositoryId headRef headSha baseRef baseSha title body isDraft state');
    need(id(p.prId)&&p.prId.startsWith('PR_')&&p.prId.length>3&&number(p.number)&&
      p.headRepositoryId===repo.id&&p.baseRepositoryId===repo.id&&
      branch(p.headRef)&&branch(p.baseRef)&&p.headRef!==p.baseRef&&sha(p.headSha)&&sha(p.baseSha)&&
      text(p.title)&&typeof p.body==='string'&&typeof p.isDraft==='boolean'&&
      ['OPEN','CLOSED','MERGED'].includes(p.state)&&!(p.state==='MERGED'&&p.isDraft));
  }
  unique(prs.map(p=>p.prId));
  unique(prs.map(p=>p.number));
  return prs;
}
export function compareDraftCreation(repo,expected,returned,before,after){
  try{
    plain([repo,expected,returned,before,after]);
    shape(repo,'id nameWithOwner');
    need(id(repo.id)&&repo.id.startsWith('R_')&&repo.id.length>2&&typeof repo.nameWithOwner==='string'&&
      /^[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*\/(?!\.{1,2}$)[a-zA-Z0-9._-]+$/.test(repo.nameWithOwner));
    shape(expected,'headRef headSha baseRef baseSha title body');
    shape(returned,'prId number');
    const a=inspect(before,repo),b=inspect(after,repo);
    ordered(before,after);
    need(same(before.refs,after.refs)&&b.length===a.length+1);
    const added=b.find(p=>p.prId===returned.prId);
    need(added&&same(added,{...expected,...returned,headRepositoryId:repo.id,baseRepositoryId:repo.id,
      isDraft:true,state:'OPEN'})&&same(a,b.filter(p=>p!==added)));
    need(added.headSha!==added.baseSha&&!a.some(p=>p.state==='OPEN'&&p.headRef===added.headRef));
    for(const side of ['head','base']){
      need(before.refs.nodes.some(r=>r.ref===added[side+'Ref']&&r.sha===added[side+'Sha']));
    }
    return 'MATCH';
  }catch{return 'UNKNOWN';}
}
