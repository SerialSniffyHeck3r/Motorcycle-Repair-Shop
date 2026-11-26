const icons = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  wrench: '<path d="M20.8 7.6 17 11.4l-4.4-4.5 3.7-3.7a6 6 0 0 0-7.4 7.5l-5.7 5.7a2.9 2.9 0 0 0 4.1 4.1l5.7-5.7a6 6 0 0 0 7.8-7.2Z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.9M16 3a4 4 0 0 1 0 8"/><circle cx="9" cy="7" r="4"/>',
  box: '<path d="m12 3 9 5v8l-9 5-9-5V8l9-5Zm0 9 9-4m-9 4L3 8m9 4v9M7.5 5.5l9 5"/>',
  settings: '<path d="M9 3h6l.6 3 2.8 1.6 2.8-.9 1.5 2.6-2.2 2.1v3.2l2.2 2.1-1.5 2.6-2.8-.9-2.8 1.6-.6 2H9l-.6-2-2.8-1.6-2.8.9-1.5-2.6 2.2-2.1v-3.2L1.3 9.3l1.5-2.6 2.8.9L8.4 6 9 3Z"/><circle cx="12" cy="13" r="3"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  phone: '<rect x="6" y="2.5" width="12" height="19" rx="2"/><path d="M10 18h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5 5-5"/>',
  clipboard: '<rect x="5" y="5" width="14" height="16" rx="2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 11h6m-6 4h6"/>',
  warning: '<path d="M10.4 4.6 3 18a1.5 1.5 0 0 0 1.3 2.2h15.4A1.5 1.5 0 0 0 21 18L13.6 4.6a1.8 1.8 0 0 0-3.2 0ZM12 10v3m0 3v.1"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m16 16 4 4"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  bike: '<circle cx="5.5" cy="16.5" r="3.5"/><circle cx="18.5" cy="16.5" r="3.5"/><path d="m6 16 4-7 4 7H6m9-10h2l1.5 10M7 9h4"/>',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
const pages = {
  dashboard: ['대시보드', 'dashboard'], jobs: ['정비 작업', 'wrench'],
  customers: ['고객 · 차량', 'users'], inventory: ['부품 재고', 'box'],
  reminders: ['주기 문자', 'calendar'], phone: ['매장폰 문자', 'phone'], settings: ['백업 · 설정', 'settings'],
};
const stages = { received: '접수', working: '정비 중', done: '정비 완료', cancelled: '취소' };
const workStages = ['received', 'working', 'done'];
const jobStockSources = {
  shop: ['매장 재고 사용', '사용할 부품과 수량을 선택합니다.'],
  customer: ['고객 지참 부품', '매장 재고를 차감하지 않습니다.'],
  none: ['부품 미사용', '점검처럼 부품을 쓰지 않는 작업입니다.'],
};
const stockStates = { critical: '품절', low: '재고 부족', available: '정상' };
// 입·출고의 이름과 기호는 한곳에서 가져온다. 목록, 입력창, 이력에서
// 서로 다른 색이나 표현이 섞여 같은 방향을 다르게 보이게 하지 않는다.
const stockDirections = {
  in: { label: '입고', icon: 'plus', sign: '+', example: '예시 거래처에서 부품 입고' },
  out: { label: '출고', icon: 'minus', sign: '−', example: '예시 매장 판매 또는 거래처 반품' },
};
const reminderStates = { due: '기준 도달', soon: '교체 임박', later: '여유', check: '기록 확인', insufficient: '거리 기록 부족', paused: '중지' };
const noticeStates = { accepted: '문자 서비스 접수', manual: '직접 발송 기록', pending: '발송 처리 중',
  unknown: '발송 확인 필요', failed: '접수 실패', queued: '발송 대기', void: '발송 취소' };
const jobSmsLabels = { start: '정비 시작', complete: '정비 완료' };
const jobSmsRecords = jobId => (data.jobSms ?? []).filter(row => row.jobId === jobId);
const noticeLabel = row => row.providerCode === 'phone-sent' ? '휴대폰 발송 확인' :
  row.providerCode === 'phone-failed' ? '휴대폰 발송 실패' :
  row.providerCode === 'phone-unknown' ? '결과 확인 필요' :
  row.providerCode === 'operator-delivered' ? '발송 확인 기록' :
  row.providerCode === 'operator-not-sent' ? '미발송 확인' : noticeStates[row.state];
const kindDefaults = ['공용', '스쿠터', '언더본', '매뉴얼', '전기'];
const number = new Intl.NumberFormat('ko-KR');
const won = value => `${number.format(value)}원`;
const content = document.querySelector('#content');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const filters = {
  jobs: { search: '', status: '', period: '' },
  customers: { search: '', tag: '', consent: '', visit: '', order: 'recent' },
  inventory: { search: '', status: '', kind: '', middle: '', small: '' },
  reminders: { search: '', status: '' },
};
let data;
let connected = false;
let page = '';
let modal = null;
let saving = false;
let pendingJobStage = null;
let toastTimer;

// 모든 사용자 입력과 DB 문자열은 HTML 템플릿에 들어가기 직전에 이스케이프한다.
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const find = (type, id) => data[type].find(row => row.id === id);
const itemsOf = id => data.items.filter(item => item.jobId === id);
const jobCost = job => job.labor + itemsOf(job.id).reduce((sum, item) => sum + item.price * item.quantity, 0);
const stockStatus = part => part.stock === 0 ? 'critical' : part.stock <= part.minimum ? 'low' : 'available';
const isLow = part => stockStatus(part) !== 'available';
const jobVehicle = job => find('vehicles', job.vehicleId);
const jobCustomer = job => find('customers', jobVehicle(job)?.customerId);
const badge = (key, copy) => `<span class="badge ${key}">${copy}</span>`;
const km = value => value == null ? '—' : `${number.format(value)} km`;
const displayMinute = value => (value ?? '').replace('T', ' ');
const kstClock = time => new Date(time + 9 * 3600000).toISOString();
const kstMinute = (time = Date.now()) => kstClock(time).slice(0, 16);
const shortDate = value => `${Number(value.slice(5, 7))}.${Number(value.slice(8, 10))}`;
const today = () => kstMinute().slice(0, 10);
const catalogEnabled = () => Array.isArray(data.catalog);
const jobWorkflowEnabled = () => data.jobWorkflow === 1;
const catalogEntry = id => data.catalog?.find(row => row.id === Number(id));
const catalogChildren = (scope, parentId) => (data.catalog ?? []).filter(row => row.scope === scope && row.parentId === parentId);
const namedCatalogEntry = (scope, parentId, name) => catalogChildren(scope, parentId)
  .find(row => name && row.name.toLowerCase() === name.toLowerCase());
const uniqueNames = names => [...new Set(names.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
const nameChoices = names => uniqueNames(names).map(name => [name, name]);
const kinds = () => [...kindDefaults, ...catalogChildren('parts', null).map(row => row.name),
  ...data.parts.map(part => part.kind), ...data.vehicles.map(vehicle => vehicle.kind)];
const smsStates = { due: ['발송일 도래', 'received'], scheduled: ['예약 중', 'working'],
  paused: ['중지', 'cancelled'], unset: ['미설정', 'insufficient'] };
const smsState = customer => !customer.smsSchedule ? 'unset' : !customer.smsSchedule.enabled ? 'paused' :
  Date.parse(customer.smsSchedule.nextAt) <= Date.now() ? 'due' : 'scheduled';
const smsStatus = customer => {
  const [label, tone] = smsStates[smsState(customer)];
  return badge(tone, label);
};
const manualSmsAvailable = customer => !data.smsReady && customer.smsAllowed && customer.mobile && smsState(customer) === 'due';
const formatSmsTime = at => at ? displayMinute(kstMinute(Date.parse(at))) : '—';
const customerVehicles = customerId => data.vehicles.filter(vehicle => vehicle.customerId === customerId);
const customerSearch = (customer, query) => matches(query, customer.name, customer.phone, ...customer.tags) ||
  customerVehicles(customer.id).some(vehicle => matches(query, vehicle.model, vehicle.plate));
const visitCutoff = days => kstMinute(Date.now() - days * 86400000);
const tagList = tags => tags.map(tag => `<span class="tag">${escape(tag)}</span>`).join('');
const classification = part => [part.kind || '종류 미지정', part.category, part.subcategory].filter(Boolean).join(' / ');

function button(label, action, id = '', options = {}) {
  const { glyph, primary = false, quiet = false, stockDirection, accessibleName } = options;
  return `<button type="button" class="button${primary ? ' primary' : ''}${quiet ? ' quiet' : ''}${stockDirection ? ' stock-' + stockDirection : ''}"
    data-action="${action}" data-id="${id}"${accessibleName ? ` aria-label="${escape(accessibleName)}"` : ''}>${glyph ? icon(glyph) : ''}${label}</button>`;
}
const stockAction = (part, direction) => {
  const { label, icon: glyph } = stockDirections[direction];
  return button(label, 'move-' + direction, part.id, { glyph, stockDirection: direction, accessibleName: `${part.name} ${label}` });
};
const stockMarker = (direction, quantity) => {
  const { label, sign } = stockDirections[direction];
  return `<span class="stock-marker stock-${direction}">${label}${quantity == null ? '' : ` <strong>${sign}${number.format(quantity)}</strong>`}</span>`;
};
const add = (label, action, id) => button(label, action, id, { primary: true, glyph: 'plus' });
const cell = (value, action, id, note = '') => `<button type="button" class="cell-primary" data-action="${action}" data-id="${id}">${escape(value)}</button>${note ? `<span class="cell-note">${escape(note)}</span>` : ''}`;
const link = (label, pageName) => `<a class="button quiet" href="#${pageName}">${label}</a>`;
const empty = (copy, action = '') => `<div class="empty"><p>${copy}</p>${action}</div>`;
const heading = (title, copy, action = '') => `<div class="page-heading"><div><h1>${title}</h1>${copy ? `<p class="subtitle">${copy}</p>` : ''}</div>${action}</div>`;
const panel = (title, body, action = '', count = '') => `<section class="panel"><div class="panel-header"><div class="heading-inline"><h2>${title}</h2>${count}</div>${action}</div>${body}</section>`;

function table(titles, rows, emptyCopy) {
  if (!rows.length) return empty(emptyCopy);
  return `<div class="table-wrap"><table><thead><tr>${titles.map(title => `<th scope="col">${title}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row => `<tr>${row.map(value => `<td>${value}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

async function request(path, options) {
  const res = await fetch(path, options);
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || '요청을 처리할 수 없습니다.');
  return result;
}

async function refresh() {
  data = await request('/api/state');
  connected = true;
}

function announce(message, stockDirection, undo) {
  toast.classList.toggle('stock-in', stockDirection === 'in');
  toast.classList.toggle('stock-out', stockDirection === 'out');
  toast.textContent = message;
  if (undo) {
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'toast-action';
    action.textContent = '되돌리기';
    action.addEventListener('click', undo, { once: true });
    toast.append(action);
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.textContent = ''; }, undo ? 9000 : 4400);
}

function renderChrome() {
  const nav = (key, extra = '') => `<a class="${extra}" href="#${key}"${key === page ? ' aria-current="page"' : ''}>${icon(pages[key][1])}<span>${pages[key][0]}</span></a>`;
  document.querySelector('#navigation').innerHTML = `<div class="navigation-label">매장 관리</div>${Object.keys(pages).filter(key => key !== 'settings').map(key => nav(key)).join('')}${nav('settings', 'mobile-settings')}`;
  document.querySelector('#sidebar-bottom').innerHTML = `${nav('settings')}<div class="local-status${connected ? '' : ' offline'}">${connected ? '매장 PC에 저장 중' : '연결 확인 필요'}</div>`;
  const date = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'full', timeZone: 'Asia/Seoul' }).format(new Date());
  document.querySelector('#topbar').innerHTML = `<div class="breadcrumb"><span>매장 관리</span>${icon('chevron')}<b>${pages[page][0]}</b></div>
    <div class="top-meta">${data?.demo ? '<span class="demo-label">연습용</span>' : ''}${icon('calendar')}<time datetime="${today()}">${date}</time></div>`;
}

