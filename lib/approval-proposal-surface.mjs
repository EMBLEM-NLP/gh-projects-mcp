// Candidate transport boundary: no model-facing decision or backend-write API.
// Install only beside the existing protected read-only dispatcher. An authenticated
// transport context is a host callback; standard input alone does not establish it.
import {readFileSync} from 'node:fs';
const contract=JSON.parse(readFileSync(new URL('../contracts/tools.json',import.meta.url),'utf8')).tools;
const names=new Set(contract.map(t=>t.name));
const reads=new Set(['gh_auth_status','gh_preflight','gh_project_list','gh_project_view','gh_project_field_list','gh_project_item_list','gh_project_views_list','gh_status_update_list','gh_issue_list','gh_pr_list','gh_runtime_version','gh_tool_inventory','gh_deployment_drift','gh_project_workflow_list','gh_project_workflow_view','gh_issue_inspect','gh_project_snapshot','gh_resource_links','gh_project_access','gh_project_issue_fields','gh_project_item_scope']);
const eligibleProposals=new Set(['gh_project_item_edit','gh_project_item_create']);
const deny=m=>{throw Error('Secure proposal boundary: '+m)};
export function createApprovalProposalSurface({protectedTools,protectedRead,authenticatedSession,bridge,proposalOperation='gh_project_item_edit',proposalOperations,enableMembershipAdd=false,enableViewRename=false,enableLabelCreate=false}={}){
 const list=proposalOperations??[proposalOperation];
 if(typeof enableMembershipAdd!=='boolean'||!Array.isArray(list)||enableMembershipAdd!==list.includes('gh_project_item_add'))deny('explicit fixed membership proposal configuration required');
 if(typeof enableViewRename!=='boolean'||enableViewRename!==list.includes('gh_project_view_edit')||
    enableViewRename&&(enableMembershipAdd||list.length!==1||list[0]!=='gh_project_view_edit'))
   deny('explicit exclusive fixed view rename proposal configuration required');
 if(typeof enableLabelCreate!=='boolean'||enableLabelCreate!==list.includes('gh_label_ensure')||enableLabelCreate&&(enableMembershipAdd||enableViewRename||list.length!==1||list[0]!=='gh_label_ensure'))deny('explicit exclusive fixed unassigned label proposal configuration required');
 const eligible=new Set(eligibleProposals);
 if(enableLabelCreate)eligible.add('gh_label_ensure');
 if(enableViewRename)eligible.add('gh_project_view_edit');
 if(enableMembershipAdd)eligible.add('gh_project_item_add');
 if(!Array.isArray(list)||!list.length||new Set(list).size!==list.length||list.some(n=>!eligible.has(n))||names.size!==61||reads.size!==21||!Array.isArray(protectedTools)||protectedTools.length!==61||new Set(protectedTools.map(t=>t.name)).size!==61||protectedTools.some(t=>!names.has(t.name))||typeof protectedRead!=='function'||typeof authenticatedSession!=='function'||typeof bridge?.request!=='function')deny('verified inventory and host callbacks required');
 const proposals=new Set(list);
 const tools=protectedTools.map(t=>proposals.has(t.name)?{...t,description:(enableViewRename&&t.name==='gh_project_view_edit'?'Fixed exact title-only view rename (one configured Project and view; no layout/filter/group/visible-field changes).':(enableLabelCreate&&t.name==='gh_label_ensure'?'Fixed exact new unassigned repository label canary; no issue label assignment.':t.description))+' Exact-action candidate: returns a private approval review link. No write occurs until the independent owner verifies the exact action.',annotations:{...t.annotations,readOnlyHint:false,destructiveHint:true,openWorldHint:true}}:t);
 return Object.freeze({
  listTools:()=>({tools}),
  async call(params,transportContext){
   const name=params?.name,args=params?.arguments??{};
   if(!names.has(name))deny('unknown operation');
   if(reads.has(name))return protectedRead(name,args);
   if(!proposals.has(name))deny('operation locked');
   if(enableViewRename&&(name!=='gh_project_view_edit'||!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length!==4||
       !['owner','number','viewName','name'].every(k=>Object.hasOwn(args,k))||typeof args.owner!=='string'||!Number.isSafeInteger(args.number)||args.number<1||
       typeof args.viewName!=='string'||!args.viewName||typeof args.name!=='string'||!args.name))
     deny('only fixed title-only view rename arguments permitted');
   if(enableLabelCreate&&(name!=='gh_label_ensure'||!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length!==5||!['owner','repo','name','color','description'].every(k=>Object.hasOwn(args,k)&&typeof args[k]==='string'&&args[k].length>0)||!/^canary-label-[a-z0-9-]{1,30}$/.test(args.name)||!/^[a-f0-9]{6}$/.test(args.color)||args.description.length>100||/[@#\r\n]/.test(args.description)||/https?:\/\//i.test(args.description)))deny('only fixed unassigned label payload permitted');
   const session=await authenticatedSession(transportContext);
   if(!session)deny('authenticated caller not established');
   const review=await bridge.request(session,name,args);
   if(review?.status!=='awaiting-operator-review'||review.mutated!==false||typeof review.approvalUrl!=='string'||!review.approvalUrl.startsWith('https://'))deny('review not established');
   return {content:[{type:'text',text:JSON.stringify({status:review.status,approvalUrl:review.approvalUrl,expiresAt:review.expiresAt,mutated:false,requiresIndependentOwnerApproval:true})}]};
  }
 });
}

