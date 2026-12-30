'use strict';
// Local inspection only. Opening the catalog must never send a network request.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.OMNI_PLAYWRIGHT_PATH || 'playwright');

(async()=>{
  const data=path.resolve(process.argv[2] || 'pokemon_data');
  const {totals,formats}=JSON.parse(fs.readFileSync(path.join(data,'index.json')));
  const reader=JSON.parse(fs.readFileSync(path.join(data,'_sources/reader.json')));
  const browser=await chromium.launch({executablePath:process.env.OMNI_CHROMIUM_PATH,headless:true,
    timeout:240000,args:['--disable-gpu','--disable-dev-shm-usage','--disable-background-networking']});
  try {
    for (const width of [1360,390,320]) {
      const ctx=await browser.newContext({viewport:{width,height:920},locale:'zh-CN',offline:true,hasTouch:width<600});
      try {
        const page=await ctx.newPage(),errors=[];
        page.setDefaultTimeout(120000);
        page.on('request',r=>{if(!r.url().startsWith('file:')) errors.push(r.url());});
        page.on('pageerror',e=>errors.push(String(e)));
        await page.goto(pathToFileURL(path.join(data,'index.html')).href);
        const rows=page.locator('#list tr');
        const fit=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        assert.equal(await rows.count(),totals.formats);
        assert.equal(await page.locator('#total').textContent(),totals.unique_ids.toLocaleString('zh-CN'));
        const links=await page.locator('#list a[target]').evaluateAll(a=>a.map(x=>x.href));
        assert.equal(links.length,totals.playable_formats);
        const local=await page.locator('#list a[aria-label^="本地复盘"]').evaluateAll(a=>a.map(x=>x.getAttribute('href')));
        assert.deepEqual(local.sort(),Object.keys(reader.formats).map(id=>id+'/games.html').sort());
        for (const target of local) assert(fs.existsSync(path.join(data,target)));
        for (const url of links) {
          const u=new URL(url);
          assert.equal(u.origin,'https://omni-battle-lab.rosy-quail-2713.chatgpt.site');
          const id=new URLSearchParams(u.hash.slice(1)).get('format');
          assert(formats[id]?.live_rules);
          assert.equal(u.hash,'#format='+id+'&level=2');
        }
        await fit();
        if (process.env.OMNI_SCREENSHOTS)
          await page.screenshot({path:path.join(process.env.OMNI_SCREENSHOTS,'catalog-'+width+'.png')});
        await page.selectOption('#source','spl_xvii');
        assert.equal(await rows.count(),9);
        await page.selectOption('#generation','4');
        assert.equal(await rows.count(),1);
        assert.equal(await rows.first().locator('a').first().getAttribute('href'),'gen4ou/');
        assert.equal(await rows.first().locator('a[aria-label^="本地复盘"]').getAttribute('href'),'gen4ou/games.html#src=spl');
        await page.click('#reset');
        await page.selectOption('#source','high');
        assert.equal(await rows.count(),Object.values(formats).filter(f=>f.metamon?.high_pair||f.vgc?.high_pair).length);
        assert.equal(await rows.first().locator('a[aria-label^="本地复盘"]').getAttribute('href'),'gen9ou/games.html#src=ranked');
        await page.click('#reset');
        await page.selectOption('#source','vgc');
        assert.equal(await rows.count(),22);
        await page.fill('#search','BO3');
        assert.equal(await rows.count(),Object.keys(formats).filter(id=>formats[id].vgc && id.endsWith('bo3')).length);
        await fit();
        await page.fill('#search','no-such-rule');
        assert.equal(await rows.count(),0);
        assert(await page.locator('#empty').isVisible());
        await page.click('#reset');
        await page.selectOption('#order','high');
        assert.equal(await rows.first().locator('a').first().textContent(),'gen9ou');
        assert.deepEqual(errors,[]);
        console.log('Local catalog verified',width,totals.formats);
      } finally {await ctx.close();}
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
