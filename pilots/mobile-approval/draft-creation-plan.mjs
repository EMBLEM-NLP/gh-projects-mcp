// Read-only draft creation qualification plan. No listener or mutation is
// provisioned here. The authenticated owner host must supply the fixed target,
// trusted read transport and durable one-shot journal.
import {createHash} from 'node:crypto';
import {prepareProjectOperation} from '../../lib/project-operation-policy.mjs';
const operation='gh_project_item_create';
const deny=m=>{throw Error('Draft creation denied: '+m)};
const str=v=>typeof v==='string'&&v.trim().length>0;
const canonical=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const equal=(a,b)=>canonical(a)===canonical(b);
const hash=v=>createHash('sha256').update(canonical(v)).digest('hex');
function decode(r){
 if(r?.isError||r?.content?.length!==1||r.content[0]?.type!=='text'||typeof r.content[0].text!=='string'||Buffer.byteLength(r.content[0].text)>524288)deny('incomplete read');
 try{return JSON.parse(r.content[0].text);}catch{deny('malformed read');}
}
function unique(xs,key){return new Set(xs.map(x=>x[key])).size===xs.length;}
export async function createDraftCreationPlan({target,callRead}={}){
 const {owner,number,projectId,title,body,status}=target??{};
 if(![owner,projectId,title].every(str)||!Number.isSafeInteger(number)||number<1||typeof body!=='string'||!(status===null||str(status))||typeof callRead!=='function')deny('fixed private target and expected status required');
 const exact=prepareProjectOperation(operation,{owner,number,title,body}).arguments;
 const display=Object.freeze({owner,projectNumber:number,newDraft:title,body,expectedStatus:status});
 const intentKey=hash(['draft-create-v1',projectId,owner,number,title,body]);
 const query={owner,number,limit:50};
 async function snapshot(){
  const s=decode(await callRead('gh_project_snapshot',query)),p=s?.project,i=s?.items;
  if(p?.id!==projectId||p.owner!==owner||p.number!==number||p.visibility!=='PRIVATE'||p.closed!==false||i?.hasNextPage!==false||i.nextCursor!==null||!Array.isArray(i.nodes)||i.returnedCount!==i.nodes.length||i.githubConnectionTotalCount!==i.nodes.length||!unique(i.nodes,'id'))deny('incomplete private scope');
  for(const c of [s.fields,s.views])if(!Array.isArray(c?.nodes)||c.truncated!==false||c.totalCount!==c.nodes.length||!unique(c.nodes,'id'))deny('incomplete fields or views');
  const {updatedAt:_updatedAt,...project}=p;
  return {project,fields:s.fields,views:s.views,items:i.nodes};
 }
 async function readState(){
  const first=await snapshot(),rows=decode(await callRead('gh_project_item_list',query)),last=await snapshot();
  if(!equal(first,last)||!Array.isArray(rows)||rows.length!==first.items.length||!unique(rows,'id'))deny('scope changed or legacy read incomplete');
  const items=first.items.map(i=>{
   const r=rows.find(x=>x.id===i.id),c=i.content,l=r?.content;
   if(!str(i.id)||!str(c?.id)||i.archived!==false||!['DRAFT_ISSUE','ISSUE','PULL_REQUEST'].includes(i.type)||!str(c.title)||!l||typeof l.body!=='string'||l.title!==c.title||r.title!==c.title||r.status!==(i.status?.name??null))deny('item identity, status or body mismatch');
   if(i.type==='DRAFT_ISSUE'?(l.type!=='DraftIssue'||l.id!==c.id):l.url!==c.url)deny('content identity mismatch');
   return {snapshot:i,legacy:r};
  });
  if(!unique(items.map(i=>i.snapshot.content),'id'))deny('duplicate content identifiers');
  return {...first,items};
 }
 const base=await readState();
 if(base.items.length>=50||base.items.some(i=>i.snapshot.type==='DRAFT_ISSUE'&&i.snapshot.content.title===title))deny('existing draft or bounded scope exhausted');
 const fingerprint=hash([intentKey,base,status]);
 function validate(name,args){
  if(name!==operation||!equal(prepareProjectOperation(name,args).arguments,exact))deny('different exact action');
  return exact;
 }
 async function read(){
  const result=await readState();
  const newRows=result.items.filter(i=>!base.items.some(b=>b.snapshot.id===i.snapshot.id));
  let after=false;
  if(newRows.length===1&&result.items.length===base.items.length+1){
   const n=newRows[0],s=n.snapshot,l=n.legacy;
   after=s.type==='DRAFT_ISSUE'&&s.content.title===title&&l.content.body===body&&l.status===status&&
    !base.items.some(b=>b.snapshot.content.id===s.content.id)&&
    equal({...result,items:result.items.filter(i=>i.snapshot.id!==s.id)},base);
  }
  return {before:equal(base,result),after,fingerprint,createdItemId:after?newRows[0].snapshot.id:null};
 }
 return Object.freeze({operation,intentKey,display,validate,read});
}
