import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeWorkflowAutoaddHandler,
  setWorkflowFilter,
  readWorkflowVerification,
} from '../lib/tools-workflows.mjs';

function fakePage() {
  return {
    async goto() {},
    async waitForTimeout() {},
    async screenshot() {},
  };
}

function fakeFilterPage({ bodyText = 'EMBLEM-NLP/example', inputValue = '' } = {}) {
  let filled;
  const locator = {
    or() { return this; },
    async isVisible() { return true; },
    async fill(value) { filled = value; },
    async inputValue() { return inputValue; },
  };
  return {
    get filled() { return filled; },
    getByPlaceholder() { return locator; },
    locator() { return locator; },
    async waitForTimeout() {},
    async evaluate() { return bodyText; },
  };
}

function makeOperations(overrides = {}) {
  return {
    async openWorkflow() {},
    async setWorkflowRepo() {},
    async setWorkflowFilter() {},
    async enableAndSaveWorkflow() {},
    async readWorkflowVerification(_page, _repo, expectedFilter) {
      return { verified: true, repoVerified: true, enabledVerified: true, filterVerified: true, actualFilter: expectedFilter };
    },
    ...overrides,
  };
}

function pageRunner(page = fakePage()) {
  return async (_owner, _number, fn) => fn(page, 'https://github.com/orgs/EMBLEM-NLP/projects/3/workflows');
}

test('setWorkflowFilter clears the DOM input when filter is omitted', async () => {
  const page = fakeFilterPage({ inputValue: 'old-filter' });
  await setWorkflowFilter(page, undefined);
  assert.equal(page.filled, '');
});

test('readWorkflowVerification requires both repository and filter to match', async () => {
  const stale = await readWorkflowVerification(
    workflowPage({ filter: 'old-filter' }),
    'EMBLEM-NLP/example',
    'new-filter',
  );
  assert.equal(stale.repoVerified, true);
  assert.equal(stale.filterVerified, false);
  assert.equal(stale.verified, false);

  const current = await readWorkflowVerification(
    workflowPage({ filter: 'new-filter' }),
    'EMBLEM-NLP/example',
    'new-filter',
  );
  assert.equal(current.verified, true);
});

test('omitting filter explicitly writes an empty filter to clear previous configuration', async () => {
  const seen = [];
  const operations = makeOperations({
    async setWorkflowFilter(_page, value) { seen.push(value); },
  });
  const result = await makeWorkflowAutoaddHandler(pageRunner(), operations)({
    owner: 'EMBLEM-NLP', number: 3, repo: 'EMBLEM-NLP/example',
  });
  assert.equal(result.isError, undefined);
  assert.deepEqual(seen, ['']);
  assert.match(result.content[0].text, /none — every issue and PR/);
});

test('explicit workflow filter is written and re-verified after save', async () => {
  const seen = [];
  const operations = makeOperations({
    async setWorkflowFilter(_page, value) { seen.push(value); },
    async readWorkflowVerification(_page, _repo, expectedFilter) {
      return { verified: true, repoVerified: true, enabledVerified: true, filterVerified: true, actualFilter: expectedFilter };
    },
  });
  const result = await makeWorkflowAutoaddHandler(pageRunner(), operations)({
    owner: 'EMBLEM-NLP', number: 3, repo: 'EMBLEM-NLP/example', filter: 'is:issue label:ready',
  });
  assert.equal(result.isError, undefined);
  assert.deepEqual(seen, ['is:issue label:ready']);
  const payload = JSON.parse(result.content[0].text);
  assert.equal(payload.verified, true);
  assert.equal(payload.verification.filter, true);
  assert.equal(payload.verification.actualFilter, 'is:issue label:ready');
});

test('repo match cannot hide a silently failed filter edit', async () => {
  const operations = makeOperations({
    async readWorkflowVerification() {
      return { verified: false, repoVerified: true, filterVerified: false, actualFilter: 'old-filter' };
    },
  });
  const page = fakePage();
  const result = await makeWorkflowAutoaddHandler(pageRunner(page), operations)({
    owner: 'EMBLEM-NLP', number: 3, repo: 'EMBLEM-NLP/example', filter: 'new-filter',
  });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /repoVerified=true/);
  assert.match(result.content[0].text, /filterVerified=false/);
  assert.match(result.content[0].text, /old-filter/);
});