// 최근 7일의 접수 일자를 기준으로 계산한다. 완료로 바뀌어도 실제 접수일은 이동하지 않는다.
function renderDashboard() {
  const todayJobs = data.jobs.filter(job => job.date === today() && job.stage !== 'cancelled');
  const shortParts = data.parts.filter(isLow).sort((a, b) => a.stock - b.stock);
  const daily = Array.from({ length: 7 }, (_, index) => {
    const key = kstMinute(Date.now() - (6 - index) * 86400000).slice(0, 10);
    return { day: shortDate(key), count: data.jobs.filter(job => job.date === key && job.stage !== 'cancelled').length };
  });
  const stats = [
    ['접수 대기', data.jobs.filter(job => job.stage === 'received').length, '건', 'clipboard', 'orange', 'received'],
    ['정비 중', data.jobs.filter(job => job.stage === 'working').length, '건', 'wrench', 'blue', 'working'],
    ['오늘 접수 · 완료', todayJobs.filter(job => job.stage === 'done').length, '건', 'check', 'green', 'done'],
    ['재고 알림', shortParts.length, '종', 'warning', 'amber', 'low'],
  ];
  const recentJobs = jobTable(data.jobs.slice(0, 6), true);
  const alerts = shortParts.length ? `<ul class="stock-alerts">${shortParts.slice(0, 5).map(part => `<li class="stock-alert-row">
    <span class="avatar ${part.stock ? 'amber' : 'orange'}">${icon('box')}</span>
    <div class="stock-alert-info">${cell(part.name, 'ledger', part.id)}
      <div class="stock-meta">${badge(stockStatus(part), part.stock ? `${number.format(part.stock)} ${escape(part.unit)}` : '품절')}
        <span>안전 재고 ${number.format(part.minimum)} ${escape(part.unit)}</span></div></div>
    ${stockAction(part, 'in')}</li>`).join('')}</ul>` : empty(data.parts.length ? '재고가 부족한 부품이 없습니다.' : '아직 등록한 부품이 없습니다.', data.parts.length ? '' : add('부품 등록', 'part-form'));
  const upcoming = data.customers.filter(customer => smsState(customer) === 'due').length;
  content.innerHTML = `${heading('정비소 대시보드', '', add('정비 접수', 'job-form'))}
    <section class="hero" aria-label="접수 현황">
      <div class="hero-current"><h2 class="hero-label">오늘 접수</h2>
        <div class="hero-number"><strong>${number.format(todayJobs.length)}</strong><span>건</span></div>
        <div class="hero-detail"><span>대기 <b>${todayJobs.filter(job => job.stage === 'received').length}</b></span><span>정비 중 <b>${todayJobs.filter(job => job.stage === 'working').length}</b></span><span>완료 <b>${todayJobs.filter(job => job.stage === 'done').length}</b></span></div>
      </div>
      <div class="hero-chart"><h2 class="hero-label">최근 7일 정비 접수</h2>
        <div class="chart" role="img" aria-label="${daily.map(day => `${day.day} ${day.count}건`).join(', ')}">${daily.map(day => `<div class="chart-day" title="${day.day} · ${day.count}건"><div class="chart-bar" data-count="${day.count}"></div><span>${day.day}</span></div>`).join('')}</div>
      </div>
    </section>
    <div class="stats">${stats.map(([title, value, unit, glyph, color, filter]) => `<button type="button" class="stat" data-action="dashboard-filter" data-id="${filter}"><span class="stat-icon ${color}">${icon(glyph)}</span><span><span class="stat-title">${title}</span><span class="stat-value">${number.format(value)}<small>${unit}</small></span></span></button>`).join('')}</div>
    ${upcoming ? `<div class="reminder-banner">${icon('calendar')}<span>발송일이 된 주기 문자 <strong>${number.format(upcoming)}건</strong></span>${link('주기 문자 보기', 'reminders')}</div>` : ''}
    <div class="dashboard-grid">${panel('최근 정비 이력', recentJobs, link('전체 보기', 'jobs'))}
      ${panel('재고 알림', alerts, button('재고 보기', 'dashboard-filter', 'low', { quiet: true }), `<span class="count">${shortParts.length}</span>`)}</div>`;
  const maximum = Math.max(1, ...daily.map(day => day.count));
  for (const bar of content.querySelectorAll('.chart-bar')) {
    bar.style.setProperty('--bar-size', Math.max(3, Math.round(Number(bar.dataset.count) / maximum * 51)) + 'px');
  }
}

function jobPath(job) {
  const small = catalogEntry(job.catalogId);
  const middle = catalogEntry(small?.parentId);
  return [middle?.name, small?.name === job.title ? '' : small?.name].filter(Boolean).join(' / ');
}

// 타임스탬프는 서버가 저장한 값만 보여 준다. 예전 장부나 진행 중인 작업의 빈칸을
// 접수 시각으로 채우면 실제 작업 시간으로 오해할 수 있다.
function jobTimes(job) {
  const entries = [['시작', job.startedAt], ['완료', job.completedAt]];
  return `<div class="job-times">${entries.map(([label, time]) =>
    `<span>${label} ${time ? `<time datetime="${escape(time)}">${escape(displayMinute(kstClock(Date.parse(time)).slice(0, 19)))}</time>` : '<span>—</span>'}</span>`).join('')}</div>`;
}

// 정비 화면에서는 상태 셋을 모두 고를 수 있고, 대시보드에서는 다음 상태로 바로 보낸다.
// 현재 상태를 표시하는 버튼도 텍스트와 테두리가 있어 색만으로 구분할 필요가 없다.
function jobStageButton(job, stage, label = stages[stage], compact = false) {
  const pending = pendingJobStage?.id === job.id;
  const active = job.stage === stage;
  const blocked = job.stage === 'received' && stage === 'done';
  if (job.stage === 'received' && stage === 'working') label = '정비 시작';
  return `<button type="button" class="job-stage-button stage-${stage}${compact ? ' next-stage' : ''}"
    data-action="job-stage" data-id="${job.id}" data-stage="${stage}" aria-label="${escape(job.title)} · ${label}"
    ${compact ? '' : `aria-pressed="${active}"`}${blocked ? ' title="정비를 시작한 뒤 완료할 수 있습니다."' : ''}
    ${pending || blocked ? ' disabled' : ''}>${pending && pendingJobStage.stage === stage ? '저장 중' : label}</button>`;
}

function jobTable(jobs, quick = false) {
  const columns = quick ? ['작업명', '고객 · 차량', '상태', '접수일'] : ['작업명', '고객 · 차량', '상태', '접수일', '작업 시각'];
  return table(columns, jobs.map(job => {
    const vehicle = jobVehicle(job);
    const customer = jobCustomer(job);
    const path = jobPath(job);
    const title = cell(job.title, 'job-form', job.id, [vehicle?.model, path].filter(Boolean).join(' · '));
    const owner = `${escape(customer?.name)}<span class="cell-note">${escape(vehicle?.plate || '차량번호 미등록')}</span>`;
    const next = job.stage === 'received' ? ['working', '정비 시작'] : job.stage === 'working' ? ['done', '완료 처리'] : null;
    const status = quick && next ? `<div class="recent-job-state">${badge(job.stage, stages[job.stage])}
      ${jobStageButton(job, ...next, true)}</div>` : badge(job.stage, stages[job.stage]);
    return quick ? [title, owner, status + (job.startedAt || job.completedAt ? jobTimes(job) : ''), shortDate(job.date)] :
      [title, owner, status, shortDate(job.date), jobTimes(job)];
  }), '조건에 맞는 정비 기록이 없습니다.');
}

function workshopJobs(jobs) {
  if (!jobs.length) return empty('조건에 맞는 정비 작업이 없습니다.');
  return `<ul class="work-jobs" aria-label="정비 작업 목록">${jobs.map(job => {
    const vehicle = jobVehicle(job);
    const customer = jobCustomer(job);
    const owner = [customer?.name, vehicle?.model, vehicle?.plate].filter(Boolean).join(' · ');
    const path = jobPath(job);
    const cancelled = job.stage === 'cancelled';
    const pending = pendingJobStage?.id === job.id;
    return `<li class="work-job">
      <div class="work-job-info">${cell(job.title, 'job-form', job.id, owner)}
        <div class="work-job-meta"><time datetime="${escape(job.date + (job.arrivalTime ? 'T' + job.arrivalTime : ''))}">${escape(job.date)}${job.arrivalTime ? ' ' + escape(job.arrivalTime) : ''}</time>
          ${path ? `<span>${escape(path)}</span>` : ''}</div>${jobTimes(job)}</div>
      <div class="work-job-state">
        ${cancelled ? badge('cancelled', stages.cancelled) :
          `<div class="job-stage-group" role="group" aria-label="${escape(job.title)} 상태"${pending ? ' aria-busy="true"' : ''}>
            ${workStages.map(stage => jobStageButton(job, stage)).join('')}</div>`}
      </div>
      <div class="work-job-cost"><span>정비 금액</span><strong class="amount">${cancelled ? '—' : won(jobCost(job))}</strong>
        <div class="work-job-links">${Array.isArray(data.jobSms) ? button('문자', 'job-sms', job.id, { quiet: true, accessibleName: `${job.title} 정비 상태 문자` }) : ''}
          ${button('상세', 'job-form', job.id, { quiet: true, accessibleName: `${job.title} 상세` })}</div></div>
    </li>`;
  }).join('')}</ul>`;
}

function jobStageFilters() {
  return `<div id="job-stage-filters" class="job-stage-filters" role="group" aria-label="정비 상태 필터">
    ${[['', '전체'], ...Object.entries(stages)].map(([stage, label]) =>
    `<button type="button" class="job-stage-filter${stage ? ' stage-' + stage : ''}" data-action="job-filter"
      data-stage="${stage}" aria-pressed="false"><span>${label}</span><strong data-count>0</strong></button>`).join('')}</div>`;
}

// 건수는 검색과 날짜를 반영하되 상태 필터와 독립적으로 계산한다. 진행 상태를 바꿀 때
// 다른 상태에 몇 건이 있는지 그대로 보여 주며, 검색 입력창의 포커스와 입력값을 유지한다.
function updateJobStageFilters(jobs, selected) {
  const counts = { received: 0, working: 0, done: 0, cancelled: 0 };
  for (const job of jobs) counts[job.stage]++;
  for (const filter of content.querySelectorAll('[data-action="job-filter"]')) {
    const stage = filter.dataset.stage;
    filter.setAttribute('aria-pressed', String(stage === selected));
    filter.querySelector('[data-count]').textContent = number.format(stage ? counts[stage] : jobs.length);
  }
}

function selectOptions(values, current) {
  return values.map(([id, label]) => `<option value="${escape(id)}"${String(id) === String(current ?? '') ? ' selected' : ''}>${escape(label)}</option>`).join('');
}

function filterSelect(id, label, choices, current) {
  return `<select id="${id}" aria-label="${label}">${selectOptions(choices, current)}</select>`;
}

// 필터는 고른 종류 아래의 이름만 보여 준다. 변경 시 자식 필터만 초기화해서
// 검색어와 재고 상태를 유지한 채 옆 분류로 바로 이동할 수 있다.
function inventoryFilters() {
  const { kind, middle, small } = filters.inventory;
  const byKind = data.parts.filter(part => !kind || (kind === '-unassigned-' ? !part.kind : part.kind === kind));
  const byMiddle = byKind.filter(part => !middle || part.category === middle);
  const roots = catalogChildren('parts', null).filter(row => !kind || row.name === kind);
  const middleRows = roots.flatMap(row => catalogChildren('parts', row.id));
  const smallRows = middleRows.filter(row => !middle || row.name === middle)
    .flatMap(row => catalogChildren('parts', row.id));
  return `${filterSelect('kind-filter', '오토바이 종류', [['', '전체 오토바이 종류'],
    ...nameChoices([...catalogChildren('parts', null).map(row => row.name), ...data.parts.map(part => part.kind)]),
    ['-unassigned-', '종류 미지정']], kind)}
    ${filterSelect('middle-filter', '중분류', [['', '전체 중분류'],
      ...nameChoices([...middleRows.map(row => row.name), ...byKind.map(part => part.category)])], middle)}
    ${filterSelect('small-filter', '소분류', [['', '전체 소분류'],
      ...nameChoices([...smallRows.map(row => row.name), ...byMiddle.map(part => part.subcategory)])], small)}`;
}

function listPage(title, copy, action, placeholder, extra = '', beforeToolbar = '') {
  content.innerHTML = `${heading(title, copy, action)}<section class="panel">${beforeToolbar}<div class="toolbar">
    <label class="search">${icon('search')}<input type="search" id="search" aria-label="${placeholder}" placeholder="${placeholder}" value="${escape(filters[page].search)}"></label>
    ${extra}<span class="table-count" id="table-count" aria-live="polite"></span>
  </div><div id="results"></div></section>`;
  renderResults();
}

function matches(query, ...values) {
  const canonical = value => String(value ?? '').toLowerCase().replace(/[\s-]/g, '');
  return values.some(value => canonical(value).includes(canonical(query)));
}

