import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { compareHosted } from '../lib/surface-parity.mjs';
export { compareHosted };
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const read=p=>JSON.parse(readFileSync(p,'utf8'));
  const summary=compareHosted(read(new URL('../contracts/tools.json',import.meta.url)),read(process.argv[2]),read(process.argv[3]));
  console.log(JSON.stringify(summary,null,2));
  if(summary.reviewRequired)process.exitCode=1;
}