test('workflowName override is forwarded to both configuration and verification opens', async () => {
  const names = [];
  const operations = makeOperations({
    async openWorkflow(_page, name) { names.push(name); },
  });
  const result = await makeWorkflowAutoaddHandler(pageRunner(), operations)({
    owner: 'EMBLEM-NLP', number: 3, repo: 'EMBLEM-NLP/example', workflowName: 'Custom auto-add',
  });
  assert.equal(result.isError, undefined);
  assert.deepEqual(names, ['Custom auto-add', 'Custom auto-add']);
});

test('driver errors surface as MCP errors instead of throwing', async () => {
  const handler = makeWorkflowAutoaddHandler(async () => { throw new Error('No Edge DevTools endpoint'); }, makeOperations());
  const result = await handler({ owner: 'EMBLEM-NLP', number: 3, repo: 'EMBLEM-NLP/example' });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /No Edge DevTools endpoint/);
});

function workflowPage({ repo='EMBLEM-NLP/example', filter='', name='Auto-add to project',
  panelCount=1, mutate=()=>{} }={}) {
  function element(tagName, label, attrs={}) {
    return { tagName, innerText:'', attrs: { 'aria-label':label, ...attrs },
      getAttribute(key) { return this.attrs[key] ?? null; },
      checkVisibility() { return !this.hidden; },
      closest(selector) { return selector.startsWith('form,') ? (this.nested ?? panel) : (this.blocked ?? null); },
      matches() { return this.disabled === true; } };
  }
  const controls = {
    repo: [{ ...element('BUTTON','Repository'), innerText:repo }],
    enabled: [{ ...element('INPUT','Enable workflow'), type:'checkbox', checked:true, indeterminate:false }],
    filter: [{ ...element('INPUT','Filter'), type:'text', value:filter }],
  };
  mutate(controls);
  const panel = { ...element('FORM',name), querySelectorAll(selector) {
    if(selector.startsWith('button[')) return controls.repo;
    if(selector.startsWith('[role=')) return controls.enabled;
    if(selector.startsWith('input[')) return controls.filter;
    throw Error('Unexpected selector');
  }};
  return { ...fakePage(), async evaluate(){ return 'EMBLEM-NLP/example'; },
    getByRole(role,options){
      assert.ok(['region','form'].includes(role));
      return { or(){return this;}, async evaluateAll(fn){
        return fn(options.name===name && options.exact ? Array(panelCount).fill(panel) : []);
      }};
    }};
}

test('reported disabled wrong-owner page text cannot verify a save',async()=>{
  const page=fakeFilterPage({bodyText:'DISABLED OTHER/fixture',inputValue:'is:issue'});
  assert.equal((await readWorkflowVerification(page,'EXPECTED/fixture','is:issue')).verified,false);
});

for(const repo of ['OTHER/example','example','EMBLEM-NLP/example-extra','XEMBLEM-NLP/example',
  'EMBLEM-NLP/Example','EMBLEM-NLP/example\nOTHER/example','']) {
  test('reject noncanonical selection '+JSON.stringify(repo),async()=>{
    const v=await readWorkflowVerification(workflowPage({repo}),'EMBLEM-NLP/example','');
    assert.equal(v.verified,false);
    assert.equal(v.repoVerified,false);
  });
}