// 검색 중에는 결과만 교체한다. 입력 박스를 유지해야 한글 조합과 커서가 끊기지 않는다.
function renderResults() {
  const filter = filters[page];
  const results = document.querySelector('#results');
  let rows;
  if (page === 'jobs') {
    const matching = data.jobs.filter(job => {
      const vehicle = jobVehicle(job);
      const customer = jobCustomer(job);
      const category = catalogEntry(job.catalogId);
      return (!filter.period || job.date === today()) &&
        matches(filter.search, job.title, customer?.name, customer?.phone, vehicle?.model, vehicle?.plate, category?.name, catalogEntry(category?.parentId)?.name);
    });
    rows = matching.filter(job => !filter.status || job.stage === filter.status);
    results.innerHTML = workshopJobs(rows);
    updateJobStageFilters(matching, filter.status);
  } else if (page === 'customers') {
    const recent = visitCutoff(30);
    const inactive = visitCutoff(90);
    rows = data.customers.filter(customer => {
      const visit = customer.lastVisitAt;
      const visitMatch = filter.visit === 'recent' ? visit && visit >= recent :
        filter.visit === 'inactive' ? visit && visit <= inactive : filter.visit !== 'never' || !visit;
      const consentMatch = !filter.consent || customer.smsAllowed === (filter.consent === 'yes');
      return visitMatch && consentMatch && (!filter.tag || customer.tags.includes(filter.tag)) && customerSearch(customer, filter.search);
    });
    if (filter.order === 'recent') rows.sort((a, b) => (b.lastVisitAt ?? '').localeCompare(a.lastVisitAt ?? '') || b.id - a.id);
    if (filter.order === 'name') rows.sort((a, b) => a.name.localeCompare(b.name, 'ko') || b.id - a.id);
    results.innerHTML = table(['고객명', '연락처', '등록 차량', '최근 방문', '주기 문자', '관리'], rows.map(customer => {
      const vehicles = customerVehicles(customer.id);
      const reminder = customer.smsSchedule;
      return [
        `${cell(customer.name, 'customer-detail', customer.id)}<div class="customer-tags">${tagList(customer.tags)}</div>`,
        `${escape(customer.phone || '—')}<span class="cell-note">${customer.smsAllowed ? '문자 수신 동의' : '수신 동의 미등록'}</span>`,
        vehicles.length ? `${escape(vehicles[0].model)}${vehicles.length > 1 ? ` 외 ${vehicles.length - 1}대` : ''}` : '—',
        customer.lastVisitAt ? escape(displayMinute(customer.lastVisitAt)) : '방문 기록 없음',
        `${smsStatus(customer)}${reminder?.enabled ? `<span class="cell-note">${formatSmsTime(reminder.nextAt)}</span>` : ''}`,
        button('상세 보기', 'customer-detail', customer.id, { quiet: true, accessibleName: `${customer.name} 상세 보기` }),
      ];
    }), '조건에 맞는 고객이 없습니다.');
  } else if (page === 'inventory') {
    rows = data.parts.filter(part => (!filter.status || (filter.status === 'low' ? isLow(part) : stockStatus(part) === filter.status)) &&
      (!filter.kind || (filter.kind === '-unassigned-' ? !part.kind : part.kind === filter.kind)) &&
      (!filter.middle || part.category === filter.middle) && (!filter.small || part.subcategory === filter.small) &&
      matches(filter.search, part.name, part.sku, part.kind, part.category, part.subcategory));
    results.innerHTML = table(['부품명', '종류 / 중분류 / 소분류', '현재 재고', '안전 재고', '판매 단가', '상태', '관리'], rows.map(part => [
      cell(part.name, 'part-form', part.id, part.sku), escape(classification(part)),
      `<strong class="amount">${number.format(part.stock)}</strong> ${escape(part.unit)}`,
      `${number.format(part.minimum)} ${escape(part.unit)}`, won(part.price),
      badge(stockStatus(part), stockStates[stockStatus(part)]),
      `<div class="row-actions">${stockAction(part, 'in')}${stockAction(part, 'out')}${button('이력', 'ledger', part.id)}</div>`,
    ]), '조건에 맞는 부품이 없습니다.');
  } else {
    rows = data.customers.filter(customer => (!filter.status || smsState(customer) === filter.status) &&
      customerSearch(customer, filter.search));
    rows.sort((a, b) => Object.keys(smsStates).indexOf(smsState(a)) - Object.keys(smsStates).indexOf(smsState(b)) ||
      (a.smsSchedule?.nextAt ?? '').localeCompare(b.smsSchedule?.nextAt ?? '') || a.name.localeCompare(b.name, 'ko'));
    results.innerHTML = table(['고객', '전송 주기', '상태', '다음 발송', '최근 발송 기록', '관리'], rows.map(customer => {
      const schedule = customer.smsSchedule;
      const last = customer.smsHistory?.[0];
      return [
        cell(customer.name, 'customer-detail', customer.id, customer.phone), schedule ? `${schedule.intervalDays}일마다` : '—',
        smsStatus(customer), schedule?.enabled ? formatSmsTime(schedule.nextAt) : '—',
        last ? `${escape(noticeLabel(last))}<span class="cell-note">${formatSmsTime(last.at)}</span>` : '—',
        `<div class="row-actions">${manualSmsAvailable(customer) ? button('직접 발송 기록', 'sms-manual', customer.id) : ''}
          ${button(schedule ? '문자 설정' : '주기 설정', 'sms-schedule', customer.id)}</div>`,
      ];
    }), '조건에 맞는 고객이 없습니다.');
  }
  document.querySelector('#table-count').textContent = `총 ${number.format(rows.length)}${page === 'inventory' ? '종' : '건'}`;
}

function renderPage() {
  const key = location.hash.slice(1);
  page = Object.hasOwn(pages, key) ? key : 'dashboard';
  renderChrome();
  if (!data) return;
  if (page === 'dashboard') renderDashboard();
  if (page === 'jobs') listPage('정비 작업', '목록에서 상태를 누르면 바로 저장됩니다.', add('정비 접수', 'job-form'),
    '작업명, 고객명, 연락처, 차량번호 검색',
    filterSelect('period-filter', '접수 기간', [['', '전체 기간'], ['today', '오늘 접수']], filters.jobs.period), jobStageFilters());
  if (page === 'customers') listPage('고객 관리', '',
    add('고객 등록', 'customer-form'), '고객명, 연락처, 차량번호, 태그 검색',
    `${filterSelect('tag-filter', '고객 태그', [['', '전체 고객 태그'], ...nameChoices(data.customers.flatMap(customer => customer.tags))], filters.customers.tag)}
    ${filterSelect('visit-filter', '방문 시점', [['', '전체 방문'], ['recent', '최근 30일 방문'], ['inactive', '90일 이상 미방문'], ['never', '방문 기록 없음']], filters.customers.visit)}
    ${filterSelect('consent-filter', '문자 수신 동의', [['', '전체 수신 상태'], ['yes', '수신 동의'], ['no', '동의 미등록']], filters.customers.consent)}
    ${filterSelect('order-filter', '고객 정렬', [['recent', '최근 방문순'], ['new', '최근 등록순'], ['name', '가나다순']], filters.customers.order)}`);
  if (page === 'inventory') listPage('부품 재고', '부품의 입고, 출고, 정비 사용 내역을 확인합니다.', add('부품 등록', 'part-form'), '부품명, 코드, 분류 검색',
    `<div class="inventory-filters" id="inventory-filters">${inventoryFilters()}</div>
    ${filterSelect('status-filter', '재고 상태', [['', '전체 재고'], ['low', '부족 · 품절'], ['critical', '품절'], ['available', '정상']], filters.inventory.status)}`);
  if (page === 'reminders') listPage('주기 문자', data.phoneSms?.enabled ?
    '지정 발송폰으로 고객별 주기에 맞춰 발송합니다. 밀린 문자는 매장폰 문자 메뉴에서 확인할 수 있습니다.' :
    data.phoneSms?.exclusive ? '지정 발송폰에서 운영을 시작하면 주기 문자를 처리합니다.' : data.smsReady ?
    '앱이 실행 중일 때 고객별 설정 주기에 맞춰 자동 발송합니다.' : data.demo ?
    '연습 장부입니다. 주기와 문자 텍스트를 설정해 볼 수 있습니다.' :
    '자동 발송에는 문자 서비스 연결이 필요합니다. 예정일이 된 문자는 직접 보낸 뒤 기록할 수 있습니다.',
    button('새로고침', 'refresh-sms'), '고객명, 연락처, 차량번호, 태그 검색', filterSelect('status-filter', '주기 문자 상태',
      [['', '전체 문자 상태'], ...Object.entries(smsStates).map(([key, [label]]) => [key, label])], filters.reminders.status));
  if (page === 'phone') content.innerHTML = `${heading('매장폰 문자', '')}
    <section class="panel settings-panel phone-panel"><div id="phone-sms-settings">${phoneSettings(data.phoneSms)}</div></section>`;
  if (page === 'settings') content.innerHTML = `${heading('백업 · 설정', '')}<section class="panel settings-panel"><h2>장부 백업</h2>
    <p>${data.demo ? '현재 연습용 장부입니다. ' : ''}고객 정보, 재고, 정비, 방문, 교체 기준과 문자 이력을 SQLite 파일 한 개로 내려받습니다.</p>
    <a class="button primary" href="/api/backup" download>${icon('download')}백업 다운로드</a></section>
    <section class="panel settings-panel"><h2>문자 발송</h2>
    <a class="button" href="#phone">매장폰 연결 관리</a>
    ${data.phoneSms?.enabled ? '' : `<p>${data.demo ? '연습용 장부에서는 문구와 발송 기록을 시험할 수 있습니다.' :
    data.phoneSms?.exclusive ? '매장폰 페어링에서 지정 발송폰의 문자 운영을 시작할 수 있습니다.' : data.smsReady ?
    'SOLAPI 설정이 입력되어 있습니다. 앱이 실행 중일 때 발송합니다. 수신 상태는 제공사 발송 이력에서 확인할 수 있습니다.' :
    '문자 서비스 설정 전에는 문구를 복사해 휴대전화로 보내고, 발송한 뒤 장부에 기록할 수 있습니다.'}</p>`}</section>`;
}

const phoneStates = { queued: '발송 대기', review: '승인 대기', approved: '승인됨', sending: '휴대폰 발송 중',
  sent: '휴대폰 발송 확인', failed: '실패', unknown: '결과 확인 필요', skipped: '건너뜀' };
const phoneHealth = { ready: '발송 대기 중', offline: '연결 끊김', sim: '문자 유심 확인 필요',
  permission: '문자 권한 확인 필요', stopped: '폰에서 일시 중지' };
const phoneKind = row => row.kind === 'job' ? jobSmsLabels[row.event] : row.kind === 'test' ? '연결 테스트' :
  row.kind === 'manual' ? '사장 요청 문자' : '주기 문자';

// 이 목록에서 관리자는 끊긴 동안 밀린 문자만 건별로 승인한다. 승인 버튼 옆에
// 번호와 문구를 올려 실제 대상과 내용을 확인한 뒤 결정할 수 있게 한다.
function phoneSettings(phone) {
  if (!phone) return '<h2>매장폰 문자</h2><p>PC에서 매장폰 페어링을 실행해 기기를 등록하세요.</p>';
  // 장부에서 이 메뉴를 찾아온 직원도 같은 독립 화면에서 기기를 관리한다.
  const pairing = '<a class="button" href="/pair-phone" target="_blank" rel="noopener">매장폰 페어링</a>';
  return `<h2>매장폰 문자</h2><div class="detail-lines">
    <div>${phone.enabled ? '문자 운영 중' : '문자 운영 전'} · ${phone.configured ? escape(phone.origin) : '연결 주소 설정 필요'}</div>
    ${phone.phone ? `<div>지정 발송폰 ${escape(phone.phone)} · ${phone.senderPaused ? '새 문자 배정 중지' : phoneHealth[phone.health]}<span id="phone-last-seen">${phone.lastSeen ? ` · 마지막 응답 ${formatSmsTime(phone.lastSeen)}` : ''}</span></div>` : ''}
    </div><div class="action-group top-gap">${pairing} ${button('상태 새로고침', 'phone-refresh')}</div>
    ${phone.queue.length ? `<h3>문자 대기열</h3>${table(['수신자 · 알림', '예정 · 상태', '문자 내용', '처리'], phone.queue.map(row => [
      `${escape(row.name || row.number)}<span class="cell-note">${phoneKind(row)} · ${escape(row.number)}</span>`,
      `${formatSmsTime(row.dueAt)}<span class="cell-note">${phoneStates[row.state]}</span>`,
      `<span class="sms-history-text">${escape(row.message)}</span>`,
      row.state === 'review' ? `<div class="row-actions">${button('발송 승인', 'phone-approve', row.id, { primary: true })}
        ${button('건너뛰기', 'phone-skip', row.id)}</div>` : '—',
    ]))}` : ''}
    ${phone.recent.length ? `<h3>최근 매장폰 발송 기록</h3>${table(['수신자 · 알림', '결과', '처리 시각'], phone.recent.map(row => [
      `${escape(row.name || row.number)}<span class="cell-note">${phoneKind(row)} · ${escape(row.number)}</span>`,
      phoneStates[row.state], formatSmsTime(row.updatedAt),
    ]))}` : ''}`;
}

async function refreshPhoneSettings() {
  const panel = document.querySelector('#phone-sms-settings');
  if (!panel || saving || dialog.open) return;
  try {
    const phone = await request('/api/phone-sms');
    if (saving || dialog.open || !panel.isConnected) return;
    const previous = data.phoneSms;
    data.phoneSms = phone;
    if (phone?.enabled) data.smsReady = true;
    if (JSON.stringify({ ...previous, lastSeen: null }) !== JSON.stringify({ ...phone, lastSeen: null })) {
      // 연결 확인 응답은 자주 온다. 번호나 상태가 바뀐 경우만 목록을 다시 그려
      // 키보드로 검토 중인 버튼의 초점이 매번 사라지지 않게 한다.
      const focused = panel.contains(document.activeElement) ? document.activeElement.dataset : null;
      panel.innerHTML = phoneSettings(phone);
      if (focused) [...panel.querySelectorAll('button[data-action]')].find(control =>
        control.dataset.action === focused.action && control.dataset.id === focused.id)?.focus();
    } else {
      const time = panel.querySelector('#phone-last-seen');
      if (time) time.textContent = phone.lastSeen ? ` · 마지막 응답 ${formatSmsTime(phone.lastSeen)}` : '';
    }
  } catch {
    // 화면에 보이는 마지막 상태는 유지한다. 사용자가 새로고침하면 오류를 표시한다.
  }
}

