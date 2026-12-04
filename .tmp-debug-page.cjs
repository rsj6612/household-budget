const http = require('http');
const get = (path) => new Promise((resolve, reject) => { http.get('http://127.0.0.1:9334' + path, (res) => { let data = ''; res.on('data', (part) => data += part); res.on('end', () => resolve(JSON.parse(data))); }).on('error', reject); });
(async () => {
    const target = (await get('/json/list')).find((item) => item.type === 'page' && item.url.includes('/fixed-expenses'));
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }));
    ws.addEventListener('message', (event) => { const message = JSON.parse(event.data); if (message.id === 1) { console.log(message.result.result.value); ws.close(); } });
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: "JSON.stringify({title:document.title,body:document.body.innerText.slice(0,1800),root:document.querySelector('#root')?.innerHTML.slice(0,800)})", returnByValue: true } }));
})().catch((error) => { console.error(error); process.exitCode = 1; });
