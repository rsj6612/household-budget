const http = require('http');
const { spawn } = require('child_process');
const port = 9335;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const get = (path) => new Promise((resolve, reject) => { http.get(`http://127.0.0.1:${port}${path}`, (res) => { let data = ''; res.on('data', (part) => data += part); res.on('end', () => { try { resolve(JSON.parse(data)); } catch (error) { reject(error); } }); }).on('error', reject); });
(async () => {
    const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, '--user-data-dir=C:/Users/D1056/AppData/Local/Temp/ledger-final-ui-check', 'about:blank'], { stdio: 'ignore' });
    let version;
    for (let attempt = 0; attempt < 40; attempt++) { try { version = await get('/json/version'); break; } catch { await sleep(250); } }
    if (!version) throw new Error('Edge CDP did not start');
    const targets = await get('/json/list');
    const target = targets.find((item) => item.type === 'page' && item.url === 'about:blank');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }));
    let sequence = 0; const pending = new Map();
    ws.addEventListener('message', (event) => { const message = JSON.parse(event.data); if (message.id && pending.has(message.id)) { const callback = pending.get(message.id); pending.delete(message.id); message.error ? callback.reject(new Error(message.error.message)) : callback.resolve(message.result); } });
    const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++sequence; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
    const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
    await send('Page.enable'); await send('Runtime.enable'); await send('Page.navigate', { url: 'http://127.0.0.1:5173/fixed-expenses' });
    let loaded = false;
    for (let attempt = 0; attempt < 40; attempt++) { if (await evaluate("Boolean(document.querySelector('.recurring-main-add'))")) { loaded = true; break; } await sleep(250); }
    if (!loaded) throw new Error(await evaluate('document.body.innerText.slice(0, 400)'));
    await evaluate("document.querySelector('.recurring-main-add').click()"); await sleep(250); await evaluate("document.querySelector('.recurring-type-options button').click()"); await sleep(450);
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await sleep(250);
    const initial = await evaluate("(()=>{const s=document.querySelector('.recurring-form-scroll'),h=s.querySelector('h3').getBoundingClientRect(),l=s.querySelector('label').getBoundingClientRect(),r=s.getBoundingClientRect();return {scrollTop:s.scrollTop,scrollHeight:s.scrollHeight,clientHeight:s.clientHeight,headingY:h.y,labelY:l.y,scrollerY:r.y,focused:document.activeElement.placeholder}})()");
    await evaluate("document.querySelector('.recurring-form-scroll').scrollTop=9999"); await sleep(150);
    const bottom = await evaluate("(()=>{const s=document.querySelector('.recurring-form-scroll'),f=document.querySelector('.recurring-modal-actions').getBoundingClientRect();return {scrollTop:s.scrollTop,scrollHeight:s.scrollHeight,clientHeight:s.clientHeight,footerBottom:f.bottom}})()");
    console.log(JSON.stringify({ browser: version.Browser, initial, bottom }, null, 2)); ws.close(); edge.kill();
})().catch((error) => { console.error(error); process.exitCode = 1; });
