const http = require('http');
const { spawn } = require('child_process');
const fs = require('fs');
const port = 9336;
const profile = 'C:/Users/D1056/AppData/Local/Temp/ledger-form-top-verification';
const url = 'http://127.0.0.1:5173/fixed-expenses';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function request(path, method = 'GET') { return new Promise((resolve, reject) => { const req = http.request({ hostname: '127.0.0.1', port, path, method }, (res) => { let data = ''; res.on('data', (chunk) => data += chunk); res.on('end', () => { try { resolve(JSON.parse(data)); } catch (error) { reject(error); } }); }); req.on('error', reject); req.end(); }); }
(async () => {
    fs.mkdirSync(profile, { recursive: true });
    const browser = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore', detached: true });
    let version;
    for (let i = 0; i < 50; i++) { try { version = await request('/json/version'); break; } catch { await sleep(200); } }
    if (!version) throw new Error('Edge CDP unavailable');
    const target = await request(`/json/new?${encodeURIComponent(url)}`, 'PUT');
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
    let id = 0; const pending = new Map(); const errors = [];
    socket.addEventListener('message', (event) => { const message = JSON.parse(event.data); if (message.id && pending.has(message.id)) { const task = pending.get(message.id); pending.delete(message.id); message.error ? task.reject(new Error(message.error.message)) : task.resolve(message.result); } if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text); if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error' && !message.params.entry.text.includes('404')) errors.push(message.params.entry.text); });
    const send = (method, params = {}) => new Promise((resolve, reject) => { const requestId = ++id; pending.set(requestId, { resolve, reject }); socket.send(JSON.stringify({ id: requestId, method, params })); });
    const evaluate = async (expression) => { const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.text); return result.result.value; };
    await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('Page.navigate', { url });
    for (let i = 0; i < 60 && !await evaluate("Boolean(document.querySelector('.recurring-main-add'))"); i++) await sleep(200);
    const viewport = async (width, height) => { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width <= 600 }); await sleep(250); };
    const click = async (selector) => { const ok = await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return false;e.click();return true})()`); if (!ok) throw new Error(`Cannot find ${selector}`); await sleep(300); };
    const inspect = async (name) => ({ name, ...(await evaluate(`(()=>{const d=document.querySelector('.fixed-recurring-dialog'),s=document.querySelector('.recurring-form-scroll');if(!s)return{stage:'select'};const r=d.getBoundingClientRect(),sr=s.getBoundingClientRect();const rect=(e)=>{const x=e.getBoundingClientRect();return {text:e.innerText?.replace(/\\s+/g,' ').trim(),top:Math.round(x.top),bottom:Math.round(x.bottom),width:Math.round(x.width)}};const h=s.querySelector('h3'), labels=[...s.querySelectorAll('.recurring-field-label')], groups=[...s.querySelectorAll('.fixed-expense-fields')], fields=[...groups[0].querySelectorAll(':scope > label')], schedule=[...groups[1].querySelectorAll(':scope > label')];const inputRect=(f)=>{const x=f.querySelector('input,select').getBoundingClientRect();return {top:Math.round(x.top),bottom:Math.round(x.bottom),width:Math.round(x.width)}};return {viewport:[innerWidth,innerHeight],dialog:[Math.round(r.width),Math.round(r.height)],scrollTop:s.scrollTop,scrollHeight:s.scrollHeight,clientHeight:s.clientHeight,scrollRect:{top:Math.round(sr.top),bottom:Math.round(sr.bottom)},heading:rect(h),labels:labels.slice(0,2).map(rect),firstInputs:fields.slice(0,2).map((f)=>({label:f.querySelector('.recurring-field-label').innerText,rect:inputRect(f)})),firstRowSameY:(()=>{const a=inputRect(fields[0]),b=inputRect(fields[1]);return a.top===b.top})(),schedule:schedule.map((f)=>({label:f.querySelector('.recurring-field-label').innerText,field:rect(f),input:inputRect(f)})),lastInput:inputRect([...s.querySelectorAll('input:not([type=checkbox]),select')].at(-1).parentElement.closest('label')),grid:getComputedStyle(groups[0]).gridTemplateColumns,footer:(()=>{const f=d.querySelector('.recurring-modal-actions').getBoundingClientRect();return {top:Math.round(f.top),bottom:Math.round(f.bottom)}})(),scrollbar:getComputedStyle(s).scrollbarWidth}})()`)) });
    const results = [];
    await viewport(1440, 1000); await click('.recurring-main-add'); await click('.recurring-type-options button'); results.push(await inspect('desktop-open'));
    await evaluate("document.querySelector('.recurring-form-scroll').scrollTop=99999"); await sleep(150); results.push(await inspect('desktop-bottom'));
    await click('.recurring-modal-actions button[type=button]'); await click('.recurring-main-add'); await click('.recurring-type-options button'); results.push(await inspect('desktop-reopen'));
    await click('.recurring-dialog-back'); await click('.recurring-type-options button:nth-child(2)'); results.push(await inspect('desktop-return-and-type'));
    await viewport(390, 844); results.push(await inspect('mobile-open'));
    await evaluate("document.querySelector('.recurring-form-scroll').scrollTop=99999"); await sleep(150); results.push(await inspect('mobile-bottom'));
    await click('.recurring-dialog-back'); await click('.recurring-type-options button:nth-child(3)'); results.push(await inspect('mobile-type-change'));
    const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); fs.writeFileSync('.tmp-recurring-fixed-mobile.png', Buffer.from(capture.data, 'base64'));
    console.log(JSON.stringify({ browser: version.Browser, results, errors }, null, 2));
    socket.close(); browser.kill();
    if (errors.length || results.some((r) => r.stage === 'select' || r.scrollTop !== 0 && !r.name.endsWith('bottom') || r.name.endsWith('open') && (r.heading.top < r.scrollRect.top || r.labels.some((x) => x.top < r.scrollRect.top)) || (r.viewport[0] > 600 && !r.firstRowSameY) || r.name.endsWith('bottom') && r.lastInput.bottom > r.scrollRect.bottom || r.footer.bottom > r.viewport[1])) process.exitCode = 1;
})().catch((error) => { console.error(error); process.exitCode = 1; });
