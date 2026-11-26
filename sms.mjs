import { createHmac, randomBytes } from 'node:crypto';

// 수신번호는 국내 휴대전화만 받는다. +82로 저장한 번호도 같은 국내 번호로 정규화한다.
export function mobileNumber(value) {
  const compact = String(value ?? '').trim().replace(/[\s().-]/g, '').replace(/^\+82/, '0');
  return /^010[0-9]{8}$/.test(compact) ? compact : '';
}

export function smsConfiguration(env, demo) {
  const sender = String(env.WORKSHOP_SOLAPI_FROM ?? '').replace(/[^0-9]/g, '');
  if (demo || !env.WORKSHOP_SOLAPI_KEY || !env.WORKSHOP_SOLAPI_SECRET || !/^\d{8,12}$/.test(sender)) return null;
  return { sender, key: env.WORKSHOP_SOLAPI_KEY, secret: env.WORKSHOP_SOLAPI_SECRET };
}

// 접수와 전달 완료는 다른 상태다. 응답을 못 받으면 공급사에 도착했을 수 있으므로
// 결과를 '확인 필요'로 남기고 재전송 여부를 사람이 확인하도록 한다.
export async function submitSms(config, to, text, reference, transport = fetch) {
  const date = new Date().toISOString();
  const salt = randomBytes(16).toString('hex');
  const signature = createHmac('sha256', config.secret).update(date + salt).digest('hex');
  try {
    const response = await transport('https://api.solapi.com/messages/v4/send-many/detail', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json',
        Authorization: `HMAC-SHA256 apiKey=${config.key}, date=${date}, salt=${salt}, signature=${signature}` },
      body: JSON.stringify({ showMessageList: true,
        messages: [{ to, from: config.sender, text, customFields: { workshopReference: reference } }] }),
      signal: AbortSignal.timeout(12000),
    });
    if (response.status >= 500 || response.status === 408) return { state: 'unknown' };
    if (!response.ok) return { state: 'failed', code: String(response.status) };
    const result = await response.json();
    if (result.failedMessageList?.length) {
      return { state: 'failed', code: String(result.failedMessageList[0].statusCode ?? '') };
    }
    const accepted = result.messageList?.[0];
    if (accepted?.statusCode === '2000' && accepted.messageId) {
      return { state: 'accepted', providerId: accepted.messageId };
    }
    return { state: 'unknown' };
  } catch {
    return { state: 'unknown' };
  }
}
