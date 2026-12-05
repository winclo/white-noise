// CDP 客户端（Node 内建 WebSocket，零依赖）：截图/输入/求值
import { writeFileSync } from 'node:fs';

export async function findTab(filter = '8812') {
  const res = await fetch(`http://localhost:${PORT}/json/list`);
  const tabs = await res.json();
  const page = tabs.filter(t => t.type === 'page').find(t => t.url.includes(filter));
  if (!page) throw new Error('tab not found: ' + filter);
  return page;
}

export let PORT = 9333;
export function setPort(p) { PORT = p; }

export class Cdp {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.handlers = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      } else if (msg.method && this.handlers.has(msg.method)) {
        this.handlers.get(msg.method)(msg.params);
      }
    });
  }
  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
    return new Cdp(ws);
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, fn) { this.handlers.set(method, fn); }
  close() { this.ws.close(); }

  async eval(expression, awaitPromise = false) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
    if (r.exceptionDetails) throw new Error('page eval: ' + JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result.value;
  }
  async screenshot(path) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path, Buffer.from(r.data, 'base64'));
    return path;
  }
  async key(code, type = 'keyDown') {
    await this.send('Input.dispatchKeyEvent', { type, key: code, code, windowsVirtualKeyCode: vk(code) });
  }
  async tap(code) { await this.key(code, 'keyDown'); await new Promise(r => setTimeout(r, 40)); await this.key(code, 'keyUp'); }
}

function vk(code) {
  const m = { Enter: 13, Space: 32, KeyW: 87, KeyA: 65, KeyS: 83, KeyD: 68, KeyR: 82, KeyF: 70, KeyH: 72, KeyC: 67, KeyM: 77, KeyE: 69, Escape: 27, ShiftLeft: 16, Digit1: 49, Digit2: 50, Digit3: 51 };
  return m[code] ?? 0;
}

export const sleep = (ms) => new Promise(r => setTimeout(r, ms));
