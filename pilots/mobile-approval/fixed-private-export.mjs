// Offline host-only export guard: never register as a connector tool.
// This accepts a separately authenticated owner-only audience and one fixed
// private disposable project. Calls the original read-only exportProject.
import {exportProject,projectQuery,pageQuery} from '../../lib/tools-project-export.mjs';
const keys=['fields','views','statusUpdates','items'];
const own=(x,k)=>Object.hasOwn(x,k);
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const s=x=>typeof x==='string'&&x.length>0;
const exact=(x,allowed)=>obj(x)&&Object.keys(x).every(k=>allowed.includes(k));
const strings=(x,ks)=>ks.every(k=>typeof x[k]==='string');
const positive=n=>Number.isSafeInteger(n)&&n>0;
const nonnegative=n=>Number.isSafeInteger(n)&&n>=0;
const bounded=(x,n)=>typeof x==='string'&&x.length<=n;
const fatal=code=>{throw new Error(code)};
const allowedCodes=new Set(['SCOPE_DENIED','UNSUPPORTED','PAGINATION_INCOMPLETE','CONTENT_UNAVAILABLE','OUTPUT_LIMIT','BACKEND_UNAVAILABLE','INVENTORY_CHANGED','TIME_LIMIT']);
const deny=code=>({ok:false,status:'DENIED',reason:allowedCodes.has(code)?code:'BACKEND_UNAVAILABLE'});
const canonical=x=>JSON.stringify(x,(_,v)=>obj(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
export const PRIVATE_EXPORT_IDENTITY='query ScopedExportIdentity($owner:String!,$number:Int!){repositoryOwner(login:$owner){login ... on Organization{projectV2(number:$number){id number title url closed updatedAt public}} ... on User{projectV2(number:$number){id number title url closed updatedAt public}}}}';
function shape(k,x,repositoryNames){
 if(!obj(x)||!s(x.id)||x.id.length>256)fatal('CONTENT_UNAVAILABLE');
 if(k==='fields'){
  if(!exact(x,['id','name','dataType','isIssueField','__typename','options','multiSelectOptions'])||!strings(x,['name','dataType','__typename'])||typeof x.isIssueField!=='boolean')fatal('CONTENT_UNAVAILABLE');
  for(const key of ['options','multiSelectOptions'])if(own(x,key)&&(!Array.isArray(x[key])||x[key].some(y=>!exact(y,['id','name'])||!strings(y,['id','name']))||new Set(x[key].map(y=>y.id)).size!==x[key].length))fatal('CONTENT_UNAVAILABLE');
 }else if(k==='views'){
  if(!exact(x,['id','number','name','layout','filter'])||!positive(x.number)||!strings(x,['name','layout'])||!(x.filter===null||typeof x.filter==='string'))fatal('CONTENT_UNAVAILABLE');
 }else if(k==='statusUpdates'){
  if(!exact(x,['id','status','body','startDate','targetDate','createdAt','updatedAt'])||!strings(x,['status','createdAt','updatedAt'])||!['body','startDate','targetDate'].every(y=>own(x,y)&&(x[y]===null||typeof x[y]==='string')))fatal('CONTENT_UNAVAILABLE');
 }else if(k==='items'){
  if(!exact(x,['id','type','isArchived','content','status'])||!['DRAFT_ISSUE','ISSUE','PULL_REQUEST'].includes(x.type)||typeof x.isArchived!=='boolean'||!obj(x.content))fatal('CONTENT_UNAVAILABLE');
  const c=x.content,t=x.type;
  const property=t==='DRAFT_ISSUE'?['__typename','id','title']:t==='ISSUE'?['__typename','id','number','title','state','url','parent','subIssuesSummary']:['__typename','id','number','title','prState','url'];
  if(!exact(c,property)||!s(c.id)||typeof c.title!=='string'||c.__typename!==({DRAFT_ISSUE:'DraftIssue',ISSUE:'Issue',PULL_REQUEST:'PullRequest'}[t]))fatal('CONTENT_UNAVAILABLE');
  if(t!=='DRAFT_ISSUE'){
   const url=typeof c.url==='string'?new URL(c.url):null;
   if(!positive(c.number)||!url||!repositoryNames.includes(url.pathname.split('/').slice(1,3).join('/'))||url.origin!=='https://github.com'||url.search||url.hash||url.username||url.password||!new RegExp('^/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/'+(t==='ISSUE'?'issues':'pull')+'/'+c.number+'$').test(url.pathname)||!(t==='ISSUE'?['OPEN','CLOSED'].includes(c.state):['OPEN','CLOSED','MERGED'].includes(c.prState)))fatal('CONTENT_UNAVAILABLE');
  }
  if(t==='ISSUE'){
   if(c.parent!==null&&(!exact(c.parent,['id','number','url'])||!s(c.parent.id)||!positive(c.parent.number)||typeof c.parent.url!=='string'||!new RegExp('^https://github.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/issues/'+c.parent.number+'$').test(c.parent.url)||!repositoryNames.includes(new URL(c.parent.url).pathname.split('/').slice(1,3).join('/'))))fatal('CONTENT_UNAVAILABLE');
   const p=c.subIssuesSummary;
   if(p!==null&&(!exact(p,['completed','total','percentCompleted'])||!nonnegative(p.completed)||!nonnegative(p.total)||p.completed>p.total||!nonnegative(p.percentCompleted)||p.percentCompleted>100))fatal('CONTENT_UNAVAILABLE');
  }
  if(!own(x,'status')||(x.status!==null&&(!exact(x.status,['optionId','name'])||!s(x.status.optionId)||!s(x.status.name))))fatal('CONTENT_UNAVAILABLE');
 }
}
export function createFixedPrivateExport({target,authenticate,authorizeScope,backend,maxRows=1000,maxPages=128,maxOutputBytes=524288,maxResponseBytes=262144,maxDurationMs=30000}={}){
 target=structuredClone(target??{});
 if(!s(target.principal)||!s(target.audience)||!s(target.projectId)||!s(target.owner)||!positive(target.number)||target.number>2147483647||target.visibility!=='PRIVATE'||!Array.isArray(target.repositories)||!target.repositories.length||target.repositories.some(v=>typeof v!=='string'||!/^[-A-Za-z0-9_.]+\/[-A-Za-z0-9_.]+$/.test(v))||!/^PVT_[A-Za-z0-9_-]+$/.test(target.projectId)||!/^[a-zA-Z0-9_-]+$/.test(target.owner)||!Array.isArray(target.archives)||!target.archives.length||target.archives.some(x=>!['active','archived','all'].includes(x))||!s(target.statusField)||target.statusField.length>100||![authenticate,authorizeScope,backend?.gql].every(f=>typeof f==='function')||![maxRows,maxPages,maxOutputBytes,maxResponseBytes,maxDurationMs].every(positive)||maxRows>10000||maxPages>1000||maxOutputBytes>8388608||maxResponseBytes>8388608||maxDurationMs>120000)throw Error('Fixed private exporter host configuration required.');
 let timedOut=false;
 return async(session,input)=>{
  if(timedOut)return deny('TIME_LIMIT');
  const deadline=performance.now()+maxDurationMs;
  async function withinBudget(fn){
   const remaining=deadline-performance.now();
   if(remaining<=0){timedOut=true;fatal('TIME_LIMIT');}
   let timer;
   try{
    const result=await Promise.race([Promise.resolve().then(fn),new Promise((_,reject)=>{timer=setTimeout(()=>{timedOut=true;reject(Error('TIME_LIMIT'));},Math.ceil(remaining));})]);
    if(performance.now()>=deadline){timedOut=true;fatal('TIME_LIMIT');}
    return result;
   }finally{clearTimeout(timer);}
  }
  try{
   if(!exact(input,['owner','number','archive','pageSize','format','statusField'])||input.owner!==target.owner||input.number!==target.number)fatal('SCOPE_DENIED');
   const {archive='active',pageSize=50,format='json',statusField='Status'}=input;
   if(!target.archives.includes(archive)||statusField!==target.statusField||!['json','csv'].includes(format)||!positive(pageSize)||pageSize>100)fatal('UNSUPPORTED');
   async function access(){
    const actor=await withinBudget(()=>authenticate(session));
    if(actor?.principal!==target.principal||actor.audience!==target.audience)fatal('SCOPE_DENIED');
    const auth=await withinBudget(()=>authorizeScope({actor,projectId:target.projectId,owner:target.owner,number:target.number,archive,format,statusField,repositories:[...target.repositories]}));
    if(auth?.allowed!==true||auth.projectId!==target.projectId||auth.audience!==target.audience||auth.privateOwnerOnly!==true)fatal('SCOPE_DENIED');
   }
   await access();
   let calls=0,nodesRead=0,cumulative=0;
   const variables=['-f','owner='+target.owner,'-F','number='+target.number];
   async function native(q,...flags){
    if(++calls>maxPages)fatal('OUTPUT_LIMIT');
    let response;
    try{response=await withinBudget(()=>backend.gql(q,...flags));}catch{if(timedOut)fatal('TIME_LIMIT');fatal('BACKEND_UNAVAILABLE');}
    if(!exact(response,['data','errors'])||!obj(response.data)||own(response,'errors')&&(!Array.isArray(response.errors)||response.errors.length))fatal('BACKEND_UNAVAILABLE');
    const size=Buffer.byteLength(JSON.stringify(response));
    cumulative+=size;if(size>maxResponseBytes||cumulative>maxOutputBytes*4)fatal('OUTPUT_LIMIT');
    return response;
   }
   function identity(response,requirePrivate){
    if(!exact(response.data,['repositoryOwner'])||!exact(response.data.repositoryOwner,['login','projectV2']))fatal('CONTENT_UNAVAILABLE');
    const owner=response.data.repositoryOwner, p=owner.projectV2;
    const fields=['id','number','title','url','closed','updatedAt',...(requirePrivate?['public']:[])];
    if(!exact(p,fields)||p.id!==target.projectId||p.number!==target.number||owner.login!==target.owner||!strings(p,['title','url','updatedAt'])||typeof p.closed!=='boolean'||requirePrivate&&p.public!==false||![`https://github.com/orgs/${target.owner}/projects/${target.number}`,`https://github.com/users/${target.owner}/projects/${target.number}`].includes(p.url))fatal('SCOPE_DENIED');
    return Object.fromEntries(Object.entries(p).filter(([key])=>key!=='public'));
   }
   const start=identity(await native(PRIVATE_EXPORT_IDENTITY,...variables),true);
   const cursors=new Map(),seenCursors=new Map(),counts=new Map(),seenIds=new Map(),terminal=new Set(),statuses=[],statusDefinitions=[];
   const request=async(q,...flags)=>{
    if(q===projectQuery){
      if(canonical(flags)!==canonical(variables)||canonical(identity(await native(q,...flags),false))!==canonical(start))fatal('INVENTORY_CHANGED');
      // Return only the selected and independently verified shape.
      return {data:{repositoryOwner:{login:target.owner,projectV2:start}}};
    }
    const key=keys.find(k=>q===pageQuery(k,archive));if(!key||terminal.has(key))fatal('UNSUPPORTED');
    const cursor=cursors.get(key);const expect=['-f','id='+target.projectId,'-F','size='+pageSize,...(key==='items'?['-f','statusField='+statusField]:[]),...(cursor?['-f','cursor='+cursor]:[])];
    if(canonical(flags)!==canonical(expect))fatal('SCOPE_DENIED');
    const r=await native(q,...flags);
    const n=r.data.node,p=n?.[key];
    if(!exact(r.data,['node'])||!exact(n,['id','updatedAt',key])||n.id!==target.projectId||n.updatedAt!==start.updatedAt)fatal('INVENTORY_CHANGED');
    if(!exact(p,['nodes','totalCount','pageInfo'])||!nonnegative(p.totalCount)||!Array.isArray(p.nodes)||p.nodes.length>pageSize||!exact(p.pageInfo,['hasNextPage','endCursor'])||typeof p.pageInfo.hasNextPage!=='boolean')fatal('PAGINATION_INCOMPLETE');
    if(counts.has(key)&&counts.get(key)!==p.totalCount)fatal('PAGINATION_INCOMPLETE');
    counts.set(key,p.totalCount);if([...counts.values()].reduce((a,b)=>a+b,0)>maxRows)fatal('OUTPUT_LIMIT');
    const ids=seenIds.get(key)??new Set();seenIds.set(key,ids);
    for(const row of p.nodes){shape(key,row,target.repositories);if(key==='fields'&&row.name===statusField)statusDefinitions.push(row);if(key==='items'&&row.status!==null)statuses.push(row.status);if(ids.has(row.id))fatal('PAGINATION_INCOMPLETE');ids.add(row.id);if(++nodesRead>maxRows)fatal('OUTPUT_LIMIT');
      if(key==='items'&&archive!=='all'&&row.isArchived!==(archive==='archived'))fatal('PAGINATION_INCOMPLETE');}
    if(p.pageInfo.hasNextPage){
     const used=seenCursors.get(key)??new Set();seenCursors.set(key,used);
     if(!bounded(p.pageInfo.endCursor,2048)||!p.pageInfo.endCursor||used.has(p.pageInfo.endCursor)||!p.nodes.length||ids.size>=p.totalCount)fatal('PAGINATION_INCOMPLETE');
     used.add(p.pageInfo.endCursor);
     cursors.set(key,p.pageInfo.endCursor);
    }else{if(ids.size!==p.totalCount)fatal('PAGINATION_INCOMPLETE');terminal.add(key);}
    return r;
   };
   const output=await exportProject({owner:target.owner,number:target.number,archive,pageSize,format,statusField},request);
   if(terminal.size!==keys.length)fatal('PAGINATION_INCOMPLETE');
   if(statusDefinitions.length!==1||statusDefinitions[0].dataType!=='SINGLE_SELECT'||!Array.isArray(statusDefinitions[0].options)||statuses.some(v=>!statusDefinitions[0].options.some(o=>o.id===v.optionId&&o.name===v.name)))fatal('UNSUPPORTED');
   if(typeof output!=='string'||Buffer.byteLength(output)>maxOutputBytes)fatal('OUTPUT_LIMIT');
   const finish=identity(await native(PRIVATE_EXPORT_IDENTITY,...variables),true);
   if(canonical(start)!==canonical(finish))fatal('INVENTORY_CHANGED');
   await access(); // destination/actor still allowed before any payload leaves
   return {ok:true,status:'COMPLETE',format,content:output,projectionOnly:true};
  }catch(e){return deny(e?.message);}
 };
}

