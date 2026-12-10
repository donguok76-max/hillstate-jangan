/**
 * 장안센트럴 홈페이지 관심고객·방문예약 접수 → 구글시트 저장 + 대표님 카톡(알림톡) + 메일 알림
 * 스크립트 속성(프로젝트 설정 > 스크립트 속성):
 *   SOLAPI_KEY, SOLAPI_SECRET : 솔라피 API 키 (대표님이 직접 입력)
 *   TO    : 알림 받을 휴대폰 (숫자만, 여러 명이면 쉼표). 없으면 01031510116
 *   MAIL  : 백업 알림 메일 주소
 *   (선택) TEMPLATE_ID, PFID : 비워두면 아래 템플릿 이름으로 자동 조회
 *   (선택) FROM : 솔라피 등록 발신번호. 알림톡만 보낼 땐 필요 없음
 */
var SHEET_NAME = '관심고객';
var SITE_NAME = '힐스테이트 장안센트럴';
var TEMPLATE_NAME = '관심고객 접수 알림(담당자)';   // 메타 리드 알림과 같은 승인 템플릿
var DEFAULT_TO = '01031510116';

function doPost(e) {
  var p = (e && e.parameter) || {};
  try {
    if (p.website) return out_('ok');                       // 봇 함정 필드
    var name = clean_(p.name, 20), phone = String(p.phone || '').replace(/\D/g, '');
    if (!name || !/^01[016789]\d{7,8}$/.test(phone)) return out_('invalid');
    if (p.agree !== 'Y') return out_('noagree');
    var cache = CacheService.getScriptCache();
    if (cache.get('p' + phone)) return out_('dup');           // 10분 내 중복 제출 차단
    cache.put('p' + phone, '1', 600);

    var row = {
      time: Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm'),
      name: name, phone: fmt_(phone),
      type: clean_(p.type, 20), when: clean_(p.when, 20), memo: clean_(p.memo, 200),
      source: clean_(p.source, 100), kind: clean_(p.kind, 10) || '관심고객'
    };
    sheet_().appendRow([row.time, row.name, row.phone, row.type, row.when, row.memo, row.source, '']);
    notify_(row);
    return out_('ok');
  } catch (err) {
    console.error(err);
    return out_('error');
  }
}

function doGet() { return out_('alive'); }

function props_() {
  var P = PropertiesService.getScriptProperties().getProperties();
  if (!P.SOLAPI_KEY) {   // 속성 이름 칸에 API Key, 값 칸에 Secret을 넣은 경우도 인식
    Object.keys(P).forEach(function (k) {
      if (!P.SOLAPI_KEY && /^[A-Z0-9]{16,}$/.test(k) && /^[A-Z0-9]{20,}$/.test(P[k] || '')) { P.SOLAPI_KEY = k; P.SOLAPI_SECRET = P[k]; }
    });
  }
  return P;
}

function notify_(r) {
  var P = props_();
  var text = '[장안센트럴 ' + r.kind + ']\n이름: ' + r.name + '\n연락처: ' + r.phone +
    '\n관심: ' + (r.type || '-') + '\n방문희망: ' + (r.when || '-') +
    '\n문의: ' + (r.memo || '-') + '\n유입: 홈페이지 ' + (r.source || '') + '\n접수: ' + r.time;
  var sent = false, why = '';
  if (P.SOLAPI_KEY && P.SOLAPI_SECRET) {
    try { sent = solapi_(P, r); } catch (err) { why = String(err); console.error('solapi', err); }
  } else { why = '솔라피 키 미입력'; }
  if (P.MAIL) {
    MailApp.sendEmail(P.MAIL, '[' + r.kind + '] ' + r.name + ' ' + r.phone,
      text + (sent ? '\n\n(카톡 알림톡 발송됨)' : '\n\n※ 카톡 알림톡 발송 실패 - 확인 필요 ' + why));
  }
}

