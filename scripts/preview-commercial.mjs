#!/usr/bin/env node
// An offline planning UI, NOT the authenticated hosted service. Fixed route
// allowlist so this preview cannot serve credentials or other checkout files.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const routes = new Map([
  ['/', ['../web/commercial/index.html','text/html; charset=utf-8']],
  ['/preview.css',['../web/commercial/preview.css','text/css; charset=utf-8']],
  ['/preview.mjs',['../web/commercial/preview.mjs','text/javascript; charset=utf-8']],
  ['/pricing.mjs',['../commercial/pricing.mjs','text/javascript; charset=utf-8']],
]);
export function createCommercialPreview(){return createServer(async(req,res)=>{
  const route=routes.get(req.url);
  if(req.method!=='GET'||!route){res.writeHead(req.method==='GET'?404:405);res.end();return;}
  try { const body=await readFile(new URL(route[0],import.meta.url));res.writeHead(200,{'Content-Type':route[1],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"});res.end(body); }catch{res.writeHead(500);res.end();}
});}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const port=Number(process.env.PREVIEW_PORT??8080);createCommercialPreview().listen(port,'127.0.0.1',()=>process.stdout.write(`Commercial preview: http://127.0.0.1:${port}\n`));}