async function phoneAction(action, body = {}) {
  saving = true;
  try {
    const result = action === 'refresh' ? await request('/api/phone-sms') : await request('/api/phone-sms/' + action, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    data.phoneSms = result;
    if (result?.enabled) data.smsReady = true;
    renderPage();
  } catch (error) {
    announce(error.message);
  } finally {
    saving = false;
  }
}

function input(label, name, value, attributes = '', full = false) {
  return `<label class="field${full ? ' full' : ''}">${label}<input name="${name}" value="${escape(value)}" ${attributes}></label>`;
}
function area(label, name, value, max) {
  return `<label class="field full">${label}<textarea name="${name}" rows="3" maxlength="${max}">${escape(value)}</textarea></label>`;
}
function select(label, name, options, selected, full = false) {
  return `<label class="field${full ? ' full' : ''}">${label}<select name="${name}" required>${selectOptions(options, selected)}</select></label>`;
}
const checkbox = (label, name, checked = false, required = false) =>
  `<label class="checkbox full"><input type="checkbox" name="${name}"${checked ? ' checked' : ''}${required ? ' required' : ''}> <span>${label}</span></label>`;
const suggestions = (id, values) => `<datalist id="${id}">${selectOptions(nameChoices(values))}</datalist>`;

const catalogLabels = { jobs: ['중분류', '소분류'], parts: ['오토바이 종류', '중분류', '소분류'] };
const catalogControl = (form, level) => form.elements[`catalog${level}`];
const catalogOptions = (scope, level, parentId, selected) => selectOptions([
  ['', `${catalogLabels[scope][level - 1]} 선택`],
  ...(level === 1 || parentId ? catalogChildren(scope, parentId).map(row => [row.id, row.name]) : []),
], selected);

// 같은 분류 선택기를 정비·부품 등록에서 사용한다. 새 이름만 먼저 저장하므로
// 화면에서 추가하던 접수를 취소해도 다음 접수에서 그 이름을 다시 고를 수 있다.
function catalogPicker(scope, selected, required) {
  const labels = catalogLabels[scope];
  return `<fieldset class="catalog-picker full" data-catalog-scope="${scope}">
    <legend>${scope === 'jobs' ? '작업 분류' : '부품 분류'}</legend>
    <div class="catalog-columns${scope === 'parts' ? ' three' : ''}">${labels.map((label, index) => {
      const level = index + 1;
      const parentId = selected[index - 1] || null;
      const disabled = index > 0 && !parentId ? ' disabled' : '';
      return `<div class="catalog-column"><label class="field">${label}<select name="catalog${level}" data-catalog-level="${level}"${required ? ' required' : ''}${disabled}>
        ${catalogOptions(scope, level, parentId, selected[index])}</select></label>
        <button type="button" class="button quiet catalog-add" data-action="catalog-open" data-id="${level}" aria-label="${label} 추가"${disabled}>${icon('plus')}추가</button></div>`;
    }).join('')}</div>
    <div class="catalog-editor" hidden>
      <label class="field" for="catalog-new-name" id="catalog-editor-label"></label>
      <div class="catalog-editor-row"><input id="catalog-new-name" maxlength="40">
        ${button('목록에 저장', 'catalog-save', '', { primary: true })}
        ${button('취소', 'catalog-close', '', { quiet: true })}</div>
    </div>
    <p class="form-hint catalog-status" role="status" hidden></p>
  </fieldset>`;
}

function setJobTitleHint(form) {
  const title = form.elements.title;
  if (!title) return;
  const small = catalogEntry(catalogControl(form, 2)?.value);
  title.placeholder = small?.name || '예시 엔진오일 교환';
}

// 상위 항목을 바꾸면 하위 선택만 초기화한다. 차량, 메모, 이미 담은 사용 부품은
// 같은 폼에 그대로 있어 분류 한 글자를 추가하려고 처음부터 쓰지 않아도 된다.
function updateCatalogChildren(form, scope, changedLevel) {
  for (let level = changedLevel + 1; level <= catalogLabels[scope].length; level++) {
    const choice = catalogControl(form, level);
    const parentId = Number(catalogControl(form, level - 1).value) || null;
    choice.innerHTML = catalogOptions(scope, level, parentId, null);
    choice.disabled = !parentId;
    if (scope === 'jobs' && level === 2) choice.required = Boolean(parentId);
    form.querySelector(`[data-action="catalog-open"][data-id="${level}"]`).disabled = !parentId;
  }
  if (scope === 'jobs') setJobTitleHint(form);
}

function openCatalogEditor(form, level) {
  const picker = form.querySelector('[data-catalog-scope]');
  const editor = picker.querySelector('.catalog-editor');
  const name = editor.querySelector('input');
  editor.dataset.level = String(level);
  editor.hidden = false;
  editor.querySelector('label').textContent = `새 ${catalogLabels[picker.dataset.catalogScope][level - 1]} 이름`;
  name.value = '';
  picker.querySelector('.catalog-status').hidden = true;
  name.focus();
}

async function addCatalogEntry(form) {
  const picker = form.querySelector('[data-catalog-scope]');
  const editor = picker.querySelector('.catalog-editor');
  const feedback = picker.querySelector('.catalog-status');
  const input = editor.querySelector('input');
  const scope = picker.dataset.catalogScope;
  const level = Number(editor.dataset.level);
  const parentId = level === 1 ? null : Number(catalogControl(form, level - 1).value) || null;
  const name = input.value.trim();
  feedback.hidden = false;
  if (!name || (level > 1 && !parentId)) {
    feedback.textContent = name ? '상위 분류를 먼저 선택해 주세요.' : '추가할 분류 이름을 입력해 주세요.';
    input.focus();
    return;
  }
  saving = true;
  picker.disabled = true;
  try {
    const entry = await request('/api/catalog', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scope, parentId, name }),
    });
    picker.disabled = false;
    if (!catalogEntry(entry.id)) data.catalog.push(entry);
    const select = catalogControl(form, level);
    select.innerHTML = catalogOptions(scope, level, parentId, entry.id);
    updateCatalogChildren(form, scope, level);
    editor.hidden = true;
    const next = catalogControl(form, level + 1);
    if (next && !catalogChildren(scope, entry.id).length) openCatalogEditor(form, level + 1);
    else (next || select).focus();
    feedback.hidden = false;
    feedback.textContent = `${entry.name} 항목이 목록에 저장됐습니다.`;
  } catch (error) {
    feedback.textContent = error.message;
    picker.disabled = false;
    input.focus();
  } finally {
    picker.disabled = false;
    saving = false;
  }
}

// 상세 화면에서 입력 화면을 열 때 같은 대화상자를 재사용한다. 오류가 생겨도 작성한 입력은 남긴다.
function showDialog(title, body, formType = null, options = {}) {
  modal = { type: formType, ...options };
  const direction = options.stockDirection;
  const tone = direction ? ' stock-' + direction : '';
  const closeLabel = options.intake ? '접수로 돌아가기' : '닫기';
  const header = `<div class="dialog-header${tone}"><h2 id="dialog-title">${direction ? icon(stockDirections[direction].icon) : ''}${escape(title)}</h2>
    <button type="button" class="icon-button" data-action="close" aria-label="${closeLabel}">${icon('close')}</button></div>`;
  if (formType) {
    dialog.innerHTML = `${header}<form class="dialog-shell" id="record-form"><div class="dialog-content">
      <div class="form-grid">${body}</div><p class="form-error" role="alert" hidden></p></div>
      <div class="dialog-footer">${button(closeLabel, 'close')}
        <button type="submit" class="button${direction ? tone + ' stock-submit' : ' primary'}">${options.saveLabel || '저장'}</button>${options.nextButton || ''}</div></form>`;
  } else {
    dialog.innerHTML = `${header}<div class="dialog-shell"><div class="dialog-content">${body}</div></div>`;
  }
  if (!dialog.open) dialog.showModal();
  const focus = dialog.querySelector('input:not([type="hidden"]), select, [data-action="close"]');
  (dialog.querySelector('input:not([type="hidden"]), select') || focus)?.focus();
}

function customerForm(id, intake = null) {
  const customer = find('customers', id);
  showDialog(customer ? '고객 정보 수정' : intake ? '신규 고객 추가' : '고객 등록', `
    ${input('고객명', 'name', customer?.name, 'required maxlength="60"')}
    ${input('연락처', 'phone', customer?.phone, 'type="tel" maxlength="40" placeholder="010-0000-0000"')}
    ${input('고객 태그', 'tags', customer?.tags.join(', '), 'maxlength="320" placeholder="단골, 출퇴근, 배달처럼 쉼표로 구분"', true)}
    ${checkbox('이 번호로 정비소의 주기 문자를 받는 데 고객이 동의했습니다.', 'smsAllowed', customer?.smsAllowed)}
    ${Array.isArray(data.jobSms) ? checkbox('이 번호로 정비 시작·완료 문자를 받는 데 고객이 동의했습니다.', 'jobSmsAllowed', customer?.jobSmsAllowed) : ''}
    ${area('고객 메모', 'note', customer?.note, 1000)}`, 'customers',
  { id, intake, saveLabel: intake ? '저장 후 차량 등록' : '저장' });
}

function customerDetail(id) {
  const customer = find('customers', id);
  if (!customer) return;
  const vehicles = customerVehicles(id);
  const vehicleIds = new Set(vehicles.map(vehicle => vehicle.id));
  const jobs = data.jobs.filter(job => vehicleIds.has(job.vehicleId));
  const visits = data.visits.filter(visit => vehicleIds.has(visit.vehicleId));
  const history = customer.smsHistory ?? [];
  const schedule = customer.smsSchedule;
  showDialog(customer.name, `
    <div class="detail-lines"><div><strong>연락처</strong> ${escape(customer.phone || '미등록')}</div>
    <div><strong>주기 문자 수신</strong> ${customer.smsAllowed ? '동의' : '동의 미등록'}
      ${customer.smsAllowed && customer.smsConsentAt ? ` · ${escape(displayMinute(customer.smsConsentAt))}` : ''}</div>
    ${Array.isArray(data.jobSms) ? `<div><strong>정비 상태 알림</strong> ${customer.jobSmsAllowed ? '수신 동의' : '동의 미등록'}</div>` : ''}
    ${customer.tags.length ? `<div>${tagList(customer.tags)}</div>` : ''}${customer.note ? `<div><strong>메모</strong> ${escape(customer.note)}</div>` : ''}
    <div class="action-group">${button('고객 정보 수정', 'customer-form', id)}
      ${vehicles.length === 1 ? button('방문 기록', 'visit-new', vehicles[0].id) : ''}
      ${vehicles.length === 1 ? add('정비 접수', 'vehicle-job', vehicles[0].id) : ''}</div></div>
    <dl class="customer-summary"><div><dt>최근 방문</dt><dd>${customer.lastVisitAt ? escape(displayMinute(customer.lastVisitAt)) : '기록 없음'}</dd></div>
      <div><dt>등록 차량</dt><dd>${vehicles.length}대</dd></div><div><dt>정비 기록</dt><dd>${jobs.length}건</dd></div></dl>
    <div class="detail-section">${panel('등록 차량', table(['모델명', '차량번호', '관리'], vehicles.map(vehicle => [
      cell(vehicle.model, 'vehicle-detail', vehicle.id, vehicle.kind), escape(vehicle.plate || '—'),
      `<div class="row-actions">${button('방문 기록', 'visit-new', vehicle.id)}${button('정비 접수', 'vehicle-job', vehicle.id, { quiet: true })}</div>`,
    ]), '고객에게 연결된 오토바이가 없습니다.'), add('차량 등록', 'vehicle-new', id))}</div>
    <div class="detail-section">${panel('주기 문자', `<div class="customer-message-summary">
      ${smsStatus(customer)} ${schedule ? `<span>${schedule.intervalDays}일마다</span>` : ''}
      ${schedule?.enabled ? `<span>다음 발송 ${formatSmsTime(schedule.nextAt)}</span>` : ''}
      ${manualSmsAvailable(customer) ? button('직접 발송 기록', 'sms-manual', id) : ''}
      ${history[0] ? `<span>최근 기록 ${escape(noticeLabel(history[0]))} · ${formatSmsTime(history[0].at)}</span>` : ''}</div>
      ${history.length ? `<div class="customer-history-link">${button('문자 발송 내역', 'sms-history', id, { quiet: true })}</div>` : ''}`,
      button('문자 설정', 'sms-schedule', id))}</div>
    ${visits.length ? `<div class="detail-section">${panel('최근 방문 기록', table(['방문 시각', '차량', '계기판'], visits.slice(0, 5).map(visit => [
      cell(displayMinute(visit.at), 'visit-edit', visit.id), escape(find('vehicles', visit.vehicleId)?.model), km(visit.odometer),
    ]), '방문 기록이 없습니다.'))}</div>` : ''}
    <div class="detail-section">${panel('정비 이력', jobTable(jobs))}</div>`);
}

