'use strict';
// Drive the indexed high-pair reader on disk, including the largest partition.
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.OMNI_PLAYWRIGHT_PATH || 'playwright');

async function inspect(browser,root,width) {
  const ctx=await browser.newContext({viewport:{width,height:900},offline:true,hasTouch:width<600,
    locale:'zh-CN',reducedMotion:'reduce'});
  const page=await ctx.newPage(),errors=[];
  page.setDefaultTimeout(150000);
  const fit=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const shot=async id=>{
    if (process.env.OMNI_SCREENSHOTS) await page.screenshot({
      path:path.join(process.env.OMNI_SCREENSHOTS,id+'-'+width+'.png')});
  };
  const click=async selector=>{
    const e=page.locator(selector).first();
    if (width<600) await e.tap();else await e.click();
  };
  page.on('request',r=>{if (!r.url().startsWith('file:')) errors.push(r.url());});
  page.on('pageerror',e=>errors.push(String(e)));
  try {
    const url=id=>pathToFileURL(path.join(root,id,'games.html')).href;
    const list=page.locator('#list a');
    await page.goto(url('gen9ou')+'#src=spl');
    await list.first().waitFor();
    assert.equal(await page.inputValue('#src'),'spl');
    assert.equal(await list.count(),24);
    assert.match(await page.innerText('nav'),/193 场/);
    await fit();
    await shot('cases');
    await click('#next');
    assert.match(await page.innerText('nav'),/第 2 /);
    assert.equal(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('page'),'2');
    await click('#prev');
    await page.fill('#q','smogtours-gen9ou-900666');
    assert.equal(await list.count(),1);
    await click('#list a');
    await page.waitForSelector('#events');
    assert.match(await page.innerText('h2'),/开场/);
    assert(!await page.isVisible('.winner'));
    await click('#next');
    assert.match(await page.innerText('h2'),/第 1 回合/);
    await click('#earlier summary');
    assert.match(await page.innerText('#earlier'),/开场 · 上场/);
    await click('#earlier summary');
    await shot('turn');
    await fit();
    await click('#last');
    assert.match(await page.innerText('.winner'),/方获胜|平局/);
    await click('#first');
    assert.equal(await page.innerText('.winner'),'');
    await page.goBack();
    await page.waitForSelector('#list a');
    await click('#reset');
    await page.selectOption('#src','ranked');
    await page.fill('#turns','20');
    await page.fill('#min','1800');
    await page.selectOption('#sort','rating');
    assert.equal(await list.count(),24);
    const metadata=await list.evaluateAll(rows=>rows.map(r=>[...r.querySelectorAll('span')].map(s=>s.textContent)));
    for (const [scores,turns] of metadata) {
      assert(scores.split(' / ').every(n=>+n>=1800));
      assert(parseInt(turns,10)>=20);
    }
    await fit();
    await page.goto(url('gen9vgc2025reggbo3'));
    await page.waitForSelector('#list a');
    assert.match(await page.innerText('nav'),/17,263 场/);
    await click('#list a');
    await page.waitForSelector('#events');
    await fit();
    assert(await page.isVisible('.short'));
    await click('#next');
    await fit();
    // The highest-rated pair in the pinned partition ended after turn one.
    assert(await page.isDisabled('#last'));
    assert(await page.isVisible('.winner'));
    await click('#first');
    await click('#last');
    assert(await page.isVisible('.winner'));
    assert.deepEqual(errors,[]);
    console.log('Local reader verified',width);
  } catch(e) {
    await shot('reader-failure');
    console.error('Page errors',errors,'stage',await page.locator('h1').count(),await page.title());
    throw e;
  } finally {await ctx.close();}
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.OMNI_CHROMIUM_PATH,headless:true,
    timeout:240000,args:['--disable-gpu','--disable-dev-shm-usage','--disable-background-networking']});
  try {
    for (const width of [1360,390,320]) await inspect(browser,path.resolve(process.argv[2] || 'pokemon_data'),width);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
