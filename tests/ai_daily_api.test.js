const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');

const TEST_PORT = 8896;
process.env.PORT = TEST_PORT;
process.env.NODE_ENV = 'test';
process.env.TEST_ENV = 'true';
process.env.HARUQUIZ_INTERNAL_TOKEN = 'test-haruquiz-secret-token-32bytes';

const server = require('../server.js');
const DATA_DIR = path.join(__dirname, '../data');
const AI_Q_FILE = path.join(DATA_DIR, 'ai_daily_questions.json');
const AI_SETS_FILE = path.join(DATA_DIR, 'ai_daily_sets.json');

function backupFile(filePath) {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
}

function restoreFile(filePath, content) {
  if (content === null) {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } else {
    fs.writeFileSync(filePath, content, 'utf8');
  }
}

function request(method, urlPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port: TEST_PORT,
      path: urlPath,
      method,
      headers: {
        'Content-Type': 'application/json',
        ...headers
      }
    }, res => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, headers: res.headers, data: data ? JSON.parse(data) : {} });
        } catch (_) {
          resolve({ status: res.statusCode, headers: res.headers, raw: data });
        }
      });
    });
    req.on('error', reject);
    if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

const origAiQ = backupFile(AI_Q_FILE);
const origAiSets = backupFile(AI_SETS_FILE);