function vehicleForm(id, customerId, intake = null) {
  const vehicle = find('vehicles', id);
  const owner = find('customers', customerId ?? vehicle?.customerId);
  showDialog(vehicle ? '차량 정보 수정' : '차량 등록', `
    <p class="form-hint full">고객 ${escape(owner.name)}</p>
    ${input('모델명', 'model', vehicle?.model, 'required maxlength="100" placeholder="예시 Honda PCX 125"', true)}
    ${input('오토바이 종류', 'kind', vehicle?.kind, 'list="vehicle-kinds" maxlength="40" placeholder="예시 스쿠터"', true)}
    ${suggestions('vehicle-kinds', kinds())}
    ${input('차량번호', 'plate', vehicle?.plate, 'maxlength="40"')}
    ${input('연식', 'year', vehicle?.year, 'type="number" min="1900" max="2100"')}
    ${area('차량 메모', 'memo', vehicle?.memo, 1000)}`, 'vehicles',
  { id, customerId: owner.id, intake, saveLabel: intake ? '차량 저장 후 접수 계속' : '저장' });
}

function partForm(id) {
  const part = find('parts', id);
  const current = filters.inventory;
  const kind = part?.kind ?? (page === 'inventory' && current.kind !== '-unassigned-' ? current.kind : '');
  const category = part?.category ?? (page === 'inventory' ? current.middle : '');
  const subcategory = part?.subcategory ?? (page === 'inventory' ? current.small : '');
  const root = namedCatalogEntry('parts', null, kind);
  const middle = root && namedCatalogEntry('parts', root.id, category);
  const small = middle && namedCatalogEntry('parts', middle.id, subcategory);
  const classificationFields = catalogEnabled()
    ? catalogPicker('parts', [root?.id, middle?.id, small?.id], !part)
    : `${input('오토바이 종류', 'kind', kind, 'maxlength="40"')}
      ${input('중분류', 'category', category, 'maxlength="40"')}
      ${input('소분류', 'subcategory', subcategory, 'maxlength="40"')}`;
  showDialog(part ? '부품 정보 수정' : '부품 등록', `
    ${input('부품명', 'name', part?.name, 'required maxlength="100"', true)}
    ${input('부품 코드', 'sku', part?.sku, 'required maxlength="50"')}
    ${input('단위', 'unit', part?.unit ?? '개', 'required maxlength="15"')}
    ${classificationFields}
    ${part && !part.kind && catalogEnabled() && part.category ?
      `<p class="form-hint full">종류 미지정인 기존 중분류 · ${escape(part.category)}</p>` : ''}
    ${input('판매 단가 (원)', 'price', part?.price ?? 0, 'type="number" required min="0" max="100000000"')}
    ${part ? '<p class="form-hint full">수량을 바꾸려면 재고 목록에서 입고 또는 출고를 기록해 주세요.</p>' :
      input('초기 재고', 'stock', 0, 'type="number" required min="0" max="1000000"')}
    <details class="job-extras full"><summary>안전 재고</summary><div class="form-grid">
      ${input('안전 재고', 'minimum', part?.minimum ?? 0, 'type="number" required min="0" max="1000000"')}
    </div></details>`, 'parts', { id });
}

// 버튼을 누른 시점에 방향을 고정한다. 입력창의 수량·사유만 바뀌고
// 사용자가 의도하지 않게 다른 방향의 기록을 저장하는 경로는 없다.
function moveForm(id, direction) {
  const part = find('parts', id);
  if (!part) return;
  const { label, example } = stockDirections[direction];
  showDialog(`부품 ${label}`, `
    <div class="movement-part full"><strong>${escape(part.name)}</strong>
      <span>현재 재고 <strong>${number.format(part.stock)} ${escape(part.unit)}</strong></span></div>
    ${input(`${label} 수량`, 'quantity', 1, 'type="number" required min="1" max="1000000"', true)}
    ${input('비고 (선택)', 'memo', '', `maxlength="250" placeholder="${example}"`, true)}`,
  'move', { id, stockDirection: direction, saveLabel: `${label} 저장` });
}

async function showLedger(id) {
  const part = find('parts', id);
  if (!part) return;
  showDialog('재고 변동 이력', '<p class="loading">재고 변동 이력을 불러오는 중입니다.</p>', null, { ledgerId: id });
  try {
    const movements = await request(`/api/parts/${id}/movements`);
    if (!dialog.open || modal?.ledgerId !== id) return;
    const history = table(['기록 시각', '비고', '입고 · 출고', '잔량'], movements.map(item => {
      const time = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Seoul' })
        .format(new Date(item.date.replace(' ', 'T') + 'Z'));
      return [escape(time), item.jobId ? cell(item.memo, 'job-form', item.jobId) : escape(item.memo || '—'),
        stockMarker(item.delta > 0 ? 'in' : 'out', Math.abs(item.delta)), number.format(item.balance)];
    }), '아직 입출고 기록이 없습니다.');
    showDialog('재고 변동 이력', `<div class="movement-part"><strong>${escape(part.name)}</strong>
        <div class="action-group">${stockAction(part, 'in')}${stockAction(part, 'out')}</div></div>
      <div class="detail-section"><div class="panel">${history}</div></div>`);
  } catch (error) {
    if (dialog.open && modal?.ledgerId === id) showDialog('재고 변동 이력', `<p>${escape(error.message)}</p>`);
  }
}

function usagePartOptions(parts, selected) {
  const current = find('parts', Number(selected));
  const available = current && !parts.includes(current) ? [current, ...parts] : parts;
  return [['', '부품 선택'], ...available.map(part => [part.id, `${part.name} · 재고 ${part.stock} ${part.unit}`])];
}

function usageRow(item = {}, parts = data.parts) {
  return `<div class="item-row">${select('부품', 'partId', usagePartOptions(parts, item.partId), item.partId)}
    ${input('수량', 'usedQuantity', item.quantity ?? 1, 'type="number" required min="1" max="1000000"')}
    <button type="button" class="icon-button" data-action="remove-item" aria-label="사용 부품 제거">${icon('close')}</button></div>`;
}

function jobPartsFrom(form, source) {
  if (source !== 'shop') return [];
  return [...form.querySelectorAll('.item-row')].map(row => ({
    partId: Number(row.querySelector('[name="partId"]').value),
    quantity: Number(row.querySelector('[name="usedQuantity"]').value),
  }));
}

const usageLevels = [['usedKind', '종류', 'kind'], ['usedMiddle', '중분류', 'category'], ['usedSmall', '소분류', 'subcategory']];

function usageFilterFields() {
  return `<div class="catalog-columns three usage-filters">${usageLevels.map(([name, label, key]) =>
    `<label class="field">${label}<select name="${name}" data-usage-filter>${selectOptions([['', '전체'],
      ...nameChoices(data.parts.map(part => part[key]))])}</select></label>`).join('')}</div>`;
}

// 사용 부품 필터 바깥에 있는 항목도 이미 골라 담았다면 선택 칸에 남겨 둔다.
// 작업 중 필터를 바꿨다는 이유만으로 사용 수량이나 재고 차감이 사라지면 안 된다.
function filterUsageParts(form, changed = '') {
  let parts = data.parts;
  let reset = false;
  for (const [name, , key] of usageLevels) {
    const choice = form.elements[name];
    if (!choice) continue;
    const current = reset ? '' : choice.value;
    if (changed && name !== changed) {
      choice.innerHTML = selectOptions([['', '전체'], ...nameChoices(parts.map(part => part[key]))], current);
    }
    if (current) parts = parts.filter(part => part[key] === current);
    if (name === changed) reset = true;
  }
  return parts;
}

function updateUsageFilter(form, changed) {
  const parts = filterUsageParts(form, changed);
  for (const choice of form.querySelectorAll('.item-row select')) {
    choice.innerHTML = selectOptions(usagePartOptions(parts, choice.value), choice.value);
  }
  form.querySelector('[data-action="add-item"]').disabled = !parts.length;
}

function chooseJobParts(job) {
  const items = job ? itemsOf(job.id) : [];
  const applying = job && ['working', 'done'].includes(job.stage);
  const hint = applying ? '저장하면 변경한 수량만 재고에 반영합니다.' : '정비 시작 시 선택한 수량을 출고합니다.';
  return `<fieldset class="job-stock-fields full" data-job-parts hidden disabled>
    <legend>매장 재고 부품</legend>
    ${data.parts.length ? `<div class="section-label"><p class="form-hint">${hint}</p>
        ${button('부품 추가', 'add-item', '', { glyph: 'plus' })}</div>${usageFilterFields()}` :
      '<p class="form-hint">재고 목록에 등록한 부품이 없습니다.</p>'}
    <div class="items" id="items">${items.map(item => usageRow(item)).join('')}</div>
  </fieldset>`;
}

// 다른 출처를 고르면 매장 재고 칸 전체를 비활성화한다. 잠깐 선택을 바꾼 뒤
// 다시 매장 재고를 골랐을 때 이미 입력한 부품·수량은 남아 있게 둔다.
function syncJobParts(form, addFirst = false) {
  const fieldset = form.querySelector('[data-job-parts]');
  if (!fieldset) return;
  const shop = form.elements.stockSource.value === 'shop';
  fieldset.hidden = fieldset.disabled = !shop;
  const items = fieldset.querySelector('#items');
  if (shop && addFirst && data.parts.length && !items.childElementCount) {
    items.insertAdjacentHTML('beforeend', usageRow());
  }
}

function jobStartForm(job) {
  const vehicle = jobVehicle(job);
  const customer = jobCustomer(job);
  showDialog('정비 시작 확인', `
    <div class="job-start-summary full"><strong>${escape(job.title)}</strong>
      <span>${escape([customer?.name, vehicle?.model, vehicle?.plate].filter(Boolean).join(' · '))}</span></div>
    <fieldset class="job-source-options full">
      <legend>부품 출처</legend>
      ${Object.entries(jobStockSources).map(([source, [label, hint]]) => {
        const disabled = source === 'shop' && !data.parts.length;
        return `<label class="job-source-option"><input type="radio" name="stockSource" value="${source}" required
          ${disabled ? 'disabled' : job.stockSource === source ? 'checked' : ''}>
          <span><strong>${label}</strong><small>${disabled ? '등록된 매장 부품이 없습니다.' : hint}</small></span></label>`;
      }).join('')}
    </fieldset>
    ${chooseJobParts(job)}
    ${job.stockApplied ? '<p class="form-hint full">이 작업에서 이미 기록한 출고는 중복 차감 없이 새 입력과의 차이만 반영합니다.</p>' : ''}
    ${area('비고 (선택)', 'note', job.note, 2000)}`,
  'jobStart', { id: job.id, revision: job.revision, saveLabel: '정비 실행' });
  syncJobParts(dialog.querySelector('form'), true);
}

function jobResetForm(job) {
  showDialog('접수로 되돌리기', `
    <p class="full">${escape(job.title)}의 작업 상태를 접수로 돌리고 시작·완료 시각을 비웁니다.</p>
    ${job.stockApplied ? '<p class="form-hint full">이 작업에서 차감한 부품 수량도 매장 재고로 반환합니다.</p>' : ''}`,
  'jobReset', { id: job.id, revision: job.revision, saveLabel: '접수로 되돌리기' });
}

function intakeVehicleOptions() {
  return [['', data.vehicles.length ? '차량 선택' : '등록 차량 없음'], ...data.vehicles.map(vehicle => [
    vehicle.id, `${find('customers', vehicle.customerId)?.name} · ${vehicle.model}${vehicle.plate ? ' · ' + vehicle.plate : ''}`,
  ])];
}

// 작성 중인 접수 폼은 입력값을 다시 조립하지 않고 그대로 보관한다. 고객·차량 등록
// 중 뒤로 돌아와도 선택한 부품 수량, 펼쳐 둔 상세 입력, 메모까지 살아 있어야 한다.
function addCustomerFromIntake() {
  if (modal?.type !== 'jobs' || modal.id) return;
  const intake = {
    nodes: [...dialog.childNodes],
    modal,
    scroll: dialog.querySelector('.dialog-content').scrollTop,
  };
  customerForm(null, intake);
}

function resumeIntake(intake, vehicleId) {
  dialog.replaceChildren(...intake.nodes);
  modal = intake.modal;
  const picker = dialog.querySelector('[name="vehicleId"]');
  picker.innerHTML = selectOptions(intakeVehicleOptions(), vehicleId ?? picker.value);
  dialog.querySelector('.dialog-content').scrollTop = intake.scroll;
  picker.focus({ preventScroll: true });
}

