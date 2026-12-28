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
// Narrow append-only board/table case. Every display choice must be explicit.
// Field and item digests stand for complete, separately supplied collateral records.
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
function inspect(s,project){
  shape(s,'observationId observedAt project fields items views');
  need(same(s.project,project));
  for(const collection of [s.fields,s.items]){
    const entries=rows(collection);
    for(const row of entries){
      shape(row,'id digest');
      need(id(row.id)&&typeof row.digest==='string'&&/^[a-f0-9]{64}$/.test(row.digest));
    }
    unique(entries.map(r=>r.id));
  }
  const fields=new Set(s.fields.nodes.map(f=>f.id));
  const views=rows(s.views);
  for(const v of views){
    shape(v,'id number name layout filter visibleFieldIds groupByFieldIds verticalGroupByFieldIds sortBy settingsComplete');
    need(id(v.id)&&number(v.number)&&text(v.name)&&['board','table'].includes(v.layout)&&
      typeof v.filter==='string'&&v.settingsComplete===true);
    for(const ids of [v.visibleFieldIds,v.groupByFieldIds,v.verticalGroupByFieldIds]){
      need(list(ids).every(x=>fields.has(x)));
      unique(ids);
    }
    need(v.groupByFieldIds.length<=1&&v.verticalGroupByFieldIds.length<=(v.layout==='board'?1:0));
    for(const sort of list(v.sortBy)){
      shape(sort,'fieldId direction');
      need(fields.has(sort.fieldId)&&['asc','desc'].includes(sort.direction));
    }
    unique(v.sortBy.map(k=>k.fieldId));
  }
  // Global node identities must be disjoint. Display references may repeat.
  unique([project.ownerId,project.projectId,...fields,
    ...s.items.nodes.map(item=>item.id),...views.map(v=>v.id)]);
  unique(views.map(v=>v.number));
  unique(views.map(v=>v.name.toLowerCase()));
  return views;
}
export function compareOrderedCreation(project,expected,returned,before,after){
  try{
    plain([project,expected,returned,before,after]);
    shape(project,'ownerId owner projectId number');
    need(id(project.ownerId)&&id(project.owner)&&id(project.projectId)&&number(project.number));
    shape(returned,'node_id number');
    shape(expected,'name layout filter visibleFieldIds groupByFieldIds verticalGroupByFieldIds sortBy');
    const a=inspect(before,project),b=inspect(after,project);
    ordered(before,after);
    need(same(before.fields,after.fields)&&same(before.items,after.items)&&
      b.length===a.length+1&&same(a,b.slice(0,-1)));
    const added=b.at(-1);
    need(same(added,{...expected,id:returned.node_id,number:returned.number,settingsComplete:true}));
    need(added.sortBy.length+added.groupByFieldIds.length+added.verticalGroupByFieldIds.length>0);
    return 'MATCH';
  }catch{return 'UNKNOWN';}
}
