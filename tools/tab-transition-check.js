// 隔离截图模式验证：npx electron tools/tab-transition-check.js
// 不读写真实学习存档；截图与报告输出到 docs/shots/tab-transition。
const path = require('node:path');
const fs = require('node:fs');
const { app, ipcMain, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const out = path.join(__dirname, '../docs/shots/tab-transition');
fs.mkdirSync(out, {recursive:true});
process.argv.push('--shot=learn-front', '--out='+path.join(out,'unused.png'), '--theme=dark', '--size=412x915', '--style=glass');
require('../main.js');
if (process.env.BM_TEST_ANDROID) app.on('browser-window-created', (_, win) => win.webContents.setUserAgent('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36'));
app.whenReady().then(()=>setTimeout(()=>{
 ipcMain.removeAllListeners('shot:ready');
 ipcMain.once('shot:ready',async()=>{
  const win=BrowserWindow.getAllWindows()[0]; win.show(); const wc=win.webContents;
  const ev=s=>wc.executeJavaScript(s); const wait=ms=>new Promise(r=>setTimeout(r,ms));
  try {
   await ev(`BMApp.ctx.shot=false; BMApp.ctx.save=()=>Promise.resolve(); BMApp.ctx.go('learn',{}, {dir:'none'}); window.__nav=document.querySelector('.nav-bar'); window.__start=document.startViewTransition.bind(document); document.startViewTransition=(fn)=>(window.__vt=__start(fn)); window.__frames=[]; window.__run=true; requestAnimationFrame(function tick(t){__frames.push(t);if(__run)requestAnimationFrame(tick)});`);
   await wait(100);
   await ev(`document.querySelector('[data-tab="me"]').click()`);
   if (!process.env.BM_TEST_ANDROID) await ev('window.__vt.ready'); await wait(120); fs.writeFileSync(path.join(out,'tab-mid.png'),(await wc.capturePage()).toPNG());
   console.log('mid',await ev(`JSON.stringify({active:document.documentElement.dataset.tabSlide, pages:document.querySelectorAll('.page').length, navSame:__nav===document.querySelector('.nav-bar'), transitions:document.getAnimations().map(a=>a.animationName)})`));
   await wait(550);
   await ev(`document.querySelector('[data-tab="learn"]').click(); document.querySelector('[data-tab="practice"]').click(); document.querySelector('[data-tab="course"]').click();`);
   await wait(850);
   const rapid=JSON.parse(await ev(`JSON.stringify({tab:BMApp.ctx.currentView().tab, pages:document.querySelectorAll('.page').length, active:document.documentElement.dataset.tabSlide||null, navSame:__nav===document.querySelector('.nav-bar'), activeCount:document.querySelectorAll('.nav-item.active').length})`));
   console.log('rapid',rapid); assert.equal(rapid.tab,'course'); assert.equal(rapid.pages,1); assert.equal(rapid.active,null); assert.equal(rapid.navSame,true); assert.equal(rapid.activeCount,1);
   if (process.env.BM_TEST_ANDROID) { const mobile=await ev(`({platform:document.documentElement.dataset.platform,snapshot:!!window.__vt,blur:getComputedStyle(document.querySelector('.page .list')||document.querySelector('.page')).backdropFilter,pillBlur:getComputedStyle(document.querySelector('.nav-pill')).backdropFilter})`); console.log('android',mobile); assert.equal(mobile.platform,'android'); assert.equal(mobile.snapshot,false); assert.equal(mobile.blur,'none'); assert.equal(mobile.pillBlur,'none'); }
   // Real pointer drag across the bottom navigation.
   const pts=await ev(`[...document.querySelectorAll('.nav-item')].map(b=>{const r=b.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})`);
   const send=(type,p)=>wc.sendInputEvent({type,...p,button:'left',clickCount:1});
   send('mouseDown',pts[2]); for(let i=0;i<12;i++){send('mouseMove',{x:Math.round(pts[2].x+(pts[0].x-pts[2].x)*i/11),y:pts[0].y});await wait(20)} send('mouseUp',pts[0]);
   await wait(850);
   const drag=JSON.parse(await ev(`__run=false; JSON.stringify({tab:BMApp.ctx.currentView().tab,pages:document.querySelectorAll('.page').length,pill:document.querySelector('.nav-pill').style.cssText, maxFrame:Math.max(...__frames.slice(1).map((t,i)=>t-__frames[i]))})`)); console.log('drag',drag); assert.equal(drag.tab,'learn'); assert.equal(drag.pages,1);
   await wc.debugger.attach('1.3'); await wc.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
   await ev(`document.querySelector('[data-tab="me"]').click()`); await wait(40);
   console.log('reduced',await ev(`JSON.stringify({tab:BMApp.ctx.currentView().tab, active:document.documentElement.dataset.tabSlide||null})`));
   await wc.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[]});
   await ev(`document.startViewTransition=undefined; document.querySelector('[data-tab="practice"]').click()`); await wait(800);
   const fallback=await ev(`({tab:BMApp.ctx.currentView().tab,pages:document.querySelectorAll('.page').length,active:document.documentElement.dataset.tabSlide||null})`); console.log('fallback',fallback); assert.equal(fallback.tab,'practice'); assert.equal(fallback.pages,1); assert.equal(fallback.active,null);
   app.exit(0);
  }catch(e){console.error(e);app.exit(1)}
 });
},0));
