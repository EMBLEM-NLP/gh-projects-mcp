import { reportFallback } from './fallback-audit.mjs';
/**
 * GitHub Projects workflow authoring that is still UI-only.
 * Browser code is loaded lazily so normal API-backed server startup remains headless-safe.
 */
import { z } from 'zod';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gh } from './gql.mjs';
import { makeOwnerRoot } from './helpers.mjs';
import { CDP_PORT, launchEdgeWithCDP, delay, screenshot } from './cdp.mjs';
import { assertBrowserUiAvailable } from './runtime-capabilities.mjs';

const resolveOwnerRoot = makeOwnerRoot(gh);

function text(value) {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] };
}

function errorText(error) {
  return { isError: true, content: [{ type: 'text', text: error?.message ?? String(error) }] };
}

const SEL = {
  workflowsListReady: '[role="list"], [role="listitem"], main',
  repoPickerFragile: 'input[placeholder*="repository" i], input[aria-label*="repository" i]',
  filterInput: 'input[aria-label*="filter" i]',
};

function projectWorkflowsUrl(owner, number) {
  const segment = resolveOwnerRoot(owner) === 'organization' ? 'orgs' : 'users';
  return `https://github.com/${segment}/${owner}/projects/${number}/workflows`;
}

async function getWorkflowsPage(browser, workflowsUrl) {
  let page;
  outer: for (const context of browser.contexts()) {
    for (const candidate of context.pages()) {
      if (candidate.url().includes('github.com')) {
        page = candidate;
        break outer;
      }
    }
  }
  if (!page) {
    const context = browser.contexts()[0] ?? await browser.newContext();
    page = await context.newPage();
  }
  await page.goto(workflowsUrl, { waitUntil: 'load', timeout: 60_000 });
  try {
    await page.keyboard.press('Escape');
    await delay(300);
  } catch { /* ignore */ }
  await page.waitForSelector(SEL.workflowsListReady, { timeout: 30_000 });
  return page;
}

async function openWorkflow(page, workflowName) {
  const strategies = [
    () => page.getByRole('link', { name: new RegExp(workflowName, 'i') }),
    () => page.getByRole('button', { name: new RegExp(workflowName, 'i') }),
    () => page.getByText(new RegExp(`^${workflowName}$`, 'i')).first(),
  ];
  for (const strategy of strategies) {
    try {
      const element = strategy();
      if (await element.isVisible({ timeout: 3000 })) {
        await element.click();
        await page.waitForTimeout(800);
        return;
      }
    } catch { /* try next */ }
  }
  throw new Error(`Could not find a "${workflowName}" workflow on this project's Workflows page.`);
}

