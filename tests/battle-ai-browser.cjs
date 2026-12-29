'use strict';
// Exercise the file:// artifact without a local server or a network.
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const {resolve} = require('node:path');
const {chromium} = require(process.env.OMNI_PLAYWRIGHT_PATH || 'playwright');

async function run(browser,width) {
  const ctx = await browser.newContext({offline:true,viewport:{width,height:920},
    hasTouch:width<600,reducedMotion:'reduce',locale:'zh-CN'});
  const page = await ctx.newPage(), errors = [], network = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{ if (/^https?:/.test(r.url())) network.push(r.url()); });
  page.setDefaultTimeout(90000);
  const loc = s=>page.locator(s).first();
  const click = s=>width<600 ? loc(s).tap() : loc(s).click();
  const wait = s=>loc(s).waitFor({state:'visible'});
  const fit = async()=>assert(await page.evaluate(()=>[document.documentElement,document.body]
    .every(node=>node.scrollWidth<=innerWidth)));
  const quit = async()=>{
    await click('#leave');await click('#quit');await wait('#start:enabled');
  };
  try {
    await page.goto(pathToFileURL(resolve('build/battle-ai/challenge.html')).href,{waitUntil:'domcontentloaded'});
    await wait('#start:enabled, #error:visible');
    assert.equal(await loc('#error').textContent(),'');
    await fit();
    await click('#start');await wait('#orders .choices button');await click('#assist');
    await wait('#heading:has-text("回合")');
    await loc('#orders button').focus();await page.keyboard.press('Enter');
    await loc('#submit').focus();await page.keyboard.press('Space');
    await wait('#heading:has-text("2"), #heading:has-text("换人")');
    await click('#auto');await wait('#auto[aria-pressed=true]');
    await loc('#auto').press('Enter');await wait('#assist:enabled');
    assert.equal(await loc('#auto').getAttribute('aria-pressed'),'false');
    const paused = await loc('#heading').textContent();
    await page.waitForTimeout(1150);
    assert.equal(await loc('#heading').textContent(),paused);
    await fit();
    await click('#leave');await page.keyboard.press('Escape');
    assert(!await loc('#confirm').isVisible());
    await quit();
    await click('#redraft');await wait('#start:enabled');await click('#custom');
    await loc('#raw').fill('[{"species":"Unknown","moves":["Garbage"]}]');
    await click('#start');await wait('#error:visible');
    assert(await loc('#raw').inputValue());
    await fit();
    await loc('#raw').fill('Dragonite @ Heavy-Duty Boots\nAbility: Multiscale\nTera Type: Normal\n'+
      'EVs: 252 Atk / 4 SpD / 252 Spe\nAdamant Nature\n- Dragon Dance\n- Extreme Speed\n- Earthquake\n- Ice Spinner');
    await click('#start');await wait('#arena:visible');
    await click('#orders .choices button');await click('#submit');await wait('#heading:has-text("回合")');
    await click('#auto');await wait('#again:visible');await fit();
    const download = page.waitForEvent('download');
    await click('#save');assert.match((await download).suggestedFilename(),/p1.txt$/);
    await click('#again');await wait('#custom:enabled');await click('#custom');await wait('#start:enabled');
    await click('#generations button:first-child');await wait('#start:enabled');
    assert.equal(await loc('#format').inputValue(),'gen1ou');
    await click('#start');await wait('#heading:has-text("回合")');await quit();
    await click('#generations button:last-child');
    await loc('#format').selectOption('gen9vgc2025regi');
    await wait('#start:enabled');await click('#start');await wait('#orders .choices button');
    await click('#orders > button');await click('#submit');await wait('#heading:has-text("回合")');
    assert.equal(await page.locator('.action').count(),2);
    await fit();
    await loc('#mechanic0').selectOption('terastallize');await loc('#mechanic1').selectOption('terastallize');
    await click('.action:first-child .choices button');await click('.action:nth-child(2) .choices button');
    await click('#submit');await wait('#error:visible');
    assert.match(await loc('#error').textContent(),/不能同时/);
    await loc('#mechanic1').selectOption('');
    await click('.action:nth-child(2) .choices button');await click('#submit');
    await wait('#heading:has-text("2"), #heading:has-text("换人")');
    await quit();
    await loc('#format').selectOption('gen9championsvgc2026regmabo3');
    await wait('#start:enabled');await click('#start');await wait('#stage:has-text("对方公开队表")');
    assert.equal(await page.locator('#stage .enemy .unit').count(),6);
    assert.match(await loc('#context').textContent(),/第 1 局/);
    await page.evaluate(()=>document.documentElement.style.fontSize='200%');
    await fit();
    await click('#auto');
    await wait('#context:has-text("第 2 局")');
    await wait('#again:visible');
    assert.match(await loc('#context').textContent(),/系列赛结束/);
    await fit();
    assert.deepEqual(errors,[]);
    assert.deepEqual(network,[]);
    console.log('Offline browser passed',width);
  } finally { await ctx.close(); }
}
(async()=>{
  const browser = await chromium.launch({headless:true,executablePath:process.env.OMNI_CHROMIUM_PATH,
    args:['--disable-gpu','--disable-dev-shm-usage','--disable-background-networking']});
  try { for (const width of [1300,390]) await run(browser,width); }
  finally { await browser.close(); }
})().catch(e=>{ console.error(e);process.exitCode=1; });
