const http = require('http');
const { spawn } = require('child_process');
const fs = require('fs');
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const port = 9335;
const profile = 'C:/Users/D1056/AppData/Local/Temp/ledger-recurring-verification';
const url = 'http://127.0.0.1:5173/fixed-expenses';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function request(path, method = 'GET') {
    return new Promise((resolve, reject) => {
        const req = http.request({ hostname: '127.0.0.1', port, path, method }, (res) => { let data = ''; res.on('data', (chunk) => data += chunk); res.on('end', () => { try { resolve(JSON.parse(data)); } catch (error) { reject(error); } }); });
        req.on('error', reject); req.end();
    });
}
(async () => {
    fs.mkdirSync(profile, { recursive: true });
    const browser = spawn(edge, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore', detached: true });
    let version;
    for (let attempt = 0; attempt < 60; attempt++) { try { version = await request('/json/version'); break; } catch { await sleep(250); } }
    if (!version) throw new Error('Edge CDP did not start');
    const target = await request(`/json/new?${encodeURIComponent(url)}`, 'PUT');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
    let id = 0; const pending = new Map(); const errors = [];
    ws.addEventListener('message', (event) => { const message = JSON.parse(event.data); if (message.id && pending.has(message.id)) { const { resolve, reject } = pending.get(message.id); pending.delete(message.id); message.error ? reject(new Error(message.error.message)) : resolve(message.result); } if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text); if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') errors.push(message.params.entry.text); });
    const send = (method, params = {}) => new Promise((resolve, reject) => { const requestId = ++id; pending.set(requestId, { resolve, reject }); ws.send(JSON.stringify({ id: requestId, method, params })); });
    const evaluate = async (expression) => { const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.text); return result.result.value; };
    await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('Page.navigate', { url });
    let loaded = false;
    for (let attempt = 0; attempt < 60; attempt++) { if (await evaluate(`Boolean(document.querySelector('.recurring-main-add'))`)) { loaded = true; break; } await sleep(250); }
    if (!loaded) throw new Error(`App failed to load: ${await evaluate('document.body.innerText.slice(0,400)')}`);
    const setViewport = async (width, height) => { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width <= 600 }); await sleep(250); };
    const click = async (selector) => { const result = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return { ok: false, text: document.body.innerText.slice(0, 300) }; el.click(); return { ok: true }; })()`); if (!result.ok) throw new Error(`missing ${selector}: ${result.text}`); await sleep(350); };
    const snapshot = async (label) => ({ label, ...(await evaluate(`(() => { const d=document.querySelector('.fixed-recurring-dialog'), s=document.querySelector('.recurring-form-scroll'); if(!d) return {dialog:false}; const r=d.getBoundingClientRect(), h=s?.querySelector('h3')?.getBoundingClientRect(), l=s?.querySelector('label')?.getBoundingClientRect(), f=d.querySelector('.recurring-modal-actions').getBoundingClientRect(); return {dialog:true,viewport:{w:innerWidth,h:innerHeight},rect:{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),right:Math.round(r.right),bottom:Math.round(r.bottom)},scrollTop:s?.scrollTop,scrollHeight:s?.scrollHeight,clientHeight:s?.clientHeight,firstHeadingY:Math.round(h?.y??-1),firstLabelY:Math.round(l?.y??-1),overlay:getComputedStyle(document.querySelector('.fixed-recurring-backdrop')).backgroundColor,blur:getComputedStyle(document.querySelector('.fixed-recurring-backdrop')).backdropFilter,grid:getComputedStyle(s.querySelector('.fixed-expense-fields')).gridTemplateColumns,footerVisible:f.top>=0&&f.bottom<=innerHeight}; })()`)) });
    const results = [];
    await setViewport(1440, 1000); await click('.recurring-main-add'); await click('.recurring-type-options button'); results.push(await snapshot('desktop-initial'));
    await evaluate(`document.querySelector('.recurring-form-scroll').scrollTop=99999`); await sleep(200); results.push(await snapshot('desktop-bottom'));
    await click('.recurring-modal-actions button[type="button"]'); await click('.recurring-main-add'); await click('.recurring-type-options button'); results.push(await snapshot('desktop-reopen'));
    await click('.recurring-dialog-back'); await click('.recurring-type-options button:nth-child(2)'); results.push(await snapshot('desktop-type-switch'));
    await setViewport(390, 844); await evaluate(`document.querySelector('.recurring-form-scroll').scrollTop=0`); results.push(await snapshot('mobile-initial'));
    await evaluate(`document.querySelector('.recurring-form-scroll').scrollTop=99999`); await sleep(200); results.push(await snapshot('mobile-bottom'));
    await click('.recurring-dialog-back'); await click('.recurring-type-options button:nth-child(3)'); results.push(await snapshot('mobile-type-switch'));
    const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); fs.writeFileSync('.tmp-recurring-mobile.png', Buffer.from(screenshot.data, 'base64'));
    console.log(JSON.stringify({ browser: version.Browser, results, errors }, null, 2));
    ws.close(); browser.kill();
    const failed = errors.length || results.some((r) => !r.dialog || r.rect.right > r.viewport.w || r.rect.x < 0 || r.rect.bottom > r.viewport.h || (r.label !== 'desktop-bottom' && r.label !== 'mobile-bottom' && (r.firstHeadingY < 0 || r.firstLabelY < 0 || r.scrollTop !== 0)) || !r.footerVisible);
    if (failed) process.exitCode = 1;
})().catch((error) => { console.error(error); process.exitCode = 1; });
