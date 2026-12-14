import test from 'node:test';
import assert from 'node:assert/strict';
import { exportProject } from '../lib/tools-project-export.mjs';

const args = {owner:'fixture', number:5, pageSize:25};
const totals = {fields:41,views:51,statusUpdates:32,items:251};
function fake(change = () => {}) {
  const board = {id:'board',number:5,updatedAt:'2026-01-01'};
  return (query,...params) => {
    assert.doesNotMatch(query,/mutation/);
    if (query.includes('ExportIdentity')) return {data:{repositoryOwner:{login:'fixture', projectV2:board}}};
    const key = Object.keys(totals).find(name => query.includes(name+'(first:'));
    const start = Number(params.find(p=>p.startsWith('cursor='))?.slice(7) ?? 0);
    const size = Number(params.find(p=>p.startsWith('size=')).slice(5));
    const states = query.match(/archivedStates:\[([^\]]+)\]/)?.[1];
    const all = Array.from({length:totals[key]},(_,i)=>{
      const id = key+i;
      if (key === 'items') return {id,isArchived:!!(i%2),content:i===0?null:i===1?
        {id:'pr',prState:'MERGED'}:{id:'I'+i,parent:{id:'parent'},subIssuesSummary:{total:1}}};
      if (key === 'fields') return {id,name:i?'Area':'Status',isIssueField:!!i,dataType:'SINGLE_SELECT'};
      return {id,body:'Test, "quotes"\nline'};
    }).filter(row=>key!=='items'||states.split(',').includes(row.isArchived?'ARCHIVED':'NOT_ARCHIVED'));
    const page = {totalCount:all.length,nodes:all.slice(start,start+size),
      pageInfo:{hasNextPage:start+size<all.length,endCursor:String(start+size)}};
    change(page,key,start);
    return {data:{node:{...board,[key]:page}}};
  };
}

test('enumerates each connection beyond 30 metadata and 200 items, preserving order and IDs',async()=>{
  const result = await exportProject({...args,archive:'all'},fake());
  assert.equal(result,await exportProject({...args,archive:'all',pageSize:100},fake()));
  const report = JSON.parse(result);
  for (const [key,n] of Object.entries(totals)) {
    assert.equal(report[key].nodes.length,n);
    assert.equal(report[key].complete,true);
    assert.equal(report[key].nodes[n-1].id,key+(n-1));
  }
  assert.equal(report.items.nodes[1].content.state,'MERGED');
  assert.equal(report.items.nodes[2].content.parent.id,'parent');
  assert.equal(report.scope.unavailableContent,1);
  assert.equal(report.scope.statusAvailable,true);
});
test('archive selection defaults to active and isolates archived items',async()=>{
  const active = JSON.parse(await exportProject(args,fake()));
  assert.equal(active.items.nodes.length,126);
  const archived = JSON.parse(await exportProject({...args,archive:'archived'},fake()));
  assert.equal(archived.items.nodes.length,125);
  assert.ok(archived.items.nodes.every(row=>row.isArchived));
});
test('fails explicitly on pagination gaps, partial errors and duplicate IDs',async()=>{
  await assert.rejects(exportProject(args,fake(p=>{p.pageInfo.hasNextPage=false;})),/Truncated/);
  await assert.rejects(exportProject(args,fake(p=>{p.pageInfo.endCursor=null;})),/pagination/);
  await assert.rejects(exportProject(args,fake(p=>{p.nodes[0]=p.nodes[1];})),/duplicate/);
  await assert.rejects(exportProject(args,fake((p,k,start)=>{if(start)p.totalCount++;})),/count changed/);
  await assert.rejects(exportProject(args,()=>({data:{},errors:[{}]})),/incomplete/);
});
test('CSV escapes embedded commas, quotes and line breaks and preserves JSON',async()=>{
  const rows = (await exportProject({...args,format:'csv'},fake())).trimEnd().split('\r\n');
  assert.equal(rows[0],'section,index,json');
  const payload = rows.find(line=>line.startsWith('views,0,')).slice(9,-1).replaceAll('""','"');
  assert.equal(JSON.parse(payload).body,'Test, "quotes"\nline');
});