function jobForm(id, vehicleId) {
  const job = find('jobs', id);
  if (!jobWorkflowEnabled()) {
    showDialog('정비 데스크 업데이트', '<p>실행 중인 정비 데스크를 새 버전으로 다시 열면 정비를 등록하거나 수정할 수 있습니다.</p>');
    return;
  }
  const small = catalogEntry(job?.catalogId);
  const customTitle = job?.title === small?.name ? '' : job?.title;
  const statusOptions = job && Object.entries(stages).filter(([stage]) =>
    stage === job.stage || (job.stage === 'cancelled' ? stage === 'received' : stage === 'cancelled'));
  const isInWork = ['working', 'done'].includes(job?.stage);
  const emptySource = isInWork ? '기존 기록 · 출처 미기록' : '시작할 때 확인';
  const nextSteps = {
    received: ['start', '저장 후 정비 시작'],
    working: ['complete', '저장 후 정비 완료'],
    done: ['plan', '저장 후 교체 기준 연결'],
  };
  const next = nextSteps[job?.stage];
  showDialog(job ? '정비 기록 수정' : '정비 접수', `
    <div class="intake-vehicle full">
      ${select('고객 · 오토바이', 'vehicleId', intakeVehicleOptions(), job?.vehicleId ?? vehicleId)}
      ${job ? '' : button('신규 고객 추가', 'intake-customer', '', { glyph: 'plus' })}
    </div>
    ${!data.vehicles.length && data.customers.length ?
      `<div class="full">${button('기존 고객 목록 열기', 'open-customers', '', { quiet: true })}</div>` : ''}
    ${catalogEnabled() ? catalogPicker('jobs', [small?.parentId, small?.id], !job || Boolean(small)) : ''}
    ${(!catalogEnabled() || (job && !small)) ?
      input(job ? '기존 작업명' : '작업명', 'title', job?.title, 'required maxlength="120" placeholder="예시 엔진오일 교환"', true) : ''}
    ${input('주행거리 (km)', 'odometer', job?.odometer, 'type="number" min="0" max="9999999"')}
    ${job ? select('상태', 'stage', statusOptions, job.stage) : '<input type="hidden" name="stage" value="received">'}
    ${job ? `<div class="full">${jobTimes(job)}</div>` : ''}
    <details class="job-extras full"><summary>상세 입력 · 공임, 메모, 사용 부품</summary><div class="form-grid">
      ${input('접수일', 'date', job?.date ?? today(), 'type="date" required')}
      ${input('접수 시각', 'arrivalTime', job ? job.arrivalTime : kstMinute().slice(11), 'type="time"')}
      ${input('공임 (원)', 'labor', job?.labor ?? 0, 'type="number" required min="0" max="100000000"')}
      ${catalogEnabled() && (!job || small) ?
        input('작업명 수정 (선택)', 'title', customTitle, 'maxlength="120" placeholder="소분류 이름을 사용합니다"', true) : ''}
      ${area('비고 (선택)', 'note', job?.note, 2000)}
      <label class="field full">부품 출처<select name="stockSource">${selectOptions([
        ...(!isInWork || !job.stockSource ? [['', emptySource]] : []),
        ...Object.entries(jobStockSources).map(([key, [label]]) => [key, label]),
      ], job?.stockSource)}</select></label>
      ${chooseJobParts(job)}
      <div class="job-total full"><span>공임 + 부품</span><strong id="job-total"></strong></div>
    </div></details>`,
  'jobs', { id, revision: job?.revision, saveLabel: job ? '정비 기록 저장' : '접수 저장',
    nextButton: next ? `<button type="submit" class="button" data-next="${next[0]}">${next[1]}</button>` : '' });
  setJobTitleHint(dialog.querySelector('form'));
  syncJobParts(dialog.querySelector('form'));
  updateTotal();
}

function updateTotal() {
  if (modal?.type !== 'jobs') return;
  const form = dialog.querySelector('form');
  const job = find('jobs', modal.id);
  const jobItems = new Map(job?.stockApplied || job?.stage === 'cancelled' ? itemsOf(modal.id).map(item => [item.partId, item.price]) : []);
  const rows = form.elements.stockSource.value === 'shop' ? [...form.querySelectorAll('.item-row')] : [];
  const total = rows.reduce((sum, row) => {
    const partId = Number(row.querySelector('[name="partId"]').value);
    const quantity = Number(row.querySelector('[name="usedQuantity"]').value);
    return sum + quantity * (jobItems.get(partId) ?? find('parts', partId)?.price ?? 0);
  }, Number(form.elements.labor.value));
  form.querySelector('#job-total').textContent = form.elements.stage.value === 'cancelled' ? '취소' : won(total);
  const next = form.querySelector('[data-next]');
  if (next) next.hidden = form.elements.stage.value !== job.stage;
}

function vehicleDetail(id) {
  const vehicle = find('vehicles', id);
  const owner = find('customers', vehicle.customerId);
  const visits = data.visits.filter(visit => visit.vehicleId === id).map(visit => ({ ...visit, direct: true }));
  const jobs = data.jobs.filter(job => job.vehicleId === id);
  const { latest, estimated, reason } = vehicle.mileage;
  const readings = [...visits, ...jobs.filter(job => job.odometer != null && job.stage !== 'cancelled')
    .map(job => ({ ...job, at: job.date + (job.arrivalTime ? 'T' + job.arrivalTime : ''), note: job.title }))]
    .sort((a, b) => b.at.localeCompare(a.at));
  const readingsTable = table(['방문 일시', '계기판 실측', '메모'], readings.map(row => [
    cell(displayMinute(row.at), row.direct ? 'visit-edit' : 'job-form', row.id, row.direct ? '방문 기록' : '정비 접수'),
    km(row.odometer), escape(row.note || '—'),
  ]), '기록한 계기판 주행거리가 없습니다.');
  showDialog(vehicle.model, `
    <div class="detail-lines"><div>${escape([owner.name, vehicle.kind, vehicle.plate, vehicle.year].filter(Boolean).join(' · '))}</div>
    <div>계기판 실측 <strong>${km(latest?.odometer)}</strong> · 오늘 예상 <strong>${km(estimated)}</strong></div>
    ${estimated == null ? `<div class="form-hint">${escape(kmReasons[reason] || '')}</div>` : ''}
    ${vehicle.memo ? `<div>${escape(vehicle.memo)}</div>` : ''}<div class="action-group">
    ${button('고객 상세', 'customer-detail', owner.id)}${button('차량 정보 수정', 'vehicle-edit', id)}${button('정비 접수', 'vehicle-job', id)}</div></div>
    <div class="detail-section">${panel('방문 · 계기판 기록', readingsTable, add('방문 기록', 'visit-new', id))}</div>
    <div class="detail-section">${panel('교체 기준', planTable(data.plans.filter(plan => plan.vehicleId === id)), add('기준 추가', 'plan-new', id))}</div>
    <div class="detail-section">${panel('정비 이력', jobTable(jobs))}</div>`);
}

function visitForm(id, vehicleId) {
  const visit = find('visits', id);
  const vehicle = find('vehicles', visit?.vehicleId ?? vehicleId);
  showDialog(visit ? '방문 기록 수정' : '방문 기록', `
    <p class="form-hint full">${escape(vehicle.model)} · 한국 표준시</p>
    ${input('방문 일시', 'at', visit?.at ?? kstMinute(), 'type="datetime-local" required')}
    ${input('계기판 실측 (km)', 'odometer', visit?.odometer, 'type="number" required min="0" max="9999999"')}
    ${area('방문 메모', 'note', visit?.note, 1000)}`, 'visits', { id, vehicleId: vehicle.id });
}

const kmReasons = {
  'no-record': '계기판 기록 없음', 'need-history': '하루 이상 간격의 계기판 기록이 더 필요합니다.',
  'old-record': '마지막 계기판 기록이 90일을 넘었습니다.', 'check-record': '계기판 값이나 방문 시각을 확인해 주세요.',
};

function planBasis(plan) {
  const causes = [];
  if (plan.distanceState === plan.status) causes.push(plan.distanceBasis === 'estimated' ? '주행거리 추정' : '계기판 실측');
  if (plan.dateState === plan.status) causes.push('교체 후 경과기간');
  return ['soon', 'due'].includes(plan.status) ? causes.join(' + ') : '';
}

function planTable(plans) {
  return table(['관리 항목', '교체 판정'], plans.map(plan => {
    const state = badge(plan.status, reminderStates[plan.status]);
    const name = cell(plan.label, 'plan-detail', plan.id, [plan.intervalKm && km(plan.intervalKm), plan.intervalDays && `${plan.intervalDays}일`].filter(Boolean).join(' / '));
    const result = `${state}${planBasis(plan) ? `<span class="cell-note">${planBasis(plan)}</span>` : ''}`;
    return [name, result];
  }), '조건에 맞는 교체 기준이 없습니다.');
}

// 완료 정비에서 시작할 땐 관리 항목을 고른다. 같은 교체를 기존 기준에 붙이면
// 새 주기를 시작하고, 다른 부품이면 기준을 하나 더 만들 수 있다.
function planFromJob(id) {
  const job = find('jobs', id);
  const plans = data.plans.filter(plan => plan.vehicleId === job.vehicleId && plan.baselineAt < job.date + 'T' + (job.arrivalTime || '00:00'));
  showDialog('저장된 정비를 교체 기준에 연결', `
    <p class="detail-lines">${escape(job.title)} · ${escape(job.date)}</p>
    ${add('새 관리 항목 만들기', 'plan-job-new', id)}
    ${plans.length ? `<div class="detail-section top-gap">${panel('기존 항목의 새 교체로 기록', table(['관리 항목'], plans.map(plan =>
      [cell(plan.label, 'plan-job-renew', plan.id)]), ''))}</div>` : ''}`, null, { jobId: id });
}

function planForm(id, vehicleId, renew = false, jobId = null) {
  const plan = find('plans', id);
  const vehicle = find('vehicles', plan?.vehicleId ?? vehicleId);
  const jobs = data.jobs.filter(job => job.vehicleId === vehicle.id && job.stage === 'done');
  const chosenJob = jobs.find(job => job.id === (jobId ?? (renew ? null : plan?.baselineJobId)));
  const baseTime = chosenJob ? chosenJob.date + 'T' + (chosenJob.arrivalTime || '00:00') :
    renew ? kstMinute() : plan?.baselineAt ?? kstMinute();
  const baseKm = chosenJob ? chosenJob.odometer : renew ? null : plan?.baselineKm;
  showDialog(renew ? '새 교체 기록' : plan ? '교체 기준 수정' : '교체 기준 추가', `
    <p class="form-hint full">${escape(vehicle.model)} · 교체한 일시 또는 완료 정비와 다음 안내 주기를 입력하세요.</p>
    ${input('관리 항목', 'label', plan?.label ?? chosenJob?.title, 'required maxlength="70" placeholder="엔진오일 교체, 1,000 km 점검"', true)}
    <label class="field full">마지막 교체의 근거<select name="baselineJobId">${selectOptions([['', '직접 입력'],
      ...jobs.map(job => [job.id, `${job.date} · ${job.title} · ${job.odometer == null ? '계기판 미기록' : km(job.odometer)}`])], chosenJob?.id)}</select></label>
    ${input('교체 일시', 'baselineAt', baseTime, 'type="datetime-local" required')}
    ${input('교체 당시 계기판 (km)', 'baselineKm', baseKm, 'type="number" min="0" max="9999999"')}
    ${input('거리 주기 (km)', 'intervalKm', plan ? plan.intervalKm : 1000, 'type="number" min="1" max="9999999"')}
    ${input('기간 주기 (일)', 'intervalDays', plan?.intervalDays, 'type="number" min="1" max="3650"')}
    <p class="form-hint full">둘 중 하나만 입력해도 됩니다. 둘 다 입력하면 먼저 도달하는 기준으로 확인합니다.</p>
    ${checkbox('이 차량의 점검·교체 안내 사용', 'active', plan?.active ?? true)}`,
  'plans', { id, vehicleId: vehicle.id, renew, revision: plan?.revision });
  setPlanSource();
}

function setPlanSource() {
  const form = dialog.querySelector('form');
  const job = find('jobs', Number(form.elements.baselineJobId.value));
  const time = form.elements.baselineAt;
  const odometer = form.elements.baselineKm;
  time.disabled = odometer.disabled = Boolean(job);
  if (job) {
    time.value = job.date + 'T' + (job.arrivalTime || '00:00');
    odometer.value = job.odometer ?? '';
  }
}

function planDetail(id) {
  const plan = find('plans', id);
  const vehicle = find('vehicles', plan.vehicleId);
  const owner = find('customers', vehicle.customerId);
  const { latest, estimated, reason } = plan.evidence;
  const basis = planBasis(plan);
  const notices = table(['기록 시각', '결과', '수신번호'], plan.notices.map(row => [
    escape(displayMinute(kstMinute(Date.parse(row.at.replace(' ', 'T') + 'Z')))), noticeLabel(row),
    cell(row.number, 'legacy-notice-detail', row.id),
  ]), '아직 문자 이력이 없습니다.');
  showDialog(plan.label, `
    <div class="detail-lines">
      <div>${cell(vehicle.model, 'vehicle-detail', vehicle.id)} · ${escape(owner.name)}</div>
      <div>${badge(plan.status, reminderStates[plan.status])} ${basis ? `판정 근거 · ${basis}` : ''}</div>
      <div><strong>마지막 교체:</strong> ${escape(displayMinute(plan.baselineAt))} · ${km(plan.baselineKm)}
        ${plan.baselineJobId ? button('연결된 정비', 'job-form', plan.baselineJobId, { quiet: true }) : ''}</div>
      <div><strong>최근 계기판 실측:</strong> ${km(latest?.odometer)}${latest ? ` · ${escape(displayMinute(latest.at))}` : ''}</div>
      <div><strong>오늘 예상 주행거리:</strong> ${estimated != null ? km(estimated) : escape(kmReasons[reason] || '—')}</div>
      ${plan.target != null ? `<div><strong>거리 기준:</strong> ${km(plan.target)}${plan.remaining != null ?
        ` · ${plan.remaining < 0 ? `${km(-plan.remaining)} 초과` : plan.remaining === 0 ? '기준 도달' : `${km(plan.remaining)} 남음`}` : ''}</div>` : ''}
      ${plan.intervalDays != null ? `<div><strong>기간 기준:</strong> 교체 후 ${plan.intervalDays}일 · ${plan.dateState === 'due' ? '기준 도달' :
        plan.timed === 0 ? '오늘 도달' : `약 ${plan.timed}일 남음`}</div>` : ''}
      ${plan.sourceInvalid ? '<p class="form-hint">연결했던 정비 정보가 변경되었습니다. 정비 기록과 교체 기준을 확인해 주세요.</p>' : ''}
    </div>
    <div class="action-group">${button('기준 수정', 'plan-edit', id)}${button('새 교체 기록', 'plan-renew', id)}</div>
    ${plan.notices.length ? `<div class="detail-section top-gap">${panel('이전 교체 안내 발송 내역', notices)}</div>` : ''}`);
}

