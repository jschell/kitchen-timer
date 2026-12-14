import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';

test('PWA update waits for acceptance and preserves local plans and timer progress',async({page})=>{
  let revision=1;
  const root=process.cwd(), types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png'};
  const server=createServer(async(req,res)=>{
    try{
      const path=new URL(req.url,'http://localhost').pathname.replace(/^\/kitchen-timer\//,'');
      const file=resolve(root,path||'index.html');if(!file.startsWith(root+'/')){res.writeHead(403);res.end();return;}
      let body=await readFile(file);
      if(path==='sw.js')body=Buffer.from(body.toString().replace(/const VERSION = '[^']+';/,`const VERSION = 'test-${revision}';`));
      res.writeHead(200,{'content-type':types[extname(file)]||'text/plain','cache-control':'no-store'});res.end(body);
    }catch{res.writeHead(404);res.end();}
  });
  await new Promise(res=>server.listen(0,'127.0.0.1',res));
  try{
    await page.goto(`http://127.0.0.1:${server.address().port}/kitchen-timer/`);
    await page.getByRole('button',{name:'Try a weekend menu'}).click();
    await expect(page.locator('#offline-status')).toContainText('Ready offline');
    // Actual progress lives in IndexedDB and is independent of both asset caches.
    await page.evaluate(async()=>{
      const {listGatherings,saveGathering}=await import('./src/storage.js');const g=(await listGatherings())[0];
      g.dishes[0].steps[0].progress={start:Date.now()-60000,end:null};await saveGathering(g);
    });
    await page.reload();await expect(page.locator('#offline-status')).toContainText('Ready offline');
    revision=2;await page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();});
    await expect(page.locator('#update-app')).toBeVisible();
    const activeVersion=()=>page.evaluate(()=>new Promise(resolve=>{const c=new MessageChannel();c.port1.onmessage=e=>resolve(e.data.version);navigator.serviceWorker.controller.postMessage({type:'CACHE_STATUS'},[c.port2]);}));
    expect(await activeVersion()).toBe('test-1');
    page.once('dialog',d=>d.accept());await Promise.all([page.waitForEvent('load'), page.getByRole('button',{name:'Update app',exact:true}).click()]);
     await expect.poll(activeVersion).toBe('test-2');await expect(page.locator('.hero h1')).toHaveText('A weekend around the table');
    const progress=await page.evaluate(async()=>{const {listGatherings}=await import('./src/storage.js');return (await listGatherings())[0].dishes[0].steps[0].progress;});expect(progress.start).toBeLessThan(Date.now());expect(progress.end).toBeNull();
    await expect(page.locator('#offline-status')).toContainText('Ready offline');
  }finally{await new Promise(res=>server.close(res));}
});
