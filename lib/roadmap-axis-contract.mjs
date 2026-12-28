// Shared optional roadmap axis input contract. The default raw server never
// performs browser mutations; this is a distinct capability from date values.
import {z} from 'zod';
import {validateRoadmapAxisArguments} from './roadmap-axis.mjs';
export const ROADMAP_AXIS_CAPABILITY='browser-ui:roadmapDateFields';
const axisId=z.union([z.string().min(1),z.null()]);
const axes=z.object({startFieldId:axisId,targetFieldId:axisId}).strict();
export const roadmapDateFieldsSchema=z.object({expected:axes,requested:axes}).strict();
export const roadmapDateFieldsViewIdSchema=z.string().min(1).optional().describe('Explicit browser-observed roadmap date axes for this immutable view ID; unavailable on API-only hosts');
export function roadmapAxisUnavailable(reason='Reviewed browser-only owner capability not enabled on this host'){
 return {isError:true,content:[{type:'text',text:JSON.stringify({ok:false,code:'capability_unavailable',capability:ROADMAP_AXIS_CAPABILITY,reason})}]};
}
export function validateRoadmapAxisEdit(args){
 const allowed=['owner','number','viewName','viewId','roadmapDateFields'];
 if(!args||Object.keys(args).length!==allowed.length||!allowed.every(k=>Object.hasOwn(args,k))||typeof args.owner!=='string'||!args.owner||!Number.isSafeInteger(args.number)||args.number<1||typeof args.viewName!=='string'||!args.viewName||typeof args.viewId!=='string'||!args.viewId)throw Error('Exact roadmap date fields must be an exclusive scoped view edit');
 validateRoadmapAxisArguments(args);
 const {expected,requested}=roadmapDateFieldsSchema.parse(args.roadmapDateFields);
 const changed=['startFieldId','targetFieldId'].filter(k=>expected[k]!==requested[k]);
 if(changed.length!==1)throw Error('Roadmap axis edit requires exactly one changed axis');
 return {owner:args.owner,number:args.number,viewName:args.viewName,viewId:args.viewId,roadmapDateFields:{expected,requested}};
}
// Opt-in observer must be installed by reviewed owner-host code. All native
// and browser identity checks belong to that observer, not model input.
export async function readRoadmapDateFields({owner,number,viewId,observer,api}){
 if(typeof observer!=='function')return roadmapAxisUnavailable();
 const project=await api.readProject(owner,number);
 const matches=project?.views?.filter(v=>v.id===viewId)??[];
 if(typeof project?.id!=='string'||matches.length!==1||matches[0].layout!=='ROADMAP_LAYOUT')throw Error('Exact roadmap view unavailable');
 const view=matches[0];
 const receipt=await observer({owner,number,viewId,viewName:view.name});
 if(receipt?.ok===false&&receipt.code==='BROWSER_CAPABILITY_UNAVAILABLE')return roadmapAxisUnavailable();
 if(receipt?.ok!==true||receipt.source!=='documented-github-ui'||receipt.viewId!==viewId||receipt.layout!=='roadmap'||typeof receipt.labels?.start!=='string'||typeof receipt.labels?.target!=='string')throw Error('Roadmap observer failed to establish exact mapping');
 const fields=axes.parse(receipt.roadmapDateFields);
 if(fields.startFieldId!==null&&fields.startFieldId===fields.targetFieldId)throw Error('Ambiguous roadmap axis field pair');
 const verified={ok:true,source:'documented-github-ui',owner,number,projectId:project.id,viewId,viewName:view.name,layout:'roadmap',roadmapDateFields:fields,labels:{start:receipt.labels.start,target:receipt.labels.target},mutated:false};
 return {content:[{type:'text',text:JSON.stringify(verified)}]};
}