async function setWorkflowRepo(page, repo) {
  const strategies = [
    () => page.getByRole('button', { name: /add repository|choose a repository|filter by repository/i }),
    () => page.locator(SEL.repoPickerFragile).first(),
  ];
  let opened = false;
  for (const strategy of strategies) {
    try {
      const element = strategy();
      if (await element.isVisible({ timeout: 3000 })) {
        await element.click();
        await page.waitForTimeout(400);
        opened = true;
        break;
      }
    } catch { /* try next */ }
  }
  if (!opened) throw new Error('Could not find the workflow repository picker.');

  await page.keyboard.type(repo);
  await page.waitForTimeout(800);
  const repoName = repo.includes('/') ? repo.split('/')[1] : repo;
  const option = page.getByRole('option', { name: new RegExp(repoName, 'i') })
    .or(page.getByRole('menuitem', { name: new RegExp(repoName, 'i') }));
  if (await option.isVisible({ timeout: 3000 }).catch(() => false)) {
    await option.click();
  } else {
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(400);
  try { await page.keyboard.press('Escape'); } catch { /* ignore */ }
}

function workflowFilterInput(page) {
  return page.getByPlaceholder(/filter/i).or(page.locator(SEL.filterInput));
}

export async function setWorkflowFilter(page, filterText = '') {
  const input = workflowFilterInput(page);
  if (!await input.isVisible({ timeout: 3000 }).catch(() => false)) {
    throw new Error('Could not find the workflow filter input.');
  }
  await input.fill(filterText ?? '');
  await page.waitForTimeout(300);
}

async function enableAndSaveWorkflow(page) {
  try {
    const toggle = page.getByRole('switch', { name: /enable|on\b/i })
      .or(page.getByRole('checkbox', { name: /enable/i }));
    if (await toggle.isVisible({ timeout: 2000 })) {
      const checked = await toggle.isChecked().catch(() => null);
      if (checked === false) {
        await toggle.click();
        await page.waitForTimeout(300);
      }
    }
  } catch { /* workflow type may not expose an explicit toggle */ }

  const saveButton = page.getByRole('button', { name: /^save$|^update$/i });
  if (!await saveButton.isVisible({ timeout: 3000 }).catch(() => false)) {
    throw new Error('Could not find a Save/Update button for this workflow panel.');
  }
  await saveButton.click();
  await page.waitForTimeout(1000);
}

export async function readWorkflowVerification(page, repo, expectedFilter, workflowName = 'Auto-add to project') {
  const failed = { verified: false, repoVerified: false, enabledVerified: false, filterVerified: false, actualFilter: null };
  if (typeof repo !== 'string' || !/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i.test(repo) ||
      /\/\.{1,2}$/.test(repo) || typeof expectedFilter !== 'string' || typeof workflowName !== 'string' || !workflowName.trim()) return failed;
  try {
    // Take one snapshot after reopening. Never combine page text, picker options,
    // hidden controls or observations from different workflow panels.
    const named = { name: workflowName, exact: true };
    const panel = page.getByRole('region', named).or(page.getByRole('form', named));
    const observed = await panel.evaluateAll(panels => {
      const visible = el => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
        !el.closest('[hidden], [inert], [aria-hidden="true" i], [aria-disabled="true" i], [aria-busy="true" i]');
      if (panels.length !== 1 || !visible(panels[0])) return null;
      const one = selector => {
        const matches = panels[0].querySelectorAll(selector);
        const el = matches[0];
        const boundary = 'form, [role="form"], [role="region"], section[aria-label], section[aria-labelledby]';
        if (matches.length !== 1 || !visible(el) || el.matches(':disabled') ||
            el.closest(boundary) !== panels[0] || el.getAttribute('aria-labelledby') !== null ||
            el.getAttribute('form') !== null || (el.form && el.form !== panels[0]))
          throw Error('Missing or ambiguous control');
        return el;
      };
      const picker = one('button[aria-label*="repository" i], select[aria-label*="repository" i], input[aria-label*="repository" i]');
      const toggle = one('[role="switch"], [role="checkbox"], input[type="checkbox"]');
      const filter = one('input[placeholder*="filter" i], input[aria-label*="filter" i], textarea');
      if (new Set([picker, toggle, filter]).size !== 3 || filter.tagName !== 'INPUT' ||
          !['text', 'search'].includes(filter.type) ||
          !/^(?:filter|workflow filter)$/i.test(filter.getAttribute('aria-label')) ||
          /repo/i.test(filter.getAttribute('placeholder') ?? '')) return null;
      if (!['BUTTON', 'SELECT'].includes(picker.tagName) || !/^(?:repository|choose a repository|filter by repository)$/i.test(picker.getAttribute('aria-label')) ||
          ![null, 'false'].includes(picker.getAttribute('aria-expanded'))) return null;
      let selected = picker.innerText.trim();
      if (picker.tagName === 'SELECT') {
        if (picker.multiple || picker.selectedOptions.length !== 1) return null;
        selected = picker.selectedOptions[0].text.trim();
        if (picker.value !== selected || picker.selectedOptions[0].disabled || picker.selectedOptions[0].label.trim() !== selected) return null;
      } else if (picker.value && picker.value !== selected) return null;
      const aria = toggle.getAttribute('aria-checked');
      const checked = toggle.tagName === 'INPUT'
        ? toggle.type === 'checkbox' && toggle.checked === true && toggle.indeterminate === false &&
          [null, 'switch', 'checkbox'].includes(toggle.getAttribute('role')) && [null, 'true'].includes(aria)
        : ['switch', 'checkbox'].includes(toggle.getAttribute('role')) && aria === 'true';
      if (![null, 'true'].includes(toggle.getAttribute('aria-pressed')) ||
          ![null, 'on', 'checked', 'enabled'].includes(toggle.getAttribute('data-state')) ||
          !/^(?:on|enabled)?$/i.test(toggle.innerText.trim())) return null;
      const enabled = /^(?:enable|enable workflow|workflow enabled)$/i.test(toggle.getAttribute('aria-label')) && checked;
      return { selected, enabled, filter: filter.value };
    });
    if (!observed || typeof observed.filter !== 'string') return failed;
    const repoVerified = observed.selected === repo;
    const enabledVerified = observed.enabled === true;
    const filterVerified = observed.filter.trim() === expectedFilter.trim();
    return { verified: repoVerified && enabledVerified && filterVerified,
      repoVerified, enabledVerified, filterVerified, actualFilter: observed.filter };
  } catch {
    return failed;
  }
}

async function withWorkflowsPage(owner, number, fn) {
  reportFallback('autoadd');
  // Fail closed BEFORE attaching to Edge or importing Playwright when this
  // runtime cannot possibly use the browser-ui fallback (see
  // lib/runtime-capabilities.mjs) — e.g. any non-win32 container/hosted
  // environment such as a Codex sandbox or a remote Claude session.
  assertBrowserUiAvailable();
  const workflowsUrl = projectWorkflowsUrl(owner, number);
  await launchEdgeWithCDP(workflowsUrl);
  const { chromium } = await import('playwright');
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`);
  try {
    const page = await getWorkflowsPage(browser, workflowsUrl);
    const title = await page.title();
    if (title.toLowerCase().includes('sign in') || title.toLowerCase().includes('login')) {
      throw new Error('Not authenticated in Edge. Log into GitHub in Edge and retry.');
    }
    return await fn(page, workflowsUrl);
  } finally {
    await browser.close();
  }
}

const defaultOperations = {
  openWorkflow,
  setWorkflowRepo,
  setWorkflowFilter,
  enableAndSaveWorkflow,
  readWorkflowVerification,
};

export function makeWorkflowAutoaddHandler(withWorkflowsPageFn, operations = defaultOperations) {
  return async ({ owner, number, repo, filter, workflowName }) => {
    try {
      const name = workflowName ?? 'Auto-add to project';
      const expectedFilter = filter ?? '';
      const result = await withWorkflowsPageFn(owner, number, async (page, workflowsUrl) => {
        await operations.openWorkflow(page, name);
        await operations.setWorkflowRepo(page, repo);
        // Omission means "no filter", so always write the desired value. This
        // deliberately clears any previously configured filter when omitted.
        await operations.setWorkflowFilter(page, expectedFilter);
        await operations.enableAndSaveWorkflow(page);

        let verification;
        try {
          await page.goto(workflowsUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
          await page.waitForTimeout(1000);
          await operations.openWorkflow(page, name);
          verification = await operations.readWorkflowVerification(page, repo, expectedFilter, name);
        } catch {
          verification = { verified: false, repoVerified: false, enabledVerified: false, filterVerified: false, actualFilter: null };
        }

        if (verification?.verified !== true || verification.repoVerified !== true ||
            verification.enabledVerified !== true || verification.filterVerified !== true ||
            typeof verification.actualFilter !== 'string' || verification.actualFilter.trim() !== expectedFilter.trim()) {
          const shotPath = await screenshot(page, `workflow-autoadd-${owner}-${number}`, join(tmpdir(), 'gh-projects-mcp'));
          throw new Error(
            `Could not verify "${name}" after saving. repoVerified=${verification?.repoVerified}; enabledVerified=${verification?.enabledVerified}; ` +
            `filterVerified=${verification?.filterVerified}; actualFilter=${JSON.stringify(verification?.actualFilter)}. ` +
            `Screenshot saved to ${shotPath}.`,
          );
        }

        return {
          configured: repo,
          filter: filter ?? '(none — every issue and PR)',
          workflow: name,
          verified: true,
          verification: {
            repo: verification.repoVerified,
            enabled: verification.enabledVerified,
            filter: verification.filterVerified,
            actualFilter: verification.actualFilter,
          },
        };
      });
      return text(result);
    } catch (error) {
      return errorText(error);
    }
  };
}

export function registerWorkflowTools(server) {
  server.tool(
    'gh_project_workflow_autoadd_configure',
    'Configure GitHub Projects "Auto-add to project" through the browser-only Workflows UI. Omit filter to explicitly clear any existing filter and include every issue/PR. Requires local logged-in Edge/CDP and verifies both repository and filter after save.',
    {
      owner: z.string().describe('Project owner login (user or organization)'),
      number: z.number().int().positive().describe('Project number'),
      repo: z.string().describe('Repository to auto-add from, as owner/repo'),
      filter: z.string().optional().describe('GitHub Projects filter syntax. Omit to clear any existing filter.'),
      workflowName: z.string().optional().describe('Workflow card name; defaults to Auto-add to project'),
    },
    makeWorkflowAutoaddHandler(withWorkflowsPage),
  );
}
