import { test, expect } from '@playwright/test';
import { gathering, dish, T, M } from '../helpers.js';
import { exportDocument } from '../../src/transfer.js';
import { schedule } from '../../src/scheduler.js';

async function example(page) {
  await page.goto('./'); await page.getByRole('button', { name: 'Try a weekend menu' }).click();
  await expect(page.getByRole('heading', { name: 'A weekend around the table' })).toBeVisible();
}
async function build(page) {
  await page.getByRole('button', { name: 'Build cooking plan', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your proposed cooking plan' })).toBeVisible();
  await page.getByRole('button', { name: 'Accept cooking plan', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'The cooking plan', exact: true })).toBeVisible();
}
async function importPlan(page, g, copy = false) {
  await page.locator('#import-file').setInputFiles({ name:'plan.json',mimeType:'application/json',buffer:Buffer.from(exportDocument(g)) });
  await expect(page.getByRole('heading',{name:'Import this gathering?'})).toBeVisible();
  await page.getByRole('button',{name:copy?'Import a fresh copy':'Import with progress',exact:true}).click();
  await expect(page.locator('#editor')).not.toBeVisible();
}

test('mobile example menu, accept plan, reload, timeline, filtering and no overflow', async ({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));await example(page);await build(page);
  await expect(page.locator('.schedule-row')).toHaveCount(5);
  await page.reload();await page.getByRole('tab',{name:/Cooking plan/}).click();await expect(page.locator('.schedule-row')).toHaveCount(5);
  await page.getByRole('button',{name:'Appliances',exact:true}).click();await expect(page.locator('.timeline-lane')).toHaveCount(2);
  await page.getByRole('button',{name:'Checklist',exact:true}).click();await page.locator('#occasion-filter').selectOption({label:'Sunday lunch'});await expect(page.locator('.schedule-row')).toHaveCount(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(errors).toEqual([]);
});
test('edit serving occasions, add a dish and step, then preserve explicit zero overage',async({page})=>{
  await example(page);await page.locator('button[data-action=settings]').first().click();
  await page.locator('input[name=gapMinutes]').fill('0');await page.locator('input[name=extraPerHour]').fill('0');
  await page.getByRole('button',{name:'+ Add serving occasion',exact:true}).click();
  await page.locator('input[name=occasionName2]').fill('Monday brunch');await page.getByRole('button',{name:'Save changes',exact:true}).click();
  await expect(page.getByText('Monday brunch',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'+ Add dish',exact:true}).click();await page.locator('input[name=name]').fill('Fruit salad');
  await page.locator('select[name=canHold]').selectOption('true');await page.locator('input[name=holdMinutes]').fill('30');await page.locator('input[name=holdMethod]').fill('Chilled');
  await page.locator('select[name=kind0]').selectOption('prep');await page.locator('input[name=minutes0]').fill('15');
  await page.locator('input[name=resource0]').first().uncheck();await page.locator('input[name=extra0]').fill('0');
  await page.getByRole('button',{name:'+ Add step',exact:true}).click();await page.locator('input[name=stepName1]').fill('Serve');await page.locator('select[name=kind1]').selectOption('finish');await page.locator('input[name=minutes1]').fill('1');
  await page.getByRole('button',{name:'Save changes',exact:true}).click();await expect(page.getByRole('heading',{name:'Fruit salad',exact:true})).toBeVisible();
  await page.reload();await expect(page.getByRole('heading',{name:'Fruit salad',exact:true})).toBeVisible();
});
test('offline reload retains state and can run the worker at the Pages subpath',async({page,context})=>{
  await example(page);await expect(page.locator('#offline-status')).toHaveText(/Ready offline/);
  await context.setOffline(true);await page.reload();await expect(page.getByRole('heading',{name:'A weekend around the table'})).toBeVisible();await build(page);
  await expect(page.locator('#offline-status')).toContainText('Ready offline');await context.setOffline(false);
});
test('export/import into empty browser, copy resets progress, unsafe HTML stays literal',async({page})=>{
  await page.goto('./');const g=gathering();g.name='Import <img src=x onerror=alert(1)>';dish(g,'A');g.schedule=schedule(g);
  await importPlan(page,g);await expect(page.locator('.hero h1')).toHaveText(g.name);expect(await page.locator('.hero img').count()).toBe(0);
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'Export backup',exact:true}).click();expect((await download).suggestedFilename()).toMatch(/\.json$/);
  await page.locator('#import-file').setInputFiles({name:'plan.json',mimeType:'application/json',buffer:Buffer.from(exportDocument(g))});await page.getByRole('button',{name:'Import a fresh copy',exact:true}).click();await expect(page.locator('.hero h1')).toHaveText(g.name+' (copy)');
});
test('invalid imports and storage failures do not destroy the current menu',async({page})=>{
  await example(page);await page.locator('#import-file').setInputFiles({name:'broken.json',mimeType:'application/json',buffer:Buffer.from('{bad')});await expect(page.locator('#notice')).toContainText('not valid JSON');await expect(page.locator('.hero h1')).toHaveText('A weekend around the table');
  await page.evaluate(()=>{indexedDB.open=()=>{throw Error('Simulated quota/storage failure');};});
  await page.getByRole('button',{name:'+ Add dish',exact:true}).click();await page.locator('input[name=name]').fill('Unsaved dish');await page.getByRole('button',{name:'Save changes',exact:true}).click();
  await expect(page.locator('#notice')).toContainText('Not saved');await expect(page.getByRole('heading',{name:'Unsaved dish'})).toBeVisible();
  await page.getByRole('button',{name:'Export backup',exact:true}).click();
});
test('two tabs reject stale writes and offer reload without silently overwriting',async({page,context})=>{
  await example(page);const other=await context.newPage();await other.goto('./');
  await page.locator('button[data-action=settings]').first().click();await page.locator('input[name=name]').fill('Saved in tab one');await page.getByRole('button',{name:'Save changes',exact:true}).click();
  await expect(other.locator('#notice')).toContainText('another tab');await other.getByRole('button',{name:'Reload saved version',exact:true}).click();await expect(other.locator('.hero h1')).toHaveText('Saved in tab one');
});
test('recipe timer restoration excludes padding; progress makes a reviewed replan',async({page})=>{
  await page.goto('./');const g=gathering(),d=dish(g,'Timer dish',60,120);const now=Date.now();g.planningStart=now-2*60*M;g.occasions[0].servingAt=Math.ceil((now+60*M)/M)*M;
  d.steps[0].progress={start:now-10*M,end:null};g.schedule=schedule(g,{now});expect(g.schedule.status).toBe('ready');
  await importPlan(page,g);await page.getByRole('tab',{name:/Cooking plan/}).click();await expect(page.locator('[data-timer]')).toContainText('until recipe check');
  await page.reload();await page.getByRole('tab',{name:/Cooking plan/}).click();await expect(page.locator('[data-timer]')).toContainText('until recipe check');
  await page.getByRole('button',{name:'Done',exact:true}).click();await expect(page.getByRole('heading',{name:'Your proposed cooking plan'})).toBeVisible();await page.getByRole('button',{name:'Accept cooking plan',exact:true}).click();await expect(page.getByText('Completed',{exact:true})).toBeVisible();
});
test('print uses readable checklist and hides interactive controls',async({page})=>{
  await example(page);await build(page);await page.emulateMedia({media:'print'});await expect(page.locator('.hero')).toBeVisible();await expect(page.locator('.row-actions').first()).not.toBeVisible();await expect(page.locator('.schedule-row').first()).toBeVisible();
});
