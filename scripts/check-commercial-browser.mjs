/* global document, innerWidth */
// Deterministic browser acceptance test for the offline quote UI.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createCommercialPreview } from './preview-commercial.mjs';
const server=createCommercialPreview();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try {
  browser=await chromium.launch(process.env.PREVIEW_CHROMIUM_PATH?{executablePath:process.env.PREVIEW_CHROMIUM_PATH}:{});
  const page=await browser.newPage({viewport:{width:1280,height:900}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.waitForFunction(()=>document.querySelector('#recommended').textContent==='professional');
  assert.equal(await page.locator('#invoice').textContent(),'$89.00');
  assert.equal(await page.locator('#gross').textContent(),'$106,800.00');
  assert.equal(await page.locator('#contribution').textContent(),'$5,120.00');
  await page.getByLabel('Annual',{exact:true}).check();
  assert.equal(await page.locator('#invoice').textContent(),'$890.00');
  assert.equal(await page.locator('#gross').textContent(),'$89,000.00');
  await page.locator('#credits').fill('1000001');
  assert.match(await page.locator('#quote-status').textContent(),/No listed plan/);
  await page.locator('#overage').check();assert.equal(await page.locator('#recommended').textContent(),'scale');
  await page.locator('#overage').uncheck();await page.locator('#credits').fill('100000');
  for(const width of [390,768,1280]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`horizontal overflow at ${width}`)}
  assert.deepEqual(errors,[]);console.log('Commercial browser acceptance passed: monthly/annual, opt-in overage, three viewport widths, no JS errors.');
}finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
