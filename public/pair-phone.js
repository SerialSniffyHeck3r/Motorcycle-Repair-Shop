'use strict';
const el = id => document.getElementById(id);
const endpoint = '/api/phone-pairing';
const relayStatus = { ready: '발송 대기 중', offline: '연결이 끊겼거나 발송 대기 전',
  sim: '문자 유심 확인 필요', permission: '문자 권한 확인 필요', stopped: '폰에서 일시 중지' };
const trialStatus = { approved: '휴대전화가 시험 문자를 가져갈 때까지 기다리는 중입니다.',
  sending: '휴대전화에서 시험 문자를 보내는 중입니다.', sent: '휴대전화가 발송 성공을 보고했습니다. 받은 휴대전화에서 메시지를 확인하세요.',
  failed: '시험 문자를 보내지 못했습니다.', unknown: '발송 결과를 확인해 주세요.', skipped: '시험 문자가 취소되었습니다.' };
let state;
let busy = false;
let refreshing = false;
let generation = 0;
let expiresAt = 0;
let inviteId;
let drawnDevices;

async function request(action, body) {
  const response = await fetch(endpoint + (action ? '/' + action : ''), {
    ...(action && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(25_000),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error ?? '페어링 서버를 확인해 주세요.');
  return payload;
}

function notice(text, error = false) {
  const host = el('notice');
  host.hidden = !text;
  host.textContent = text;
  host.dataset.error = String(error);
}

function clearCode() {
  expiresAt = 0;
  inviteId = undefined;
  el('pair-code').hidden = true;
  el('qr-image').replaceChildren();
}

// 화면이 열려 있어도 만료 시각이 지나면 QR 그림을 걷는다. 서버는 별도로 만료와 일회 사용을 검사한다.
function updateExpiry() {
  if (!expiresAt) return;
  const seconds = Math.ceil((expiresAt - Date.now()) / 1000);
  if (seconds <= 0) {
    clearCode();
    notice('QR이 만료되었습니다. 새 QR을 만들어 주세요.');
    return;
  }
  el('expires').textContent = `유효 시간 ${Math.floor(seconds / 60)}분 ${seconds % 60}초 · 한 번 등록하면 만료됩니다.`;
}

function showCode(ticket) {
  const qr = window.qrcode(0, 'M');
  qr.addData(ticket.qr);
  qr.make();
  const image = new Image();
  image.alt = '매장폰 페어링 QR';
  image.src = qr.createDataURL(5, 20);
  expiresAt = Date.parse(ticket.expiresAt);
  inviteId = ticket.deviceId;
  el('qr-image').replaceChildren(image);
  el('pair-code').hidden = false;
  updateExpiry();
}

function render() {
  const registered = Boolean(state?.phone);
  const configured = Boolean(state?.configured);
  const addresses = state?.addresses ?? [];
  const ready = state?.health === 'ready' && !state.senderPaused;
  el('connection').textContent = state === null ? '연습 모드에서는 기기를 등록할 수 없습니다.'
    : state === undefined ? '연결 상태를 확인하고 있습니다.'
    : state.enabled ? '매장폰 문자 사용 중' : registered ? '매장폰 등록 완료' : '매장폰 등록 전';
  el('pairing').hidden = !state;
  el('registered').hidden = !state || !registered;
  el('setup').hidden = configured || !addresses.length;
  el('no-address').hidden = configured || Boolean(addresses.length);
  el('invite').hidden = !configured;
  el('issue').textContent = expiresAt ? '새 페어링 QR 만들기' : '페어링 QR 만들기';
  if (inviteId && state?.devices?.some(device => device.id === inviteId)) clearCode();
  const senderOption = el('role').querySelector('[value="sender"]');
  senderOption.disabled = registered;
  if (registered && el('role').value === 'sender') el('role').value = 'staff';
  renderInviteFields();

  // 상태 확인 중에도 직원이 고른 포트나 입력 중인 전화번호를 덮어쓰지 않는다.
  const select = el('address');
  if (JSON.stringify(addresses) !== select.dataset.addresses) {
    const selected = select.value;
    // 주소가 여러 개라면 첫 번째 행이 정답이라고 가정하지 않는다. 고르기 전엔
    // 폼을 제출할 수 없고, VMware 같은 어댑터는 목록에서 구별할 수 있다.
    const options = addresses.map(info => new Option(
      `${info.name}${info.virtual ? ' (가상 어댑터)' : ''} · ${info.address}`, info.address));
    if (addresses.length > 1 || addresses[0]?.virtual) options.unshift(new Option('갤럭시와 같은 네트워크의 PC 주소 선택', ''));
    select.replaceChildren(...options);
    if (addresses.some(info => info.address === selected)) select.value = selected;
    select.dataset.addresses = JSON.stringify(addresses);
  }
  el('phone').textContent = state?.phone ?? '';
  el('health').textContent = state?.senderPaused ? '새 문자 배정 중지' : relayStatus[state?.health] ?? '';
  el('start-relay').hidden = ready || Boolean(state?.senderPaused);
  el('test-state').textContent = trialStatus[state?.testState] ?? '매장에서 확인할 수 있는 번호로 보냅니다.';
  el('test-send').disabled = busy || !ready || ['approved', 'sending'].includes(state?.testState);
  el('activate').hidden = Boolean(state?.enabled) || !state?.verified;
  el('activate-send').disabled = busy || !ready;
  el('pause-sender').textContent = state?.senderPaused ? '같은 폰에 배정 재개' : '새 문자 배정 중지';
  el('sender-drain').hidden = !(state?.senderPaused && state?.inFlight);
  for (const button of [el('issue'), el('setup').querySelector('button'), el('pause-sender'), el('refresh')]) {
    button.disabled = busy;
  }
  renderDevices();
}

function renderInviteFields() {
  const staff = el('role').value === 'staff';
  el('staff-name-label').hidden = !staff;
  el('staff-name').hidden = !staff;
  el('staff-name').required = staff;
}

function deviceButton(name, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = name;
  button.disabled = busy;
  button.onclick = action;
  return button;
}

// 기기별 연결 해제와 발송폰 교체를 분리한다. 조회 중인 직원 폰은 그대로 두고
// 기존 발송폰에서 진행 중인 문자가 정리된 뒤에만 새 폰을 지정할 수 있다.
function renderDevices() {
  const devices = state?.devices ?? [];
  el('devices').hidden = !devices.length;
  const signature = JSON.stringify([busy, state?.senderId, state?.senderPaused, state?.inFlight,
    devices.map(({ id, name, accountName, role }) => [id, name, accountName, role])]);
  if (drawnDevices === signature) return;
  drawnDevices = signature;
  el('device-list').replaceChildren(...devices.map(device => {
    const row = document.createElement('li');
    const sender = state.senderId === device.id;
    const line = document.createElement('strong');
    line.textContent = `${device.accountName} · ${device.name}${sender ? ' · 지정 발송폰' : ''}`;
    row.append(line);
    const buttons = document.createElement('div');
    if (device.role === 'owner' && !sender && (!state.senderId || state.senderPaused) && !state.inFlight) {
      buttons.append(deviceButton('발송폰으로 지정', () => {
        if (confirm(`${device.name}을(를) 유일한 발송폰으로 지정할까요?`)) {
          void run('sender', { id: device.id, confirmed: true }, '지정 발송폰을 바꿨습니다.');
        }
      }));
    }
    buttons.append(deviceButton('연결 해제', () => {
      if (confirm(`${device.accountName}의 ${device.name} 연결을 해제할까요?`)) {
        void run('revoke', { id: device.id, confirmed: true }, '해당 기기의 연결을 해제했습니다.');
      }
    }));
    row.append(buttons);
    return row;
  }));
}

async function refresh(explicit = false) {
  if (busy || refreshing || (!explicit && document.hidden)) return;
  refreshing = true;
  const started = generation;
  try {
    const result = await request();
    if (generation !== started) return;
    state = result;
    render();
  } catch (error) {
    if (generation === started) notice(error.message, true);
  } finally {
    refreshing = false;
  }
}

async function run(action, body, message) {
  if (busy) return;
  generation++;
  busy = true;
  notice('');
  render();
  try {
    // 주소 선택 직후에는 같은 창에서 QR을 띄운다. 등록 후 재발급하기 전에는 이전 폰을 해제해야 한다.
    if (action === 'setup') state = await request('setup', body);
    if (action === 'setup' || action === 'pair') showCode(await request('pair', action === 'setup' ? {} : body));
    else state = await request(action, body);
    if (message) notice(message);
  } catch (error) {
    notice(error.message, true);
  } finally {
    busy = false;
    render();
  }
}

el('refresh').onclick = () => void refresh(true);
el('role').onchange = renderInviteFields;
el('invite').onsubmit = event => {
  event.preventDefault();
  void run('pair', { role: el('role').value, name: el('staff-name').value });
};
el('setup').onsubmit = event => {
  event.preventDefault();
  void run('setup', { address: el('address').value });
};
el('test').onsubmit = event => {
  event.preventDefault();
  void run('test', { number: el('number').value, confirmed: event.target.elements.confirmed.checked }, '시험 문자를 요청했습니다.');
};
el('activate').onsubmit = event => {
  event.preventDefault();
  void run('activate', { confirmed: event.target.elements.confirmed.checked }, '매장폰 문자 발송을 켰습니다.');
};
el('pause-sender').onclick = () => {
  const paused = state.senderPaused;
  void run(paused ? 'sender-resume' : 'sender-pause', {},
    paused ? '같은 폰에 새 문자를 다시 배정합니다.' : '기존 발송폰에 새 문자를 배정하지 않습니다.');
};
void refresh(true);
setInterval(() => void refresh(), 3000);
setInterval(updateExpiry, 1000);
