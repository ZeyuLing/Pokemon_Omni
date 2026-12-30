'use strict';
// Browser test against the built Worker and a short-lived in-memory SQLite DB.
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require(process.env.OMNI_PLAYWRIGHT_PATH || 'playwright');
const {preview}=require('./community-server.cjs');

async function run(server,browser,width,challenge='gen9ou') {
  const ctx=await browser.newContext({viewport:{width,height:980},hasTouch:width<600,
    locale:'zh-CN',reducedMotion:'reduce'});
  const page=await ctx.newPage(), errors=[], calls=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if (r.method()!=='GET') calls.push(r.method()+' '+new URL(r.url()).pathname);});
  page.setDefaultTimeout(120000);
  // Speed up the animation delay between automatic inputs only.
  await page.addInitScript(()=>{const original=setTimeout;window.setTimeout=(fn,t,...args)=>
    original(fn,t===850?10:t,...args);});
  const loc=s=>page.locator(s).first();
  const click=s=>width<600?loc(s).tap():loc(s).click();
  const wait=s=>loc(s).waitFor({state:'visible'});
  const fit=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const screenshot=async s=>{
    if (process.env.OMNI_SCREENSHOTS) await page.screenshot({
      path:path.join(process.env.OMNI_SCREENSHOTS,s+'-'+width+'.png'),fullPage:true});
  };
  const count=()=>server.db.prepare('SELECT count(*) AS n FROM matches').get().n;
  try {
    await page.goto(server.url+(width===390?'/#format=gen9ou&level=1':'/'));
    await wait('#start:enabled');
    await fit();
    await screenshot('setup');
    assert.match(await loc('#brief').innerText(),/单打/);
    assert.equal(await loc('#level').inputValue(),width===390?'1':'2');
    await ctx.grantPermissions(['clipboard-read','clipboard-write']);
    await click('#invite');
    const link=await page.evaluate(()=>navigator.clipboard.readText());
    assert.equal(link,server.url+'/#format=gen9ou&level='+(width===390?'1':'2'));
    await loc('#format').selectOption('gen9championsvgc2026regmabo3');
    await wait('#start:enabled');
    assert.match(await loc('#brief').innerText(),/双打.*三局两胜/);
    assert.match(await loc('#brief').innerText(),/公开队表/);
    for (const [format,clause] of [
      ['gen9vgc2025regjbo3',/受限宝可梦最多 2 只（含幻之宝可梦）/],
      ['gen9vgc2024reghbo3',/禁用悖谬宝可梦/],
    ]) {
      await loc('#format').selectOption(format);
      await wait('#start:enabled');
      assert.match(await loc('#brief').innerText(),clause);
      await fit();
    }
    await loc('#format').selectOption(challenge);
    await loc('#level').selectOption('2');
    await wait('#start:enabled');
    await click('#start');
    await click('#orders button:has-text("按阵容顺序补齐")');
    await click('#submit');
    await wait('#heading:has-text("回合")');
    await screenshot('match');
    await fit();
    await click('#assist');
    await wait('#submit:not([disabled]), #assist:enabled');
    await click('#auto');
    await wait('#again:visible');
    await wait('#contribute');
    if (challenge.endsWith('bo3')) assert.match(await loc('#context').textContent(),/系列赛结束/);
    await screenshot('result');
    await fit();
    assert.deepEqual(calls,[]);
    assert.equal(count(),0);
    assert(await loc('#send').isDisabled());
    assert(!(await loc('#allow').isChecked()));
    await click('#allow');
    assert.equal(count(),0);
    await click('#send');
    await wait('#receipt:visible');
    assert.match(await loc('#sent').innerText(),/已收到/);
    assert.equal(count(),1);
    const row=server.db.prepare('SELECT * FROM matches').get();
    assert.equal(row.format,challenge);
    assert.equal(row.level,undefined);
    const {games,level}=JSON.parse(row.tape);
    assert.equal(level,2);
    if (challenge.endsWith('bo3')) assert(games.length===2||games.length===3);
    else assert.equal(games.length,1);
    assert.equal(row.manual,1);
    assert.equal(row.aided,1);
    assert(row.automatic>0);
    if (process.env.OMNI_TEST_EXPORT) {
      const {writeFileSync}=require('node:fs');
      delete row.receipt_hash;
      writeFileSync(path.join(process.env.OMNI_TEST_EXPORT,'synthetic-'+width+'.json'),JSON.stringify(row));
    }
    const code=await loc('#receipt').innerText();
    assert.match(code,/^[a-f0-9]{48}$/);
    if (width<600) {
      await click('#undo');
      await wait('#sent:has-text("已处理")');
    } else {
      await click('#again');
      await wait('#start:enabled');
      assert.equal(await loc('#receipt').textContent(),'');
      await click('#privacy summary');
      await loc('#removeCode').fill(code);
      await click('#remove');
      await wait('#removed:has-text("已处理")');
    }
    await fit();
    assert.deepEqual(calls,['POST /api/matches','DELETE /api/matches']);
    assert.equal(count(),0);
    assert.deepEqual(errors,[]);
    console.log('Verified opt-in and withdrawal',width,challenge);
  } catch (e) {
    await screenshot('failure');
    console.error('Browser failures',errors,'status',await loc('#error').textContent());
    throw e;
  } finally { await ctx.close(); }
}
(async()=>{
  const server=await preview();
  try {
    const b=await chromium.launch({executablePath:process.env.OMNI_CHROMIUM_PATH,headless:true,
      timeout:240000,args:['--disable-gpu','--disable-dev-shm-usage','--disable-background-networking']});
    try {
      if (process.argv.includes('--series')) {
        const formats=Object.keys(require('../tools/battle-lab/arena/finalists-bo3.cjs'));
        const widths=[1360,390,320,412];
        assert(formats.length>0);
        for (const [i,format] of formats.entries()) await run(server,b,widths[i%widths.length],format);
      } else {
        for (const width of [1360,390,320]) await run(server,b,width);
      }
    }
    finally { await b.close(); }
  } finally { server.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
