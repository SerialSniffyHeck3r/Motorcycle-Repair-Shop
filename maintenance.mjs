const day = 86400000;
const koreaOffset = 9 * 3600000;

// 장부의 방문·교체 시각은 한국 표준시로 입력한다. PC 시간대가 달라도 같은 기록을 뜻한다.
export const koreaMinute = (time = Date.now()) => new Date(time + koreaOffset).toISOString().slice(0, 16);
export const koreaTime = value => Date.parse(value + ':00+09:00');

// 계기판 숫자와 예상 숫자는 각각 반환한다. 최근 기록에 계기판 역전이 있으면
// 지난 주행 패턴을 끌어다 쓰지 않고, 현재 계기판으로 확인되는 범위에서만 판단한다.
export function estimateMileage(samples, now = Date.now()) {
  const ordered = samples
    .map(sample => ({ ...sample, time: koreaTime(sample.at) }))
    .filter(sample => sample.time <= now && Number.isSafeInteger(sample.odometer))
    .sort((a, b) => b.time - a.time || b.odometer - a.odometer);
  const latest = ordered[0];
  if (!latest) return { latest: null, estimated: null, rate: null, reason: 'no-record' };
  const lookback = 90 * day;
  const elapsed = now - latest.time;
  const prior = ordered.find(sample => latest.time - sample.time >= day);
  let reason = 'need-history';
  if (elapsed > lookback) reason = 'old-record';
  else if (prior && latest.time - prior.time <= lookback) {
    const window = ordered.filter(sample => sample.time >= prior.time);
    const consistent = window.every((sample, index) => !index || (
      window[index - 1].time === sample.time
        ? window[index - 1].odometer === sample.odometer
        : window[index - 1].odometer >= sample.odometer
    ));
    if (consistent) {
      const rate = (latest.odometer - prior.odometer) * day / (latest.time - prior.time);
      if (rate <= 1000) {
        return { latest, estimated: latest.odometer + Math.floor(rate * elapsed / day), rate, reason: '' };
      }
    }
    reason = 'check-record';
  }
  return { latest, estimated: null, rate: null, reason };
}

// 거리와 기간을 함께 넣었다면 어떤 기준이 먼저 닿든 점검 후보로 올린다.
// 교체 기준보다 계기판이 낮으면 거리 비교는 보류하되 달력으로 세는 기간은 계속 계산한다.
export function evaluatePlan(plan, samples, now = Date.now()) {
  const anchor = koreaTime(plan.baselineAt);
  const timed = plan.intervalDays == null ? null : Math.floor((anchor + plan.intervalDays * day - now) / day);
  const dateState = plan.intervalDays == null ? '' : now >= anchor + plan.intervalDays * day ? 'due' :
    timed < Math.min(7, Math.ceil(plan.intervalDays * .2)) ? 'soon' : 'later';
  // 교체 당시의 실측도 방문 한 건이다. 이미 지난 방문은 주행 속도 표본에는 쓸 수 있다.
  const evidence = estimateMileage(Number.isInteger(plan.baselineKm)
    ? [...samples, { at: plan.baselineAt, odometer: plan.baselineKm }] : samples, now);
  const target = plan.intervalKm == null ? null : plan.baselineKm + plan.intervalKm;
  const measured = evidence.latest?.odometer ?? null;
  const projected = evidence.estimated ?? measured;
  let remaining = null;
  let distanceState = '';
  let distanceBasis = '';
  if (target != null && measured != null && measured >= plan.baselineKm && evidence.reason !== 'check-record') {
    remaining = target - projected;
    distanceState = remaining <= 0 ? 'due' :
      remaining <= Math.min(200, Math.ceil(plan.intervalKm * .2)) ? 'soon' : 'later';
    const threshold = target - (distanceState === 'soon' ? Math.min(200, Math.ceil(plan.intervalKm * .2)) : 0);
    distanceBasis = evidence.estimated != null && measured < threshold ? 'estimated' : 'measured';
  }
  let status = 'later';
  if (!plan.active) status = 'paused';
  else if (!plan.sourceValid) status = 'check';
  else if ([dateState, distanceState].includes('due')) status = 'due';
  else if ([dateState, distanceState].includes('soon')) status = 'soon';
  else if (target != null && (remaining == null || evidence.reason === 'check-record' || evidence.reason === 'old-record')) status = 'check';
  else if (target != null && evidence.estimated == null && !dateState) status = 'insufficient';
  return { status, timed, dateState, target, remaining, distanceState, distanceBasis, evidence };
}