for(const [fault,mutate] of Object.entries({
  explicitForeignForm:c=>c.filter[0].attrs.form='otherWorkflow',
  foreignFormOwner:c=>c.repo[0].form={},
  nestedSwitch:c=>c.enabled[0].nested={},
  nestedPicker:c=>c.repo[0].nested={},
  filterSearch:c=>c.filter[0].attrs['aria-label']='Filter repositories',
  repositoryPlaceholder:c=>c.filter[0].attrs.placeholder='Filter repositories',
  checkboxFilter:c=>c.filter[0].type='checkbox',
  textareaFilter:c=>c.filter[0].tagName='TEXTAREA',
  labelConflict:c=>c.repo[0].attrs['aria-labelledby']='other',
  pickerConflict:c=>c.repo[0].value='OTHER/example',
  unknownExpanded:c=>c.repo[0].attrs['aria-expanded']='unknown',
  staleText:c=>c.enabled[0].innerText='Disabled',
  staleState:c=>c.enabled[0].attrs['data-state']='off',
  conflictingPressed:c=>c.enabled[0].attrs['aria-pressed']='false',
  unchecked:c=>c.enabled[0].checked=false,
  mixed:c=>c.enabled[0].indeterminate=true,
  contradictory:c=>c.enabled[0].attrs['aria-checked']='false',
  unrelated:c=>c.enabled[0].attrs['aria-label']='Enable notifications',
  hidden:c=>c.enabled[0].hidden=true,
  disabled:c=>c.enabled[0].disabled=true,
  inert:c=>c.repo[0].blocked=true,
  openPicker:c=>c.repo[0].attrs['aria-expanded']='true',
  unreadable:c=>c.enabled[0].checkVisibility=()=>{throw Error('unreadable');},
  missingToggle:c=>c.enabled=[],
  missingPicker:c=>c.repo=[],
  missingFilter:c=>c.filter=[],
  duplicateToggle:c=>c.enabled.push(c.enabled[0]),
  duplicatePicker:c=>c.repo.push(c.repo[0]),
  duplicateFilter:c=>c.filter.push(c.filter[0]),
  unknownSwitch:c=>c.enabled[0].tagName='BUTTON',
  ambiguousSwitch:c=>{c.enabled[0].tagName='BUTTON';c.enabled[0].attrs['aria-checked']='mixed';},
  conflictingOption:c=>Object.assign(c.repo[0],{tagName:'SELECT',selectedOptions:[{text:'EMBLEM-NLP/example',label:'OTHER/example'}],value:'EMBLEM-NLP/example'}),
  staleSelection:c=>Object.assign(c.repo[0],{tagName:'SELECT',selectedOptions:[{text:'EMBLEM-NLP/example',label:'EMBLEM-NLP/example'}],value:'OTHER/example'}),
}))test('refuse '+fault,async()=>{
  const v=await readWorkflowVerification(workflowPage({mutate}),'EMBLEM-NLP/example','');
  assert.equal(v.verified,false);
});

test('reject missing, mismatched and ambiguous panels',async()=>{
  for(const options of [{panelCount:0},{name:'Other'},{panelCount:2}])
    assert.equal((await readWorkflowVerification(workflowPage(options),'EMBLEM-NLP/example','')).verified,false);
});

test('reopened named panel with selected repository, explicit ARIA switch and cleared filter',async()=>{
  const page=workflowPage({ name:'Custom',mutate:c=>{
    Object.assign(c.repo[0],{tagName:'SELECT',selectedOptions:[{text:'EMBLEM-NLP/example',label:'EMBLEM-NLP/example'}],value:'EMBLEM-NLP/example'});
    c.enabled[0].tagName='BUTTON';
    c.enabled[0].attrs.role='switch';
    c.enabled[0].attrs['aria-checked']='true';
  }});
  const r=await makeWorkflowAutoaddHandler(pageRunner(page),makeOperations({readWorkflowVerification}))({
    owner:'EMBLEM-NLP',number:3,repo:'EMBLEM-NLP/example',workflowName:'Custom'
  });
  assert.deepEqual(JSON.parse(r.content[0].text).verification,{repo:true,enabled:true,filter:true,actualFilter:''});
});

test('handler refuses inconsistent or legacy success summaries',async()=>{
  for (const overrides of [{enabledVerified:undefined},{enabledVerified:false},{repoVerified:false},
    {filterVerified:false},{verified:'true'},{actualFilter:'old'}]) {
    const ops=makeOperations({async readWorkflowVerification(){
      return {verified:true,repoVerified:true,filterVerified:true,enabledVerified:true,actualFilter:'',...overrides};
    }});
    const result=await makeWorkflowAutoaddHandler(pageRunner(),ops)({owner:'EMBLEM-NLP',number:3,repo:'EMBLEM-NLP/example'});
    assert.equal(result.isError,true);
  }
});

test('ARIA switch must not contradict its checked state',async()=>{
  for(const [key,value] of [['data-state','off'],['aria-pressed','false'],['text','Disabled']]){
    const page=workflowPage({mutate:c=>{
      const toggle=c.enabled[0];
      toggle.tagName='BUTTON';
      toggle.attrs.role='switch';
      toggle.attrs['aria-checked']='true';
      if(key==='text') toggle.innerText=value;
      else toggle.attrs[key]=value;
    }});
    assert.equal((await readWorkflowVerification(page,'EMBLEM-NLP/example','')).verified,false);
  }
});
