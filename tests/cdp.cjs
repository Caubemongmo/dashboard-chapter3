/* Điều khiển Edge/Chrome có sẵn trên máy qua DevTools Protocol, không cần cài thêm gói nào (Node ≥ 22).
   Đặt biến môi trường DASHBOARD_BROWSER nếu trình duyệt nằm ở chỗ khác. */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BROWSERS = [
  process.env.DASHBOARD_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium',
];
const FLAGS = ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-breakpad'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Chờ tới khi fn() trả về giá trị đúng, tối đa `ms` mili giây. */
async function until(fn, what, ms = 10000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) { const v = await fn(); if (v) return v; }
  throw Error('Quá thời gian chờ: ' + what);
}

/** Mở một trình duyệt ẩn với hồ sơ tạm riêng, không đụng tới trình duyệt đang dùng. */
async function launch() {
  const exe = BROWSERS.find((p) => p && fs.existsSync(p));
  if (!exe) throw Error('Không tìm thấy Edge hoặc Chrome. Hãy đặt biến môi trường DASHBOARD_BROWSER.');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dashboard-test-')), downloads = path.join(dir, 'downloads');
  spawn(exe, [...FLAGS, `--user-data-dir=${dir}`, 'about:blank'], { stdio: 'ignore' });
  // Edge có thể tự khởi động lại thành tiến trình khác, nên liên lạc qua cổng nó ghi ra đĩa chứ không dựa vào PID
  const portFile = path.join(dir, 'DevToolsActivePort');
  const [port, route] = await until(() => { const l = fs.existsSync(portFile) ? fs.readFileSync(portFile, 'utf8').split('\n') : []; return l.length > 1 && l; }, 'trình duyệt khởi động', 20000);
  const ws = new WebSocket(`ws://127.0.0.1:${port}${route}`);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(Error('Không nối được với trình duyệt')); });

  let id = 0, closed = false;
  const waiting = new Map(), listeners = new Map();
  // Mất kết nối giữa chừng thì mọi lệnh đang chờ phải báo lỗi; nếu không Node sẽ thoát êm như thể test đã đạt
  ws.onclose = () => { closed = true; for (const w of waiting.values()) w.reject(Error('Trình duyệt đã đóng kết nối')); waiting.clear(); };
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (!m.id) { listeners.get(m.sessionId)?.(m); return; }
    const { resolve, reject } = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.error) reject(Error(m.error.message)); else resolve(m.result);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    if (closed) { reject(Error('Trình duyệt đã đóng kết nối')); return; }
    waiting.set(++id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });

  /** Mở một cửa sổ mới; các cửa sổ chạy độc lập với nhau. */
  async function page() {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', newWindow: true });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId), errors = [];
    let loaded = () => {};
    listeners.set(sessionId, ({ method, params }) => {
      if (method === 'Page.loadEventFired') loaded();
      else if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description || params.exceptionDetails.text);
      else if (method === 'Log.entryAdded' && params.entry.level === 'error') errors.push(`${params.entry.text} ${params.entry.url || ''}`);
    });
    for (const domain of ['Page', 'Runtime', 'Log']) await call(domain + '.enable');
    await call('Emulation.setFocusEmulationEnabled', { enabled: true }); // cửa sổ nào cũng nhận được phím như đang được chọn

    return {
      errors, downloads,
      resize: (width, height) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }),
      async goto(url) { const done = new Promise((r) => { loaded = r; }); await call('Page.navigate', { url }); await done; },
      /** Chạy fn trong trang với các đối số JSON, trả về kết quả. */
      async run(fn, ...args) {
        const r = await call('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      },
      async mouse(x, y, click = false) {
        await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
        if (click) for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      },
      async key(key, keyCode, text) {
        await call('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: keyCode, text });
        await call('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: keyCode });
      },
    };
  }

  /** Đóng trình duyệt. Hồ sơ tạm do một tiến trình nền xóa sau, vì Windows còn giữ khóa tệp thêm vài giây. */
  async function close() {
    await Promise.race([send('Browser.close').catch(() => {}), sleep(3000)]);
    ws.close();
    const clean = "require('node:fs/promises').rm(process.argv[1], { recursive: true, force: true, maxRetries: 20, retryDelay: 200 })";
    spawn(process.execPath, ['-e', clean, dir], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }

  process.once('SIGINT', () => close().finally(() => process.exit(130))); // Ctrl+C cũng không để lại trình duyệt chạy ngầm
  return { page, close };
}

module.exports = { launch, until };