const srv = server.listen(TEST_PORT, async () => {
  console.log('=== Running Spelling AI Daily API TDD Tests ===');
  try {
    // Clean test state
    if (fs.existsSync(AI_Q_FILE)) fs.unlinkSync(AI_Q_FILE);
    if (fs.existsSync(AI_SETS_FILE)) fs.unlinkSync(AI_SETS_FILE);

    // 1. Auth guard: missing/invalid token -> 403
    const unauthRes = await request('POST', '/api/internal/ai-daily/import', {}, { date: '2026-12-18', questions: [] });
    assert.strictEqual(unauthRes.status, 403, 'Missing token should return 403');

    const badTokenRes = await request('POST', '/api/internal/ai-daily/import', {
      'X-Internal-Token': 'wrong-token'
    }, { date: '2026-12-18', questions: [] });
    assert.strictEqual(badTokenRes.status, 403, 'Invalid token should return 403');

    // 2. Import valid Muse + Pickle questions + 1 placeholder (should be skipped)
    const samplePayload = {
      date: '2026-12-18',
      questions: [
        {
          subject: 'spelling',
          category: '어휘·표기',
          level: '중등/심화',
          question: '다음 문장의 빈칸에 들어갈 올바른 맞춤법 표기를 고르세요.',
          sentence: '오랜만에 만난 친구에게 그동안의 안부를 [ (     ) ] 물었다.',
          options: ['일일이', '일일히', '일이리', '일일리'],
          answerIndex: 0,
          hint: '부사 접미사 -이와 -히 구별 규칙을 떠올려 보세요.',
          explanation: '받침이 ㄹ로 끝나는 말 뒤에는 -이가 붙어 일일이가 표준어입니다.<br>【오답 분석】 일일히는 잘못된 표기입니다.',
          rule: '한글 맞춤법 제51항',
          standardWord: '일일이',
          ai_meta: { assistant: 'muse', assistant_label: '뮤즈', is_fallback: false, free_hint: true, verified: true }
        },
        {
          subject: 'hanja',
          category: '사자성어',
          level: '고등/실전',
          question: '빈칸에 들어갈 알맞은 사자성어를 고르세요.',
          sentence: '작은 실수를 바로잡지 않아 결국 [ (     ) ]의 사태로 번졌다.',
          options: ['호미로 막을 것을 가래로 막는다', '雪上加霜 (설상가상)', '針小棒大 (침소봉대)', '畫龍點睛 (화룡점정)'],
          answerIndex: 1,
          hint: '눈 위에 서리가 더해진다는 뜻의 사자성어입니다.',
          explanation: '雪上加霜(설상가상)은 어려운 일이 겹쳐 일어남을 뜻합니다.<br>【한자 풀이】 雪(눈 설) 上(위 상) 加(더할 가) 霜(서리 상)',
          hanjaWord: '雪上加霜',
          ai_meta: { assistant: 'pickle', assistant_label: '피클', is_fallback: false, free_hint: true, verified: true }
        },
        {
          // Placeholder template echo - must be rejected
          subject: 'spelling',
          question: '(문항 본문)',
          options: ['(첫 번째 보기)', '(두 번째 보기)', '(세 번째 보기)', '(네 번째 보기)'],
          answerIndex: 0,
          hint: '(힌트)',
          explanation: '(해설)',
          ai_meta: { assistant: 'muse' }
        }
      ]
    };

    const importRes = await request('POST', '/api/internal/ai-daily/import', {
      'X-Internal-Token': process.env.HARUQUIZ_INTERNAL_TOKEN
    }, samplePayload);
    assert.strictEqual(importRes.status, 200, `Import should return 200, got ${importRes.status}`);
    assert.strictEqual(importRes.data.ok, true);
    assert.strictEqual(importRes.data.success, true);
    assert.strictEqual(importRes.data.setDate, '2026-12-18');
    assert.strictEqual(importRes.data.date, '2026-12-18');
    assert.strictEqual(importRes.data.inserted, 2, '2 valid questions should be inserted');
    assert.strictEqual(importRes.data.added, 2);
    assert.strictEqual(importRes.data.skipped, 1, '1 placeholder question should be skipped');
    assert.strictEqual(importRes.data.totalInSet, 2);
    assert.strictEqual(importRes.data.assistantsSummary.muse, 1);
    assert.strictEqual(importRes.data.assistantsSummary.pickle, 1);

    // 3. GET /api/questions/ai-daily returns normalized <br> -> \n, free_hint=true, availableDates
    const getRes = await request('GET', '/api/questions/ai-daily?date=2026-12-18');
    assert.strictEqual(getRes.status, 200);
    assert.strictEqual(getRes.data.success, true);
    assert.strictEqual(getRes.data.date, '2026-12-18');
    assert.strictEqual(getRes.data.total, 2);
    assert.strictEqual(getRes.data.totalAccumulatedAi, 2);
    assert.strictEqual(getRes.data.scheduledTimeKst, '03:20');
    assert.strictEqual(getRes.data.availableDates.length, 1);
    assert.strictEqual(getRes.data.availableDates[0].date, '2026-12-18');
    assert(!getRes.data.questions[0].explanation.includes('<br>'), '<br> must be normalized to newline');
    assert.strictEqual(getRes.data.questions[0].ai_meta.free_hint, true);

    // 4. Filter by assistant=muse
    const museRes = await request('GET', '/api/questions/ai-daily?date=2026-12-18&assistant=muse');
    assert.strictEqual(museRes.status, 200);
    assert.strictEqual(museRes.data.questions.length, 1);
    assert.strictEqual(museRes.data.questions[0].ai_meta.assistant, 'muse');

    // 5. Cumulative persistence across dates (second date keeps first date intact)
    const day2Payload = {
      date: '2026-12-19',
      questions: [
        {
          subject: 'english',
          category: '영어 어휘',
          level: '중등/심화',
          question: '다음 영어 문장의 빈칸에 알맞은 단어를 고르세요.',
          sentence: 'Please make sure to check the [ (     ) ] before booking the flight.',
          options: ['schedule', 'scedule', 'schedual', 'shedule'],
          answerIndex: 0,
          hint: 'sch-로 시작하고 -ule로 끝나는 일정 표기 단어입니다.',
          explanation: '일정은 schedule이 정확한 철자입니다. 발음은 /ˈskedʒ.uːl/입니다.',
          englishWord: 'schedule',
          ai_meta: { assistant: 'muse', assistant_label: '뮤즈', is_fallback: false, free_hint: true, verified: true }
        }
      ]
    };
    const import2Res = await request('POST', '/api/internal/ai-daily/import', {
      'X-Internal-Token': process.env.HARUQUIZ_INTERNAL_TOKEN
    }, day2Payload);
    assert.strictEqual(import2Res.status, 200);
    assert.strictEqual(import2Res.data.totalAccumulatedAi, 3, 'Cumulative AI count across 2 dates should be 3');

    const latestRes = await request('GET', '/api/questions/ai-daily?date=2026-12-25');
    assert.strictEqual(latestRes.status, 200);
    assert.strictEqual(latestRes.data.fallbackUsed, true);
    assert.strictEqual(latestRes.data.date, '2026-12-19');
    assert.strictEqual(latestRes.data.availableDates.length, 2);
    assert.strictEqual(latestRes.data.availableDates[0].date, '2026-12-19');
    assert.strictEqual(latestRes.data.availableDates[1].date, '2026-12-18');
    assert.strictEqual(latestRes.data.totalAccumulatedAi, 3);

    // 6. Same-date re-import prunes stale IDs without affecting other dates
    //    AND rejects answer-explanation mismatch / self-contradiction ("얼구" vs "귀띔" / "잠시만요")
    const reimportDay1 = await request('POST', '/api/internal/ai-daily/import', {
      'X-Internal-Token': process.env.HARUQUIZ_INTERNAL_TOKEN
    }, {
      date: '2026-12-18',
      questions: [
        samplePayload.questions[0],
        {
          subject: 'spelling',
          question: '다음 빈칸에 들어갈 가장 알맞은 말을 고르세요.',
          sentence: '오랫동안 연락이 뜸했던 친구로부터 카페에서 만나자는 [ (     ) ]를 받았다.',
          options: ['얼씨구', '연락', '얼김에', '얼구'],
          answerIndex: 3,
          rule: "한글 맞춤법 제57항 (아, 잠시만요! '얼구'라는 엉뚱한 단어를 고르는 문제가 아니라...)",
          hint: '올바른 표기를 떠올려 보세요.',
          explanation: "【핵심 규정】 한글 맞춤법 제34항에 따라 '귀띔'이 표준어입니다.",
          ai_meta: { assistant: 'muse' }
        }
      ]
    });
    assert.strictEqual(reimportDay1.status, 200);
    assert.strictEqual(reimportDay1.data.totalInSet, 1, 'Contradictory 얼구/귀띔 question must be rejected');
    assert.strictEqual(reimportDay1.data.skipped, 1, 'Contradictory question must be counted as skipped');
    assert.strictEqual(reimportDay1.data.totalAccumulatedAi, 2, 'Stale question from 2026-12-18 should be pruned while 2026-12-19 stays');

    console.log('✅ All Spelling AI Daily API TDD tests passed!');
    restoreFile(AI_Q_FILE, origAiQ);
    restoreFile(AI_SETS_FILE, origAiSets);
    srv.close();
    process.exit(0);
  } catch (err) {
    console.error('❌ AI Daily API Test Failed:', err);
    restoreFile(AI_Q_FILE, origAiQ);
    restoreFile(AI_SETS_FILE, origAiSets);
    srv.close();
    process.exit(1);
  }
});