const findNotice = id => data.plans.flatMap(plan => plan.notices).find(row => row.id === id);

function legacyNoticeDetail(id) {
  const notice = findNotice(id);
  showDialog('이전 교체 안내 발송 기록', `<div class="detail-lines"><div>${noticeLabel(notice)} · ${escape(notice.number)}</div>
    <p>${escape(notice.message)}</p>
    ${notice.providerId ? `<div>문자 서비스 접수 번호 ${escape(notice.providerId)}</div>` : ''}
    ${notice.providerCode && !notice.providerCode.startsWith('operator-') ? `<div>응답 코드 ${escape(notice.providerCode)}</div>` : ''}
    </div>${button('교체 기준 보기', 'plan-detail', notice.planId)}`);
}

// 고객당 문자 하나와 주기 하나를 설정한다. 시작·정지는 설정과 별도 동작으로
// 두어 문구를 편집하는 것만으로 중지했던 발송이 켜지지 않게 한다.
function smsScheduleForm(id) {
  const customer = find('customers', id);
  if (!customer) return;
  if (data.smsWorkflow !== 1) {
    showDialog('정비 데스크 업데이트', '<p>정비 데스크를 새 버전으로 실행한 뒤 주기 문자를 설정할 수 있습니다.</p>');
    return;
  }
  const schedule = customer.smsSchedule;
  if ((!customer.smsAllowed || !customer.mobile) && !schedule) {
    showDialog('문자 수신 동의 확인', `<p class="detail-lines">010 휴대전화 번호와 고객의 수신 동의를 등록한 뒤 설정할 수 있습니다.</p>
      ${button('고객 정보 수정', 'customer-form', id)}`);
    return;
  }
  showDialog('주기 문자 설정', `
    <p class="form-hint full">${escape(customer.name)} · ${escape(customer.phone || '연락처 미등록')}
      ${schedule ? ` · ${smsStatus(customer)}` : ''}</p>
    ${area('문자 텍스트', 'message', schedule?.message, 660)}
    ${input('전송 주기 (일)', 'intervalDays', schedule?.intervalDays, 'type="number" min="1" max="3650" required')}
    <p class="form-hint full">${schedule?.enabled ? `다음 발송 ${formatSmsTime(schedule.nextAt)}` :
      schedule ? '중지 상태에서 문구와 주기를 수정할 수 있습니다.' : '첫 발송 예정일은 저장한 날부터 입력한 주기만큼 뒤입니다.'}</p>`,
  'smsSchedule', { id, revision: schedule?.revision, nextButton: schedule ?
    button(schedule.enabled ? '발송 중지' : '발송 재개', 'sms-state', id, { quiet: true }) : '' });
  dialog.querySelector('[name="message"]').required = true;
}

function smsStateForm(id) {
  const customer = find('customers', id);
  const schedule = customer?.smsSchedule;
  if (!schedule) return;
  const enabled = !schedule.enabled;
  showDialog(enabled ? '주기 문자 재개' : '주기 문자 중지', `
    <p class="full">${enabled ? `오늘부터 다시 ${schedule.intervalDays}일을 센 뒤 발송합니다.` : '문자 텍스트와 주기는 저장한 채 발송만 중지합니다.'}</p>`,
  'smsState', { id, revision: schedule.revision, enabled, saveLabel: enabled ? '발송 재개' : '발송 중지' });
}

function smsManualForm(id) {
  const customer = find('customers', id);
  if (!customer || !manualSmsAvailable(customer)) return;
  const schedule = customer.smsSchedule;
  showDialog('직접 발송 기록', `
    <p class="form-hint full">받는 사람 <strong>${escape(customer.name)} · ${escape(customer.phone)}</strong></p>
    <label class="field full">문자 텍스트<textarea data-sms-copy rows="4" readonly>${escape(schedule.message)}</textarea></label>
    <div class="full">${button('문구 복사', 'copy-sms')}</div>
    ${checkbox(data.demo ? '연습용 발송 기록을 남깁니다.' : '이 번호로 표시된 문자를 직접 보냈습니다.', 'confirmed', false, true)}`,
  'smsManual', { id, nextAt: schedule.nextAt, revision: schedule.revision, recipient: customer.mobile, saveLabel: '발송 기록 저장' });
}

function smsHistory(id) {
  const customer = find('customers', id);
  if (!customer) return;
  showDialog(`${customer.name} · 최근 문자 기록`, `
    ${table(['발송 시각', '결과', '문자 텍스트'], (customer.smsHistory ?? []).map(row => [
      formatSmsTime(row.at), `${escape(noticeLabel(row))}${row.providerId || row.providerCode ? `<span class="cell-note">${escape(row.providerId ?? row.providerCode)}</span>` : ''}`,
      `<span class="sms-history-text">${escape(row.message)}</span>`,
    ]), '문자 발송 기록이 없습니다.')}
    <div class="action-group top-gap">${button('고객 상세', 'customer-detail', id)}</div>`);
}

// 정비 상태 문자는 실제 작업별로 보여 준다. 연결된 문자 서비스가 없을 때는
// 같은 문구를 복사해 보내고, 직원이 직접 보낸 사실만 해당 작업에 기록한다.
function jobSmsDetail(id) {
  const job = find('jobs', id);
  if (!job) return;
  const customer = jobCustomer(job);
  const records = jobSmsRecords(id);
  showDialog('정비 상태 문자', `
    <div class="detail-lines"><strong>${escape(job.title)}</strong>
      <div>${escape(customer?.name)} · ${customer?.jobSmsAllowed ? '정비 시작·완료 문자 수신 동의' : '정비 상태 문자 동의 미등록'}</div>
      <div>${button('정비 상세', 'job-form', id)}${!customer?.jobSmsAllowed && customer ? ' ' + button('고객 정보 수정', 'customer-form', customer.id) : ''}</div></div>
    ${table(['알림', '상태', '문자 내용'], records.map(row => [
      jobSmsLabels[row.event],
      `${escape(noticeLabel(row))}<span class="cell-note">${formatSmsTime(row.attemptedAt ?? row.queuedAt)}</span>
        ${row.providerId || row.providerCode ? `<span class="cell-note">${escape(row.providerId ?? row.providerCode)}</span>` : ''}`,
      `<span class="sms-history-text">${escape(row.message)}</span>${!data.smsReady && row.state === 'queued' && customer?.jobSmsAllowed ?
        button('문구 복사 · 직접 발송', 'job-sms-manual', row.id) : ''}`,
    ]), '이 작업의 정비 상태 문자 기록이 없습니다.')}`);
}

function jobSmsManualForm(id) {
  const row = (data.jobSms ?? []).find(record => record.id === id && record.state === 'queued');
  if (data.smsReady || !row) return;
  const job = find('jobs', row.jobId);
  const owner = job && jobCustomer(job);
  if (!owner?.jobSmsAllowed || owner.id !== row.customerId || owner.mobile !== row.number || job.vehicleId !== row.vehicleId) {
    announce('고객 정보가 바뀌었습니다. 현재 작업의 수신번호를 다시 확인해 주세요.');
    return;
  }
  showDialog(`${jobSmsLabels[row.event]} 문자 직접 발송`, `
    <p class="form-hint full">받는 사람 <strong>${escape(owner.name)} · ${escape(row.number)}</strong></p>
    <label class="field full">문자 텍스트<textarea data-sms-copy rows="4" readonly>${escape(row.message)}</textarea></label>
    <div class="full">${button('문구 복사', 'copy-sms')}</div>
    ${checkbox(data.demo ? '연습용 발송 기록을 남깁니다.' : '이 번호로 표시된 문자를 직접 보냈습니다.', 'confirmed', false, true)}`,
  'jobSmsManual', { id, recipient: row.number, saveLabel: '발송 기록 저장' });
}

async function openJobSms(id) {
  const requestedFrom = page;
  try {
    await refresh();
    if (page === requestedFrom && !dialog.open) jobSmsDetail(id);
  } catch {
    announce('최신 문자 상태를 불러올 수 없습니다. 장부 연결을 확인해 주세요.');
  }
}

async function copySms() {
  const field = dialog.querySelector('[data-sms-copy]');
  try {
    await navigator.clipboard.writeText(field.value);
    announce('문구를 복사했습니다.');
  } catch {
    field.focus();
    field.select();
    announce('선택한 문구를 Ctrl+C로 복사해 주세요.');
  }
}

function closeDialog() {
  if (!saving && dialog.open) dialog.close();
}

function dismissDialog() {
  if (modal?.intake) resumeIntake(modal.intake);
  else closeDialog();
}

function dashboardFilter(id) {
  if (id === 'low') {
    filters.inventory = { search: '', status: 'low', kind: '', middle: '', small: '' };
    location.hash = 'inventory';
  } else {
    filters.jobs = { search: '', status: id, period: id === 'done' ? 'today' : '' };
    location.hash = 'jobs';
  }
}

function renderJobViews() {
  if (page === 'jobs' || page === 'reminders') renderResults();
  if (page === 'dashboard') renderDashboard();
}

