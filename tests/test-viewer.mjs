import {chromium} from 'playwright';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import http from 'node:http';import {fileURLToPath} from 'node:url';import assert from 'node:assert/strict';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),out=process.env.QA_DIR||path.join(root,'output');fs.mkdirSync(out,{recursive:true});
const directory=path.join(root,'dist/site'),profile=fs.mkdtempSync(path.join(os.tmpdir(),'remteh-lab-qa-')),results=[],errors=[],requests=[];let context,generation=1;
const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://localhost');requests.push(url.pathname);if(url.pathname==='/favicon.ico')return res.writeHead(204).end();if(!url.pathname.startsWith('/Device-Lab/'))return res.writeHead(404).end();const name=decodeURIComponent(url.pathname.slice('/Device-Lab/'.length))||'index.html',file=path.resolve(directory,name);if(!file.startsWith(directory+path.sep))return res.writeHead(403).end();try{let raw=fs.readFileSync(file);if(name==='sw.js')raw=Buffer.from(raw.toString().replace(/remteh-lab-[a-f0-9]{16}/,'remteh-lab-'+String(generation).padStart(16,'0')));if(name==='index.html')raw=Buffer.from(raw.toString().replace('<body>','<body data-build="'+generation+'">'));res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'})[path.extname(name)]||'application/octet-stream');res.end(raw);}catch{res.writeHead(404).end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port+'/Device-Lab/';
async function launch(){context=await chromium.launchPersistentContext(profile,{headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),viewport:{width:1440,height:1000}});context.on('page',page=>page.on('pageerror',error=>errors.push(error.message)));}
async function upload(page,key,report){await page.locator('#'+key).setInputFiles({name:'report.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(report))});}
try{
 await launch();let page=await context.newPage();await page.goto(base);await page.getByRole('heading',{name:/Результаты рядом/}).waitFor();await page.waitForFunction(()=>navigator.serviceWorker.controller);await page.getByRole('status').filter({hasText:'Готово к запуску без сети'}).waitFor();
 assert.equal(await page.locator('#update').isVisible(),false);
 for(const width of [390,1920,2560,3840]){await page.setViewportSize({width,height:1000});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);if(width>=1920)assert(await page.locator('.shell').evaluate(el=>el.getBoundingClientRect().width)>width*.9);if(width===390||width===1920)await page.screenshot({path:out+'/lab-'+width+'.png',fullPage:true});results.push({width,overflow:false});}
 await page.setViewportSize({width:1440,height:1000});
 const supportContext=await context.browser().newContext({javaScriptEnabled:false});const supportPage=await supportContext.newPage();
 const supportRegistry=JSON.parse(fs.readFileSync(root+'/support/registry.json','utf8'));
 for(const width of [390,1920,2560,3840]){
  await supportPage.setViewportSize({width,height:1000});await supportPage.goto(base+'assets/support/index.html');
  assert.equal(await supportPage.locator('[data-method]').count(),1);assert.equal(await supportPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  for(const method of supportRegistry.methods){const card=supportPage.locator('[data-method='+method.id+']');assert.equal(await card.locator('a').getAttribute('href'),method.url);await card.locator('summary').click();await card.locator('img').evaluate(img=>img.decode());}
 }
 await supportContext.close();results.push({supportMethods:1,noJavascript:true,wideSupport:true});

 for(const kind of ['mouse','controller','phone-intake']){
  const report=JSON.parse(fs.readFileSync(root+'/examples/'+kind+'.json','utf8'));report.comment='<img src=x onerror="window.injected=true">';await upload(page,'before',report);await page.locator('#left').getByText(report.comment,{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.injected),undefined);assert(await page.locator('#left table tr').count()>0);
  const invalid=structuredClone(report);if(kind==='controller')invalid.resting_axes.left_x.samples='2';else if(kind==='mouse')invalid.summary.totalClicks='2';else Object.values(invalid.checks)[0].status='passed';const before=await page.locator('#left').textContent();await upload(page,'before',invalid);await page.getByRole('status').filter({hasText:'открытые отчёты сохранены'}).waitFor();assert.equal(await page.locator('#left').textContent(),before);results.push({kind,validImport:true,invalidImportPreserves:true,scriptTextNotExecuted:true});
 }
 const paired=JSON.parse(fs.readFileSync(root+'/examples/mouse.json','utf8'));
 const file=(name,report)=>({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(report))});
 const pair=[file('a.json',{...paired,device:'PrivateNameA'}),file('b.json',{...paired,device:'PrivateNameB'})];
 await page.locator('#pair').setInputFiles(pair);
 await page.locator('#left').getByText(/PrivateNameA/).first().waitFor();
 await page.click('#swap');
 assert.match(await page.innerText('#left'),/PrivateNameB/);
 await page.locator('#pair').setInputFiles([pair[0],file('bad.json',{})]);
 await page.locator('#status').getByText(/Пара не открыта/).waitFor();
 assert.match(await page.innerText('#left'),/PrivateNameB/);
 const [briefFile]=await Promise.all([page.waitForEvent('download'),page.click('#brief')]);
 const summary=fs.readFileSync(await briefFile.path(),'utf8');
 assert.match(summary,/Нажатия/);
 assert.doesNotMatch(summary,/PrivateName/);
 const mouse=JSON.parse(fs.readFileSync(root+'/examples/mouse.json','utf8'));await upload(page,'before',mouse);await upload(page,'after',{...mouse,conditions:Object.fromEntries(Object.entries(mouse.conditions).reverse())});await page.getByRole('heading',{name:'Условия совпадают'}).waitFor();
 // Distinct valid JSON structures must not collapse into one history entry.
 const regressionContext=await context.browser().newContext();const regression=await regressionContext.newPage();await regression.goto(base);
 const unnamed={...mouse,device:' '};
 await upload(regression,'before',unnamed);await upload(regression,'after',unnamed);
 await regression.locator('#left h4').filter({hasText:'Модель не указана'}).waitFor();
 await regression.locator('#comparison').filter({hasText:'модель мыши не указана'}).waitFor();
 const objectConditions=structuredClone(mouse),arrayConditions=structuredClone(mouse);
 objectConditions.conditions.measurement={mode:'touch'};arrayConditions.conditions.measurement=[['mode','touch']];
 await upload(regression,'before',objectConditions);await upload(regression,'after',arrayConditions);
 await regression.getByRole('heading',{name:'Условия отличаются'}).waitFor();
 await regression.locator('[data-save=before]').click();await regression.waitForFunction(()=>document.querySelector('#history-count').textContent==='1');
 await regression.locator('[data-save=after]').click();await regression.waitForFunction(()=>document.querySelector('#history-count').textContent==='2');
 const controller=JSON.parse(fs.readFileSync(root+'/examples/controller.json','utf8')),controllerAfter=structuredClone(controller);
 controllerAfter.resting_axes.extra_axis={samples:1,min:0.25,max:0.25,mean:0.25,standard_deviation:0,last:0.25};
 await upload(regression,'before',controller);await upload(regression,'after',controllerAfter);
 const extraRow=regression.locator('#comparison tr').filter({hasText:'extra_axis · среднее в покое'});
 await extraRow.waitFor();assert.deepEqual(await extraRow.locator('td').allTextContents(),['Не измерено','0,25','—']);
 await regression.locator('#left summary').focus();await regression.keyboard.press('Enter');assert.equal(await regression.locator('#left details').evaluate(el=>el.open),true);
 await regression.evaluate(()=>{window.__setItem=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key==='remteh-device-lab-workspace-v1')throw new DOMException('QA storage failure','QuotaExceededError');return window.__setItem.call(this,key,value);};});
 await regression.locator('#clear').focus();await regression.keyboard.press('Enter');await regression.getByRole('status').filter({hasText:'не удалось сохранить состояние'}).waitFor();
 assert.equal(await regression.locator('#loaded-count').innerText(),'0 / 2');assert.equal(await regression.locator('#history-count').innerText(),'2');
 await regression.evaluate(()=>Storage.prototype.setItem=window.__setItem);await regression.locator('#clear').focus();await regression.keyboard.press('Enter');
 await regression.getByRole('status').filter({hasText:'Отчёты закрыты. История сохранена.'}).waitFor();await regression.reload();
 assert.equal(await regression.locator('#loaded-count').innerText(),'0 / 2');assert.equal(await regression.locator('#history-count').innerText(),'2');
 await regressionContext.close();results.push({scenario:'distinct-report-structures-extra-controller-axis-and-failed-clear',passed:true});
 await page.locator('[data-save=before]').click();await page.getByRole('status').filter({hasText:'сохранён в локальную историю'}).waitFor();assert.equal(await page.locator('#history-count').innerText(),'1');assert(await page.locator('#support-invite').isVisible());assert.equal(await page.locator('#support-invite a').getAttribute('href'),'assets/support/index.html');await page.locator('#dismiss-support').click();
 const downloadPromise=page.waitForEvent('download');await page.locator('#backup-history').click();const download=await downloadPromise;await download.saveAs(out+'/history.json');const history=JSON.parse(fs.readFileSync(out+'/history.json','utf8'));assert.equal(history.entries.length,1);assert.deepEqual(history.entries[0].report,mouse);
 await page.reload();await page.getByRole('heading',{name:'Условия совпадают'}).waitFor();assert.equal(await page.locator('#history-count').innerText(),'1');
 // Two independent tabs save together. Origin-scoped Web Locks serialize the read/write.
 const concurrent=await context.browser().newContext();const one=await concurrent.newPage(),two=await concurrent.newPage();
 await Promise.all([one.goto(base),two.goto(base)]);
 await upload(one,'before',{...mouse,comment:'Concurrent A'});await upload(two,'before',{...mouse,comment:'Concurrent B'});
 await Promise.all([one.locator('[data-save=before]').click(),two.locator('[data-save=before]').click()]);
 await one.waitForFunction(()=>JSON.parse(localStorage.getItem('remteh-device-lab-history-v2')||'null')?.entries.length===2);
 assert.deepEqual((await one.evaluate(()=>JSON.parse(localStorage.getItem('remteh-device-lab-history-v2')).entries.map(row=>row.report.comment))).sort(),['Concurrent A','Concurrent B']);
 await one.getByRole('button',{name:'Удалить',exact:true}).first().evaluate(button=>button.scrollIntoView());one.once('dialog',dialog=>dialog.accept());await one.getByRole('button',{name:'Удалить',exact:true}).first().click();await two.waitForFunction(()=>document.querySelector('#history-count').textContent==='1');
 await concurrent.close();results.push({scenario:'two-tabs-concurrent-history-save-and-delete',passed:true});
 const legacyContext=await context.browser().newContext();const legacy=await legacyContext.newPage();await legacy.goto(base);
 await legacy.evaluate(value=>localStorage.setItem('remteh-device-lab-history-v1',JSON.stringify(value)),history);await legacy.reload();assert.equal(await legacy.locator('#history-count').innerText(),'1');
 await upload(legacy,'before',{...mouse,comment:'New v2 store snapshot'});await legacy.locator('[data-save=before]').click();await legacy.waitForFunction(()=>JSON.parse(localStorage.getItem('remteh-device-lab-history-v2')||'null')?.entries.length===2);
 assert.deepEqual(await legacy.evaluate(()=>JSON.parse(localStorage.getItem('remteh-device-lab-history-v1'))),history);
 const late={...history,entries:[...history.entries,{...history.entries[0],id:'late-legacy',report:{...mouse,comment:'Late old-tab snapshot'}}]};await legacy.evaluate(value=>localStorage.setItem('remteh-device-lab-history-v1',JSON.stringify(value)),late);await legacy.reload();assert.equal(await legacy.locator('#history-count').innerText(),'2');legacy.once('dialog',dialog=>dialog.accept());await legacy.locator('#legacy-history').click();await legacy.waitForFunction(()=>document.querySelector('#history-count').textContent==='3');
 const originalLegacy=await legacy.evaluate(()=>localStorage.getItem('remteh-device-lab-history-v1'));await legacy.locator('#history-file').setInputFiles({name:'bad-history.json',mimeType:'application/json',buffer:Buffer.from('{invalid')});await legacy.getByRole('status').filter({hasText:'История не изменена'}).waitFor();assert.equal(await legacy.locator('#history-count').innerText(),'3');assert.equal(await legacy.evaluate(()=>localStorage.getItem('remteh-device-lab-history-v1')),originalLegacy);
 await legacyContext.close();results.push({scenario:'legacy-store-preserved-and-late-old-tab-history-merged-explicitly',passed:true});
 const importContext=await context.browser().newContext();const importer=await importContext.newPage();await importer.goto(base);importer.once('dialog',dialog=>dialog.accept());await importer.locator('#history-file').setInputFiles({name:'history.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(history))});await importer.waitForFunction(()=>document.querySelector('#history-count').textContent==='1');await importer.getByRole('button',{name:'Открыть до',exact:true}).click();assert((await importer.locator('#left').textContent()).includes(mouse.device));importer.once('dialog',dialog=>dialog.accept());await importer.locator('#history-file').setInputFiles({name:'history.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(history))});await importer.getByRole('status').filter({hasText:'История объединена'}).waitFor();assert.equal(await importer.locator('#history-count').innerText(),'1');await importContext.close();results.push({scenario:'history-backup-import-roundtrip-and-deduplication',passed:true});

 const original=await page.locator('#left').textContent();await page.evaluate(()=>{window.__setItem=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key==='remteh-device-lab-history-v2')throw new DOMException('QA storage failure','QuotaExceededError');return window.__setItem.call(this,key,value);};});await upload(page,'before',{...mouse,comment:'New snapshot'});await page.locator('[data-save=before]').click();await page.getByRole('status').filter({hasText:'Не удалось сохранить историю'}).waitFor();assert.equal(await page.locator('#history-count').innerText(),'1');assert((await page.locator('#left').textContent()).includes('New snapshot'));await page.evaluate(()=>Storage.prototype.setItem=window.__setItem);
 generation=2;await page.evaluate(async()=>{const registration=await navigator.serviceWorker.getRegistration();await registration.update();});await page.locator('#update').waitFor({state:'visible'});
 await page.evaluate(()=>{window.__setItem=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key==='remteh-device-lab-workspace-v1')throw new DOMException('QA storage failure','QuotaExceededError');return window.__setItem.call(this,key,value);};});await page.locator('#update').click();assert.equal(await page.locator('body').getAttribute('data-build'),'1');await page.getByRole('status').filter({hasText:'Не удалось сохранить черновик'}).waitFor();await page.evaluate(()=>Storage.prototype.setItem=window.__setItem);
 await page.locator('#update').click();await page.waitForFunction(()=>document.body.dataset.build==='2');assert((await page.locator('#left').textContent()).includes('New snapshot'));assert.equal(await page.locator('#history-count').innerText(),'1');results.push({scenario:'explicit-update-preserves-reports-and-failed-storage-prevents-reload',passed:true});
 await context.close();context=null;await launch();await context.setOffline(true);page=await context.newPage();await page.goto(base);await page.getByRole('heading',{name:/Результаты рядом/}).waitFor();assert.equal(await page.locator('#history-count').innerText(),'1');await page.getByRole('button',{name:'Открыть до',exact:true}).click();assert((await page.locator('#left').textContent()).includes(mouse.device));results.push({scenario:'full-browser-restart-offline-with-history',passed:true});
 assert.deepEqual(errors,[]);assert(requests.every(url=>!url.includes('/api/')));await page.screenshot({path:out+'/lab-offline.png',fullPage:true});
 console.log('Device Lab: three adapters, 390–3840px, storage failures, guarded update and cold restart offline passed');
}finally{await context?.close();await new Promise(resolve=>server.close(resolve));fs.rmSync(profile,{recursive:true,force:true});fs.writeFileSync(out+'/viewer-results.json',JSON.stringify(results,null,2));}
