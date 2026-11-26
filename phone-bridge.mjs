import { X509Certificate } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { dirname, resolve } from 'node:path';

const bits = ip => ip.split('.').reduce((value, octet) => value * 256 + Number(octet), 0);
const privateIp = ip => /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2[0-9]|3[01])\.)/.test(ip);
const virtualAdapter = /vmware|vmnet|virtualbox|host.only|vethernet|hyper-v|virtual ethernet|wsl/i;

// 사설 IP가 곧 매장 Wi-Fi 주소인 것은 아니다. 가상 머신 전용 어댑터는
// 별도로 표시하고 뒤로 보내, 같은 공유기에 연결된 어댑터를 찾기 쉽게 한다.
export const phoneBridgeAddresses = () => Object.entries(networkInterfaces()).flatMap(([name, addresses]) =>
  addresses.filter(row => row.family === 'IPv4' && !row.internal && privateIp(row.address))
    .map(row => ({ name, address: row.address, virtual: virtualAdapter.test(name) })))
  .sort((left, right) => Number(left.virtual) - Number(right.virtual));

export async function startPhoneBridge({ file, phoneSms, response, readBody }) {
  let settings;
  try {
    settings = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  const { address, port = 8175 } = settings;
  const nic = Object.values(networkInterfaces()).flat().find(row => row.family === 'IPv4' && row.address === address);
  if (!isIPv4(address) || !nic || (!privateIp(address) && address !== '127.0.0.1') ||
    !Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('매장폰 설정의 IP와 로컬 네트워크 어댑터를 확인해 주세요.');
  }
  const origin = `https://${address}:${port}`;
  const cert = new X509Certificate(await readFile(resolve(dirname(file), settings.certificate)));
  if (!cert.checkIP(address) || Date.now() < Date.parse(cert.validFrom) || Date.now() >= Date.parse(cert.validTo)) {
    throw new Error('매장폰 HTTPS 인증서의 IP 또는 유효기간을 확인해 주세요.');
  }
  const pfx = await readFile(resolve(dirname(file), settings.pfx));
  const mask = bits(nic.netmask);
  const localNetwork = bits(address) & mask;
  const allowed = new Set(['/bridge/v1/pair', '/bridge/v1/poll', '/bridge/v1/wait', '/bridge/v1/result',
    '/bridge/v1/overview', '/bridge/v1/review', '/bridge/v1/work', '/bridge/v1/manual']);
  const bridge = createServer({ pfx, passphrase: settings.passphrase, minVersion: 'TLSv1.2',
    requestTimeout: 8000, headersTimeout: 5000, keepAliveTimeout: 10000, maxHeaderSize: 8192 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // 관리 화면은 포트가 다르다. 이 리스너에는 매장폰 전용 경로만 열고
    // 같은 어댑터의 서브넷에서 온 앱 연결만 허용한다.
    const peer = req.socket.remoteAddress;
    if (!isIPv4(peer) || (bits(peer) & mask) !== localNetwork ||
      req.headers.host !== `${address}:${port}` || req.headers.origin) {
      return response(res, 403, { error: '매장 Wi-Fi에서 연결해 주세요.' });
    }
    if (req.method !== 'POST' || !allowed.has(req.url)) return response(res, 404, { error: '요청을 찾을 수 없습니다.' });
    try {
      const cancel = req.url === '/bridge/v1/wait' ? new AbortController() : null;
      if (cancel) res.once('close', () => cancel.abort());
      const body = await readBody(req, req.url === '/bridge/v1/work' ? 16384 : 4096);
      const payload = await phoneSms.phoneRequest(req.url, req.headers.authorization, body, cancel?.signal);
      if (!res.destroyed) return response(res, 200, payload);
    } catch (error) {
      if (!error.status) console.error('매장폰 요청 오류', error.code ?? error.name);
      if (!res.headersSent) response(res, error.status || 500, { error: error.status ? error.message : '매장폰 요청 오류' });
    }
  });
  await new Promise((done, reject) => {
    bridge.once('error', reject);
    bridge.listen(port, address, () => {
      bridge.off('error', reject);
      done();
    });
  });
  bridge.on('error', error => {
    phoneSms.setLink(null);
    if (bridge.listening) bridge.close();
    console.error('매장폰 리스너 오류', error.code ?? error.name);
  });
  bridge.unref();
  phoneSms.setLink({ origin, fingerprint: cert.fingerprint256.replaceAll(':', '').toLowerCase() });
  console.log(`매장폰 문자 연결  ${origin}`);
  return true;
}