// 상태 버튼도 정비 수정과 같은 저장 경로를 쓴다. 정비 부품 수량과 당시 단가를
// 유지하고, 화면을 연 뒤 다른 창에서 수정된 작업은 revision 검사에서 멈춘다.
async function changeJobStage(id, stage, undoRevision) {
  const job = find('jobs', id);
  if (saving || !job || !workStages.includes(job.stage) || !workStages.includes(stage) || job.stage === stage) return;
  if (!jobWorkflowEnabled()) {
    announce('실행 중인 정비 데스크를 새 버전으로 다시 열어 주세요.');
    return;
  }
  if (undoRevision != null && job.revision !== undoRevision) {
    announce('이후에 수정된 작업입니다. 현재 상태를 확인해 주세요.');
    return;
  }
  if (job.stage === 'received') {
    if (stage === 'working') jobStartForm(job);
    return;
  }
  if (stage === 'received') {
    jobResetForm(job);
    return;
  }
  const originalPage = page;
  const originalStage = job.stage;
  const focusStage = document.activeElement?.dataset.action === 'job-stage' || undoRevision != null;
  const values = { ...job, stage, items: itemsOf(id).map(({ partId, quantity }) => ({ partId, quantity })) };
  const savedRevision = job.revision + 1;
  saving = true;
  pendingJobStage = { id, stage };
  renderJobViews();

  let saved = false;
  let message;
  try {
    await request(`/api/jobs/${id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values),
    });
    saved = true;
    await refresh();
  } catch (error) {
    if (saved) {
      // PUT은 끝났지만 조회가 실패한 경우 재전송하지 않는다. 화면에는 확인된 변경만 반영한다.
      Object.assign(find('jobs', id), { stage, revision: savedRevision });
      message = `${stages[stage]} 상태를 저장했습니다. 다른 기록을 갱신하려면 새로고침해 주세요.`;
    } else {
      message = `상태 변경에 실패했습니다. ${error.message}`;
      await refresh().catch(() => {});
    }
  } finally {
    pendingJobStage = null;
    saving = false;
    renderJobViews();
  }

  if (focusStage && page === originalPage && !dialog.open) {
    const control = content.querySelector(`[data-action="job-stage"][data-id="${id}"][data-stage="${stage}"]`) ||
      content.querySelector(`[data-action="job-form"][data-id="${id}"]`) ||
      content.querySelector('[data-action="job-filter"][aria-pressed="true"]');
    control?.focus({ preventScroll: true });
  }
  if (message) {
    announce(message);
    return;
  }
  const current = find('jobs', id);
  if (current?.stage !== stage || current.revision !== savedRevision) {
    announce('정비 상태를 저장한 뒤 다른 변경이 있었습니다. 최신 상태를 표시했습니다.');
    return;
  }
  const undo = undoRevision == null && stage === 'done' ? () => void changeJobStage(id, originalStage, savedRevision) : undefined;
  announce(undoRevision != null ? '정비 완료를 되돌렸습니다.' : `${stages[stage]}로 바꿨습니다.`, undefined, undo);
}

async function refreshSmsDirectory() {
  try {
    await refresh();
    renderPage();
    announce('주기 문자 목록을 갱신했습니다.');
  } catch {
    announce('장부를 읽지 못했습니다. 실행 창을 확인해 주세요.');
  }
}

// 클릭 처리는 버튼이 생기는 위치에 의존하지 않는다. 같은 작업을 목록과 대시보드에서 열 수 있다.
document.addEventListener('click', event => {
  const target = event.target.closest('[data-action]');
  if (!target || saving || !data) return;
  const id = Number(target.dataset.id);
  switch (target.dataset.action) {
    case 'close': dismissDialog(); break;
    case 'customer-form': customerForm(id); break;
    case 'intake-customer': addCustomerFromIntake(); break;
    case 'customer-detail': customerDetail(id); break;
    case 'vehicle-new': vehicleForm(null, id); break;
    case 'vehicle-edit': vehicleForm(id); break;
    case 'vehicle-detail': vehicleDetail(id); break;
    case 'vehicle-job': jobForm(null, id); break;
    case 'visit-new': visitForm(null, id); break;
    case 'visit-edit': visitForm(id); break;
    case 'job-form': jobForm(id); break;
    case 'job-sms': void openJobSms(id); break;
    case 'job-sms-manual': jobSmsManualForm(id); break;
    case 'job-filter': filters.jobs.status = target.dataset.stage; renderResults(); break;
    case 'job-stage': void changeJobStage(id, target.dataset.stage); break;
    case 'plan-new': planForm(null, id); break;
    case 'plan-detail': planDetail(id); break;
    case 'plan-edit': planForm(id); break;
    case 'plan-renew': planForm(id, null, true); break;
    case 'plan-job-new': planForm(null, find('jobs', id).vehicleId, false, id); break;
    case 'plan-job-renew': planForm(id, null, true, modal.jobId); break;
    case 'legacy-notice-detail': legacyNoticeDetail(id); break;
    case 'sms-schedule': smsScheduleForm(id); break;
    case 'sms-state': smsStateForm(id); break;
    case 'sms-manual': smsManualForm(id); break;
    case 'sms-history': smsHistory(id); break;
    case 'copy-sms': void copySms(); break;
    case 'refresh-sms': void refreshSmsDirectory(); break;
    case 'phone-refresh': void phoneAction('refresh'); break;
    case 'phone-approve': void phoneAction('approve', { id: target.dataset.id }); break;
    case 'phone-skip': void phoneAction('skip', { id: target.dataset.id }); break;
    case 'part-form': partForm(id); break;
    case 'move-in': moveForm(id, 'in'); break;
    case 'move-out': moveForm(id, 'out'); break;
    case 'ledger': void showLedger(id); break;
    case 'catalog-open': openCatalogEditor(target.form, id); break;
    case 'catalog-close': {
      const editor = target.closest('.catalog-editor');
      editor.hidden = true;
      target.form.querySelector(`[data-action="catalog-open"][data-id="${editor.dataset.level}"]`).focus();
      break;
    }
    case 'catalog-save': void addCatalogEntry(target.form); break;
    case 'dashboard-filter': dashboardFilter(target.dataset.id); break;
    case 'open-customers': closeDialog(); location.hash = 'customers'; break;
    case 'add-item': {
      const items = dialog.querySelector('#items');
      if (items.childElementCount >= 40) return;
      items.insertAdjacentHTML('beforeend', usageRow({}, filterUsageParts(target.form)));
      items.lastElementChild.querySelector('select').focus();
      updateTotal();
      break;
    }
    case 'remove-item': target.closest('.item-row').remove(); updateTotal(); break;
  }
});

content.addEventListener('input', event => {
  if (event.target.id === 'search') {
    filters[page].search = event.target.value;
    renderResults();
  }
});
content.addEventListener('change', event => {
  const key = { 'status-filter': 'status', 'period-filter': 'period', 'tag-filter': 'tag',
    'kind-filter': 'kind', 'middle-filter': 'middle', 'small-filter': 'small',
    'visit-filter': 'visit', 'consent-filter': 'consent', 'order-filter': 'order' }[event.target.id];
  if (!key) return;
  const current = filters[page];
  current[key] = event.target.value;
  if (key === 'kind' || key === 'middle') {
    if (key === 'kind') current.middle = '';
    current.small = '';
    const group = content.querySelector('#inventory-filters');
    group.innerHTML = inventoryFilters();
    group.querySelector('#' + event.target.id).focus({ preventScroll: true });
  }
  renderResults();
});
dialog.addEventListener('input', event => {
  if (modal?.type === 'jobs' && ['stage', 'labor', 'partId', 'usedQuantity'].includes(event.target.name)) updateTotal();
  if (modal?.type === 'customers' && event.target.name === 'phone') {
    dialog.querySelector('[name="smsAllowed"]').checked = false;
    const jobConsent = dialog.querySelector('[name="jobSmsAllowed"]');
    if (jobConsent) jobConsent.checked = false;
  }
});
dialog.addEventListener('change', event => {
  if (event.target.dataset.catalogLevel) {
    const level = Number(event.target.dataset.catalogLevel);
    const picker = event.target.closest('[data-catalog-scope]');
    picker.querySelector('.catalog-editor').hidden = true;
    picker.querySelector('.catalog-status').hidden = true;
    updateCatalogChildren(event.target.form, picker.dataset.catalogScope, level);
  }
  if (['jobs', 'jobStart'].includes(modal?.type) && event.target.hasAttribute('data-usage-filter')) {
    updateUsageFilter(event.target.form, event.target.name);
  }
  if (['jobs', 'jobStart'].includes(modal?.type) && event.target.name === 'stockSource') {
    syncJobParts(event.target.form, modal.type === 'jobStart');
    updateTotal();
  }
  if (modal?.type === 'plans' && event.target.name === 'baselineJobId') setPlanSource();
});
dialog.addEventListener('keydown', event => {
  if (event.target.id === 'catalog-new-name' && event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    if (!saving) void addCatalogEntry(event.target.form);
  }
});
// 숨은 상세 입력에서 수정할 값이 있으면 브라우저가 해당 칸으로 이동할 수 있게 먼저 펼친다.
dialog.addEventListener('invalid', event => {
  const details = event.target.closest('.job-extras');
  if (details) details.open = true;
}, true);
dialog.addEventListener('cancel', event => {
  if (saving || modal?.intake) event.preventDefault();
  if (!saving && modal?.intake) dismissDialog();
});
dialog.addEventListener('close', () => { if (!dialog.open) modal = null; });

// 저장 응답을 받은 뒤 장부 갱신이 실패해도 추가 저장을 시도하지 않는다. 같은 입고가 두 번 찍히면 안 된다.
dialog.addEventListener('submit', async event => {
  event.preventDefault();
  if (saving || !modal?.type) return;
  const form = event.target;
  const nextStep = event.submitter?.dataset.next;
  const values = Object.fromEntries(new FormData(form));
  const { type, id, customerId, intake, revision, vehicleId, renew, recipient, stockDirection, enabled, nextAt } = modal;
  const jobTransition = ['jobStart', 'jobReset'].includes(type);
  const smsAction = ['smsSchedule', 'smsState', 'smsManual'].includes(type);
  const jobSmsManual = type === 'jobSmsManual';
  const numeric = ['year', 'price', 'minimum', 'stock', 'quantity', 'vehicleId', 'odometer', 'labor',
    'baselineKm', 'baselineJobId', 'intervalKm', 'intervalDays'];
  for (const key of numeric) {
    if (key in values) values[key] = values[key] === '' ? null : Number(values[key]);
  }
  if (type === 'vehicles') values.customerId = customerId;
  if (type === 'customers') {
    values.tags = values.tags.split(',').map(tag => tag.trim()).filter(Boolean);
    values.smsAllowed = form.elements.smsAllowed.checked;
    if (form.elements.jobSmsAllowed) values.jobSmsAllowed = form.elements.jobSmsAllowed.checked;
  }
  if (type === 'visits' || type === 'plans') values.vehicleId = vehicleId;
  if (type === 'plans') Object.assign(values, { renew, revision, active: form.elements.active.checked });
  if (smsAction) values.revision = revision;
  if (type === 'smsState') values.enabled = enabled;
  if (type === 'smsManual') Object.assign(values, { nextAt, number: recipient, confirmed: form.elements.confirmed.checked });
  if (jobSmsManual) Object.assign(values, { number: recipient, confirmed: form.elements.confirmed.checked });
  if (type === 'move') values.direction = stockDirection;
  if (type === 'parts' && catalogEnabled()) {
    const original = find('parts', id);
    values.kind = catalogEntry(values.catalog1)?.name ?? '';
    values.category = catalogEntry(values.catalog2)?.name ?? (!values.kind && !original?.kind ? original?.category ?? '' : '');
    values.subcategory = catalogEntry(values.catalog3)?.name ?? '';
  }
  if (type === 'jobs') {
    values.revision = revision;
    if (nextStep === 'complete') values.stage = 'done';
    if (catalogEnabled()) values.catalogId = Number(values.catalog2) || null;
    values.items = jobPartsFrom(form, values.stockSource);
  }
  if (jobTransition) {
    const job = find('jobs', id);
    const draft = type === 'jobStart' ?
      { stage: 'working', confirmStart: true, stockSource: values.stockSource ?? '', note: values.note,
        items: jobPartsFrom(form, values.stockSource) } :
      { stage: 'received', items: itemsOf(id).map(({ partId, quantity }) => ({ partId, quantity })) };
    Object.assign(values, job, draft, { revision });
  }
  for (const name of ['catalog1', 'catalog2', 'catalog3', ...usageLevels.map(([name]) => name)]) delete values[name];
  const path = type === 'move' ? `/api/parts/${id}/movements` :
    jobSmsManual ? `/api/job-sms/${id}/manual` :
    smsAction ? `/api/customers/${id}/sms${type === 'smsState' ? '/state' : type === 'smsManual' ? '/manual' : ''}` :
    jobTransition ? `/api/jobs/${id}` : `/api/${type}${id ? '/' + id : ''}`;
  const errorBox = form.querySelector('.form-error');
  const submitButtons = form.querySelectorAll('[type="submit"]');
  errorBox.hidden = true;
  saving = true;
  for (const submit of submitButtons) submit.disabled = true;
  let result;
  try {
    result = await request(path, {
      method: id && type !== 'move' && !smsAction && !jobSmsManual ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
  } catch (error) {
    errorBox.hidden = false;
    errorBox.textContent = error.message;
    errorBox.scrollIntoView({ block: 'nearest' });
  } finally {
    if (!result) {
      saving = false;
      for (const submit of submitButtons) submit.disabled = false;
    }
  }
  if (!result) return;
  try {
    await refresh();
    renderPage();
    saving = false;
    if (type === 'customers' && intake) vehicleForm(null, result.id, intake);
    else if (type === 'customers') customerDetail(result.id);
    else if (type === 'vehicles' && intake) resumeIntake(intake, result.id);
    else if (type === 'vehicles' && id) vehicleDetail(result.id);
    else if (type === 'vehicles') customerDetail(customerId);
    else if (type === 'visits' || type === 'plans') vehicleDetail(vehicleId);
    else if (jobSmsManual) jobSmsDetail(result.jobId);
    else if (smsAction) customerDetail(result.id);
    else if (type === 'jobs' && nextStep === 'plan') planFromJob(result.id);
    else if (type === 'jobs' && nextStep === 'start' && find('jobs', result.id)?.stage === 'received') jobStartForm(find('jobs', result.id));
    else {
      closeDialog();
      content.focus({ preventScroll: true });
    }
    const message = type === 'move' ? `${stockDirections[stockDirection].label}를 기록했습니다.` :
      type === 'smsManual' || jobSmsManual ? '발송 기록을 저장했습니다.' : type === 'jobStart' ? '정비 시작 시각을 기록했습니다.' :
      type === 'jobReset' ? '접수 상태로 되돌렸습니다.' : nextStep === 'complete' ? '정비 완료 시각을 기록했습니다.' :
      type === 'vehicles' && intake ? '등록한 차량이 선택되었습니다.' : '저장했습니다.';
    announce(message, stockDirection);
  } catch {
    saving = false;
    connected = false;
    renderChrome();
    if (intake) {
      resumeIntake(intake);
      announce('등록은 저장했습니다. 접수 입력은 보존했습니다. 최신 차량 목록을 불러오려면 새로고침해 주세요.');
    } else {
      closeDialog();
      announce('저장했습니다. 최신 장부를 보려면 페이지를 새로고침해 주세요.');
    }
  }
});

// 본문 바로가기는 페이지 경로를 건드리지 않는다. 메뉴 이동만 화면을 바꾸고 상단으로 돌아간다.
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  content.focus();
});
window.addEventListener('hashchange', () => {
  const key = location.hash.slice(1);
  if (!Object.hasOwn(pages, key)) return;
  closeDialog();
  renderPage();
  content.focus({ preventScroll: true });
  window.scrollTo(0, 0);
});

try {
  await refresh();
  renderPage();
  setInterval(() => { if (page === 'phone' && !document.hidden) void refreshPhoneSettings(); }, 5000);
} catch {
  renderPage();
  content.innerHTML = heading('장부에 연결할 수 없습니다.', '정비 데스크 실행 창을 확인한 뒤 페이지를 새로고침해 주세요.');
}
