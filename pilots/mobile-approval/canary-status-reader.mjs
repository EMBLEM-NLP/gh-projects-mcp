// Read-only status canary backend adapter. The caller supplies the established
// scoped MCP transport; this module never calls a mutating operation.
const deny=m=>{throw Error('Canary scope/readback refused: '+m)};
const nonempty=v=>typeof v==='string'&&v.length>0&&v.length<=1024;
function decoded(r){
 if(r?.isError||!Array.isArray(r?.content)||r.content.length!==1||r.content[0]?.type!=='text'||typeof r.content[0].text!=='string'||Buffer.byteLength(r.content[0].text)>131072)deny('missing or incomplete read');
 try{return JSON.parse(r.content[0].text);}catch{deny('malformed response');}
}
export function createCanaryStatusReader({callRead,target}={}){
 const {owner,number,projectId,itemId,fieldId,title,from,to}=target??{};
 if(typeof callRead!=='function'||!Number.isSafeInteger(number)||number<1||![owner,projectId,itemId,fieldId,title,from,to].every(nonempty)||from===to)deny('fixed canary and scoped reader required');
 return async requested=>{
  if(requested?.owner!==owner||requested.projectId!==projectId||requested.itemId!==itemId||requested.fieldId!==fieldId)deny('different target');
  const scope=decoded(await callRead('gh_project_item_scope',{owner,number,projectId,itemId,fieldId}));
  if(scope?.owner!==owner||scope.number!==number||scope.projectId!==projectId||scope.itemId!==itemId||scope.fieldId!==fieldId||scope.isIssueField!==false)deny('membership not verified');
  const fields=decoded(await callRead('gh_project_field_list',{owner,number}));
  const matched=Array.isArray(fields)?fields.filter(f=>f.id===fieldId):[];
  const field=matched[0];
  if(matched.length!==1||field.name!=='Status'||field.dataType!=='SINGLE_SELECT'||field.isIssueField!==false||!Array.isArray(field.options)||!field.options.every(o=>nonempty(o.id)&&nonempty(o.name))||new Set(field.options.map(o=>o.id)).size!==field.options.length||!field.options.some(o=>o.id===from&&(!target.fromName||o.name===target.fromName))||!field.options.some(o=>o.id===to&&(!target.toName||o.name===target.toName)))deny('status field/options unverified');
  // Require the target still be a disposable draft in this private canary,
  // and the snapshot to be complete. Never infer a draft from title alone.
  const snap=decoded(await callRead('gh_project_snapshot',{owner,number,limit:10}));
  const p=snap?.project,it=snap?.items;
  if(p?.id!==projectId||p.owner!==owner||p.number!==number||p.visibility!=='PRIVATE'||p.closed!==false||it?.hasNextPage!==false||!Array.isArray(it.nodes)||it.returnedCount!==it.nodes.length||it.githubConnectionTotalCount!==it.nodes.length||it.nodes.filter(x=>x.id===itemId).length!==1)deny('private canary snapshot incomplete');
  const row=it.nodes.find(x=>x.id===itemId);
  if(row.type!=='DRAFT_ISSUE'||row.archived!==false||row.content?.title!==title)deny('draft identity changed');
  const item=decoded(await callRead('gh_project_item_list',{owner,number,itemId,fieldValuesPageSize:100}));
  const page=item?.fieldValuesPage,vals=item?.fieldValues;
  if(item.projectId!==projectId||item.itemId!==itemId||item.isArchived!==false||!Array.isArray(vals)||page?.complete!==true||page.hasNextPage!==false||page.nextCursor!==null||page.continuation!==null||page.totalCount!==vals.length||page.returnedCount!==vals.length||page.seenCount!==vals.length)deny('field values incomplete');
  const statuses=vals.filter(v=>v.field?.id===fieldId),v=statuses[0];
  if(statuses.length!==1||v.field.name!=='Status'||v.__typename!=='ProjectV2ItemFieldSingleSelectValue'||!field.options.some(x=>x.id===v.optionId&&x.name===v.name)||row.status?.optionId!==v.optionId||row.status?.name!==v.name)deny('status value unverified or changed during reads');
  return {owner,projectId,itemId,fieldId,valueType:'single_select',optionIds:field.options.map(o=>o.id),value:v.optionId};
 };
}
