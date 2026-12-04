const http = require('http');
const { spawn } = require('child_process');
const port = 9338;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function get(path) { return new Promise((resolve, reject) => { http.get(`http://127.0.0.1:${port}${path}`, (res) => { let data = ''; res.on('data', (chunk) => data += chunk); res.on('end', () => { try { resolve(JSON.parse(data)); } catch (error) { reject(error); } }); }).on('error', reject); }); }
(async () => {
    const browser = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, '--user-data-dir=C:/Users/D1056/AppData/Local/Temp/grid-inspection-final', 'about:blank'], { stdio: 'ignore' });
    let version;
    for (let i = 0; i < 40; i++) { try { version = await get('/json/version'); break; } catch { await sleep(200); } }
    if (!version) throw new Error('Edge unavailable');
    const target = (await get('/json/list')).find((item) => item.type === 'page' && item.url === 'about:blank');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }));
    let id = 0; const pending = new Map();
    ws.addEventListener('message', (event) => { const message = JSON.parse(event.data); if (message.id && pending.has(message.id)) { const resolve = pending.get(message.id); pending.delete(message.id); resolve(message.result); } });
    const send = (method, params = {}) => new Promise((resolve) => { const requestId = ++id; pending.set(requestId, resolve); ws.send(JSON.stringify({ id: requestId, method, params })); });
    const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
    await send('Page.enable'); await send('Runtime.enable'); await send('Page.navigate', { url: 'http://127.0.0.1:5173/fixed-expenses' });
    for (let i = 0; i < 40 && !await evaluate("Boolean(document.querySelector('.recurring-main-add'))"); i++) await sleep(200);
    await evaluate("document.querySelector('.recurring-main-add').click()"); await sleep(200); await evaluate("document.querySelector('.recurring-type-options button').click()"); await sleep(300);
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await sleep(300);
    const output = await evaluate("(()=>['.recurring-form-group:first-child .fixed-expense-fields','.recurring-schedule-fields'].map(q=>{const e=document.querySelector(q);return {selector:q,columns:getComputedStyle(e).gridTemplateColumns,areas:getComputedStyle(e).gridTemplateAreas,autoColumns:getComputedStyle(e).gridAutoColumns,children:[...e.children].map(c=>({text:c.innerText.slice(0,16),area:getComputedStyle(c).gridArea,column:getComputedStyle(c).gridColumn,width:Math.round(c.getBoundingClientRect().width)}))}}))()");
    console.log(JSON.stringify(output, null, 2)); ws.close(); browser.kill();
})().catch((error) => { console.error(error); process.exitCode = 1; });
