import { DynamicWorkerExecutor } from '@cloudflare/codemode';
import { openApiMcpServer } from '@cloudflare/codemode/mcp';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createRequest, spec } from './fixture61.mjs';

const maxInput = 12 * 1024, maxOutput = 8 * 1024, maxCode = 4 * 1024, maxWrappedCode = 512 * 1024;
const byteLength = x => new TextEncoder().encode(x).length;
const error = (status,message) => new Response(message,{status});
async function boundedBody(stream) {
 const reader = stream?.getReader();
 if (!reader) return new Uint8Array();
 const out = new Uint8Array(maxInput);
 let length=0;
 for (;;) {
  const {done,value}=await reader.read();
  if(done) return out.subarray(0,length);
  if(length+value.byteLength>maxInput) {
   await reader.cancel();
   return null;
  }
  out.set(value,length);
  length += value.byteLength;
 }
}

export default {
 async fetch(request, env, ctx) {
  const url=new URL(request.url);
  if (!['127.0.0.1','localhost','[::1]'].includes(url.hostname)) return error(403,'Local fixture only');
  if (url.pathname!== '/mcp'|| url.search) return error(404,'Not found');
  const origin=request.headers.get('origin');
  if (origin && origin!==url.origin) return error(403,'Unexpected origin');
  if (!env.LOADER) return error(503,'Local Worker loader unavailable');
  if (request.method === 'POST') {
   if (Number(request.headers.get('content-length') ?? 0) > maxInput) return error(413,'Request too large');
   const body=await boundedBody(request.body);
   if (!body) return error(413,'Request too large');
   try {
    const decoded=JSON.parse(new TextDecoder().decode(body));
    if (!decoded || typeof decoded!== 'object' || Array.isArray(decoded)) return error(400,'Expected one MCP message');
    const code=decoded.params?.arguments?.code;
    if (decoded.method==='tools/call' && typeof code==='string' && byteLength(code)>maxCode) {
      return Response.json({jsonrpc:'2.0',id:decoded.id??null,result:{isError:true,content:[{type:'text',text:'Fixture code limit exceeded'}]}});
    }
   } catch { return error(400,'Expected one JSON message'); }
   request=new Request(request,{body});
  }
  const inner=new DynamicWorkerExecutor({loader:env.LOADER,timeout:4000,globalOutbound:null});
  const executor={
   async execute(code,providers,options) {
    if (typeof code!=='string'||byteLength(code)>maxWrappedCode) return {result:null,error:'Fixture code limit exceeded'};
    try {
     const response=await inner.execute(code,providers,options);
     if (response.error) return {result:null,error:'Read-only fixture rejected the code or a request'};
     // The SDK captures sandbox console logs. Keep neither logs nor raw errors in the result.
     const serialized=JSON.stringify(response.result ?? null);
     if (byteLength(serialized)>maxOutput) return {result:null,error:'Fixture output limit exceeded'};
     return {result:response.result};
    } catch { return {result:null,error:'Read-only fixture rejected the code or a request'}; }
   },
  };
  const server=openApiMcpServer({
   spec,executor,request:createRequest(),
   name:'gh-projects-code-mode-fixture61',version:'0.2.0',
   description:'A loopback-only 61-route synthetic Projects fixture. Discovery, scoped reads, inert proposals, and typed denials only. No real mutations.',
  });
  const transport=new WebStandardStreamableHTTPServerTransport({enableJsonResponse:true});
  await server.connect(transport);
  try { return await transport.handleRequest(request); }
  finally { ctx.waitUntil(server.close()); }
 },
};