/** 알림톡 변수값: 메타 리드 알림과 같은 템플릿을 쓰되 유입경로를 '홈페이지'로 */
function vars_(r) {
  var purpose = r.kind + (r.when ? ' ' + r.when : '') + ' · ' + (r.type || '-') + (r.memo ? ' · ' + r.memo : '');
  return {
    '현장명': SITE_NAME, '이름': r.name, '연락처': r.phone,
    '구입목적': purpose.slice(0, 120), '접수시각': r.time,
    '유입경로': ('홈페이지 ' + (r.source || '')).trim().slice(0, 60)
  };
}

function solapi_(P, r) {
  var t = template_(P);
  var v = vars_(r), variables = {};
  (t.variables || []).forEach(function (x) {
    var k = String(x.name || x).replace(/^#\{|\}$/g, '');
    variables['#{' + k + '}'] = v[k] || '-';
  });
  var messages = String(P.TO || DEFAULT_TO).split(',').map(function (to) {
    var m = { to: to.replace(/\D/g, ''), type: 'ATA',
      kakaoOptions: { pfId: t.pfId, templateId: t.templateId, variables: variables, disableSms: true } };
    if (P.FROM) m.from = P.FROM.replace(/\D/g, '');
    return m;
  });
  var res = api_(P, 'post', '/messages/v4/send-many/detail', { messages: messages });
  console.log(res.code, res.text);
  var body = {}; try { body = JSON.parse(res.text); } catch (e) {}
  var failed = (body.failedMessageList || []).length;
  if (res.code !== 200 || failed) throw new Error('솔라피 응답 ' + res.code + ' ' + res.text.slice(0, 300));
  return true;
}

/** 승인된 템플릿 ID·채널(pfId)을 이름으로 찾아 6시간 저장 */
function template_(P) {
  if (P.TEMPLATE_ID && P.PFID) return { templateId: P.TEMPLATE_ID, pfId: P.PFID, variables: JSON.parse(P.TEMPLATE_VARS || '[]') };
  var c = CacheService.getScriptCache(), hit = c.get('tpl');
  if (hit) return JSON.parse(hit);
  var res = api_(P, 'get', '/kakao/v2/templates?limit=100&status=APPROVED');
  if (res.code !== 200) throw new Error('템플릿 조회 실패 ' + res.code + ' ' + res.text.slice(0, 200));
  var list = JSON.parse(res.text).templateList || [];
  var t = list.filter(function (x) { return x.name === TEMPLATE_NAME; })[0];
  if (!t) throw new Error('승인된 템플릿 없음: ' + TEMPLATE_NAME);
  var out = { templateId: t.templateId, pfId: t.channelId, variables: t.variables || [] };
  c.put('tpl', JSON.stringify(out), 21600);
  return out;
}

function api_(P, method, path, payload) {
  var date = new Date().toISOString(), salt = Utilities.getUuid();
  var sig = Utilities.computeHmacSha256Signature(date + salt, P.SOLAPI_SECRET)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
  var opt = { method: method, muteHttpExceptions: true,
    headers: { Authorization: 'HMAC-SHA256 apiKey=' + P.SOLAPI_KEY + ', date=' + date + ', salt=' + salt + ', signature=' + sig } };
  if (payload) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(payload); }
  var res = UrlFetchApp.fetch('https://api.solapi.com' + path, opt);
  return { code: res.getResponseCode(), text: res.getContentText() };
}

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.appendRow(['접수시간', '이름', '연락처', '희망평형', '통화가능시간', '문의내용', '유입경로', '상담메모']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function clean_(v, n) { return String(v || '').replace(/[\r\n\t]+/g, ' ').replace(/^[=+\-@]/, "'").trim().slice(0, n); }
function fmt_(d) { return d.length === 11 ? d.replace(/(\d{3})(\d{4})(\d{4})/, '$1-$2-$3') : d.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3'); }
function out_(s) { return ContentService.createTextOutput(JSON.stringify({ result: s })).setMimeType(ContentService.MimeType.JSON); }

/** 편집기에서 직접 실행해 알림 테스트 (대표님 휴대폰으로 1건, 약 13원) */
function testNotify() {
  notify_({ time: Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm'), name: '테스트', phone: '010-0000-0000',
    type: '오피스텔 78타입', when: '12/10(목) 14:00', memo: '홈페이지 알림 테스트', source: '오피스텔메인', kind: '방문예약' });
}
