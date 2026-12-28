// Actual MCP SDK in-memory client/server; synthesized event envelope (not native Codex).
import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {Server} from '@modelcontextprotocol/sdk/server/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {ListToolsRequestSchema,CallToolRequestSchema} from '@modelcontextprotocol/sdk/types.js';
import {contract,createRequest} from '../src/fixture61.mjs';
import {auditClient} from '../../../pilots/mobile-approval/swarm-fixtures/codex-acceptance/receipt-audit.mjs';
const server=new Server({name:'gh-projects-synthetic',version:'0.2.0'},{capabilities:{tools:{}}});
server.setRequestHandler(ListToolsRequestSchema,async()=>({tools:contract.tools.map(({name,description,inputSchema})=>({name,description,inputSchema}))}));
server.setRequestHandler(CallToolRequestSchema,async req=>{const data=await createRequest()({method:'POST',path:'/ops/'+req.params.name,body:req.params.arguments??{}});return {content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data}});
const [s,c]=InMemoryTransport.createLinkedPair();await server.connect(s);const client=new Client({name:'test-only-client',version:'1'});await client.connect(c);
try{
 assert.equal((await client.listTools()).tools.length,61);
 const events=[],calls=[];for(const [n,tool] of ['gh_runtime_version','gh_tool_inventory','gh_preflight'].entries()){
  const item={type:'mcp_tool_call',server:'gh-projects-synthetic',id:'fixture-'+n,tool,arguments:{}};
  events.push({type:'item.started',item});let result=await client.callTool({name:tool,arguments:{}});events.push({type:'item.completed',item:{...item,status:'completed',result}});
  calls.push({tool,arguments:{},checks:[{path:['ok'],value:true},{path:['synthetic'],value:true},{path:['operation'],value:tool}]});
 }
 const report=auditClient({text:events.map(x=>JSON.stringify(x)).join('\n'),plan:{surface:'synthetic-harness',route:'direct',server:'gh-projects-synthetic',calls}});assert.equal(report.nativeReceiptChecksPassed,true);assert.equal(report.actualSurfaceAttested,false);
 console.log(JSON.stringify({sdkDirectDiscovery:61,syntheticReceiptCount:report.rows.length,parserPassed:true,actualCodexSurface:false}));
}finally{await client.close();await server.close()}

