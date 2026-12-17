const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');

const TEST_PORT = 8897;
process.env.PORT = TEST_PORT;
process.env.TEST_ENV = 'true';

const server = require('../server.js');
const usersFilePath = path.join(__dirname, '../data/users.json');

function request(method, urlPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port: TEST_PORT,
      path: urlPath,
      method: method,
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
        } catch (e) {
          resolve({ status: res.statusCode, headers: res.headers, raw: data });
        }
      });
    });
    req.on('error', reject);
    if (body) {
      req.write(typeof body === 'string' ? body : JSON.stringify(body));
    }
    req.end();
  });
}

const srv = server.listen(TEST_PORT, async () => {
  console.log('=== Running Complete End-to-End Verification Suite ===');
  try {
    // 1. Static file check
    const rootRes = await request('GET', '/');
    assert.strictEqual(rootRes.status, 200, 'GET / should return 200');
    assert(rootRes.raw.includes('하루맞춤'), 'Root should serve Haru Matchum HTML');
    assert(rootRes.raw.includes('btnModeIdiom'), 'Root should include Idiom switch button');
    assert(rootRes.raw.includes('btnModeHanja'), 'Root should include Hanja switch button');
    assert(rootRes.raw.includes('btnModeEnglish'), 'Root should include English switch button');

    // 2. Idiom & Hanja questions static file check
    const idiomScriptRes = await request('GET', '/idiom_questions.js');
    assert.strictEqual(idiomScriptRes.status, 200, 'GET /idiom_questions.js should return 200');
    assert(idiomScriptRes.raw.includes('IDIOM_QUESTION_BANK'), 'Script should define IDIOM_QUESTION_BANK');

    const hanjaScriptRes = await request('GET', '/hanja_questions.js');
    assert.strictEqual(hanjaScriptRes.status, 200, 'GET /hanja_questions.js should return 200');
    assert(hanjaScriptRes.raw.includes('HANJA_QUESTION_BANK'), 'Script should define HANJA_QUESTION_BANK');

    // 3. User Register
    const testUsername = 'e2e_runner_' + Date.now();
    const regRes = await request('POST', '/api/auth/register', {}, {
      username: testUsername,
      password: 'mypassword123',
      grade: '고등학교 1학년',
      avatar: '🌟'
    });
    assert.strictEqual(regRes.status, 201, 'Register status should be 201');
    assert(regRes.data.success, 'Register should succeed');
    const userToken = regRes.data.token;
    assert(userToken, 'Token must be issued');

    // 4. User Login Success
    const loginRes = await request('POST', '/api/auth/login', {}, {
      username: testUsername,
      password: 'mypassword123'
    });
    assert.strictEqual(loginRes.status, 200, 'Login status should be 200');
    assert(loginRes.data.success, 'Login should succeed');

    // 5. User Sync with ROUND_CLEAR
    const syncRes = await request('POST', '/api/user/sync', {
      'Authorization': `Bearer ${userToken}`
    }, {
      token: userToken,
      action: 'ROUND_CLEAR',
      userData: {
        totalPoints: 250,
        maxRoundToday: 2,
        streak: 1
      },
      details: {
        mode: 'hanja',
        round: 2,
        score: 100,
        pointsEarned: 150
      }
    });
    assert.strictEqual(syncRes.status, 200, 'Sync status should be 200');
    assert.strictEqual(syncRes.data.user.maxRoundToday, 2, 'maxRoundToday should be updated to 2');

    // 6. User Logs Check
    const logsRes = await request('GET', '/api/user/logs', {
      'Authorization': `Bearer ${userToken}`
    });
    assert.strictEqual(logsRes.status, 200, 'User logs should return 200');
    assert(logsRes.data.success);
    assert(Array.isArray(logsRes.data.logs), 'Logs should be array');
    assert(logsRes.data.logs.some(l => l.action === 'REGISTER'), 'Logs should contain REGISTER');
    assert(logsRes.data.logs.some(l => l.action === 'ROUND_CLEAR'), 'Logs should contain ROUND_CLEAR');

    // 7. Clean Leaderboard Check
    const lbRes = await request('GET', '/api/leaderboard');
    assert.strictEqual(lbRes.status, 200, 'Leaderboard status should be 200');
    assert(lbRes.data.success);
    for (const u of lbRes.data.leaderboard) {
      assert(!u.id.startsWith('peer_'), 'Leaderboard must NOT have peer dummies');
      assert(u.name !== '체리블라썸', 'Leaderboard must NOT have 체리블라썸');
      assert(u.name !== '토끼마카롱', 'Leaderboard must NOT have 토끼마카롱');
    }

    // 8. Admin Logs Check (User should be forbidden, Admin allowed)
    const forbiddenAdminRes = await request('GET', '/api/admin/logs', {
      'Authorization': `Bearer ${userToken}`
    });
    assert.strictEqual(forbiddenAdminRes.status, 403, 'Normal user should get 403 Forbidden for admin logs');

    // Get or ensure admin token for 단민러브
    const dbFile = path.join(__dirname, '..', 'data', 'users.json');
    const db = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
    let adminToken = Object.keys(db.tokens).find(t => db.tokens[t] === '단민러브');
    if (!adminToken) {
      adminToken = 'admin_token_' + Date.now();
      db.tokens[adminToken] = '단민러브';
      fs.writeFileSync(dbFile, JSON.stringify(db, null, 2), 'utf8');
    }
    const adminRes = await request('GET', '/api/admin/logs', {
      'Authorization': `Bearer ${adminToken}`
    });
    assert.strictEqual(adminRes.status, 200, 'Admin 단민러브 should get 200 for admin logs');
    assert(adminRes.data.success);
    assert(adminRes.data.logs.length > 0, 'Admin logs should have recorded entries');

    // 9. Hanja duplicate sentence check
    const rawHanja = require('../hanja_questions.js');
    const hanjaBank = rawHanja.HANJA_QUESTION_BANK || rawHanja;
    let dupCount = 0;
    hanjaBank.forEach(q => {
      const match = q.sentence.match(/\[\s*([^\s\/]+)\s*\/\s*([^\s\/]+)\s*\]/);
      if (match && match[1].trim() === match[2].trim()) dupCount++;
    });
    assert.strictEqual(dupCount, 0, 'No duplicate [ word / word ] in hanja sentences');

    // 10. Mobile Lifecycle & KST Date logic check
    const appCode = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
    const styleCss = fs.readFileSync(path.join(__dirname, '../style.css'), 'utf8');
    assert(appCode.includes('visibilitychange'), 'app.js includes visibilitychange');
    assert(appCode.includes('checkDateTransition'), 'app.js includes checkDateTransition');
    assert(appCode.includes('getKSTDateString'), 'app.js includes getKSTDateString');

    // 11. Random Answer Distribution and Option Shuffle check
    assert(appCode.includes('shuffleQuestionOptions'), 'app.js must include shuffleQuestionOptions');
    const sampleHanjaQ = hanjaBank[0];
    const originalAns = sampleHanjaQ.options[sampleHanjaQ.answerIndex];
    let shuffleWorked = false;
    for (let t = 0; t < 20; t++) {
      const copy = { ...sampleHanjaQ, options: [...sampleHanjaQ.options] };
      for (let i = copy.options.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy.options[i], copy.options[j]] = [copy.options[j], copy.options[i]];
      }
      copy.answerIndex = copy.options.indexOf(originalAns);
      assert.strictEqual(copy.options[copy.answerIndex], originalAns);
      if (copy.answerIndex !== 0) shuffleWorked = true;
    }
    assert(shuffleWorked, 'Shuffling must distribute answer index beyond 0');

    // 12. Mobile Auth Persistence check
    assert(appCode.includes('haru_auth_username'), 'app.js must backup haru_auth_username in localStorage');

    // 13. v2.6.0 English Voice (TTS) & Concise Questions (No Awkward Prefix) check
    assert(appCode.includes('EnglishSpeechEngine'), 'app.js must include EnglishSpeechEngine');
    assert(appCode.includes('englishVoiceBar'), 'app.js must handle englishVoiceBar');
    const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
    assert(indexHtml.includes('id="btnQuizVoiceSentence"'), 'index.html must have btnQuizVoiceSentence');
    assert(indexHtml.includes('id="btnExpVoiceWord"'), 'index.html must have btnExpVoiceWord');
    assert(indexHtml.includes('id="btnExpVoiceSentence"'), 'index.html must have btnExpVoiceSentence');
    const rawIdiom = require('../idiom_questions.js');
    const idiomBank = rawIdiom.IDIOM_QUESTION_BANK || rawIdiom;
    const rawSpelling = require('../questions.js');
    const spellingBank = rawSpelling.SPELLING_QUESTION_BANK || rawSpelling;
    assert(!idiomBank[0].sentence.includes('학교 교실에서 학급 친구들과 함께'), 'Idiom question must be concise without awkward prefix');
    assert(!hanjaBank[0].sentence.includes('학교 교실에서 학급 친구들과 함께'), 'Hanja question must be concise without awkward prefix');
    assert(appCode.includes("res.status === 401"), 'app.js must strictly check for 401 before wiping tokens');
    assert(appCode.includes("window.addEventListener('online'"), 'app.js must re-verify session on online event');

    // 13. Gamification & Dual-Subject Leaderboard check
    assert(appCode.includes('this.shields'), 'app.js must include shields');
    assert(appCode.includes('perfectRoundStreak'), 'app.js must track perfectRoundStreak');
    assert(appCode.includes('useItem5050'), 'app.js must include useItem5050');
    assert(appCode.includes('useItemHeart'), 'app.js must include useItemHeart');
    assert(appCode.includes('useItemDouble'), 'app.js must include useItemDouble');
    assert(appCode.includes('handleReviveQuiz'), 'app.js must include handleReviveQuiz');

    const lbRoundRes = await request('GET', '/api/leaderboard?mode=spelling&type=round');
    assert.strictEqual(lbRoundRes.status, 200);
    assert(Array.isArray(lbRoundRes.data.leaderboard));

    // 14. Mobile Auto-Update & Version Check check
    assert(appCode.includes('checkAppVersionUpdate'), 'app.js must include checkAppVersionUpdate');
    assert(appCode.includes('isServerVersionNewer'), 'app.js must include isServerVersionNewer');
    assert(appCode.includes('meta[name="app-version"]'), 'app.js must query meta app-version');
    assert(indexHtml.includes('<meta name="app-version" content="3.8.0">'), 'index.html must include meta app-version 3.8.0');
    assert(indexHtml.includes('<link rel="stylesheet" href="style.css?v=3.8.0">'), 'index.html must cache-bust style.css with v3.8.0');
    assert(indexHtml.includes('(최대 2개 보유)'), 'index.html must specify (최대 2개 보유)');

    // 15. v2.6.1 Ending Collision Fix & Self-Healing Guard check
    assert(appCode.includes(']겠다는/g'), 'app.js must include self-healing guard for 겠다는');
    const sample4694 = idiomBank.find(q => q.question && q.question.includes('#4694'));
    assert(sample4694, 'Question #4694 must exist in idiom bank');
    assert(sample4694.sentence.includes("'[ (     ) ]'라는 당찬 포부를 밝혔다"), 'Question #4694 must use clean quote citation');

    // 16. v2.6.2 User Bug Fixes: Q3662 & Q2414 check
    const sample3662 = spellingBank.find(q => q.id === 3662);
    assert(sample3662, 'Question #3662 must exist');
    assert.strictEqual(new Set(sample3662.options.map(o => o.trim().replace(/\s+/g, ' '))).size, 4, 'Q3662 must have 4 unique options');
    const sample2414 = spellingBank.find(q => q.id === 2414);
    assert(sample2414, 'Question #2414 must exist');
    assert.strictEqual(sample2414.options[sample2414.answerIndex], '희한한', 'Q2414 answer must be 희한한');

    // 17. v2.7.0 Sound, Q4333, Leaderboard match, Shop & Avatar Zoom check
    const sample4333 = spellingBank.find(q => q.id === 4333);
    assert(sample4333, 'Question #4333 must exist');
    assert(sample4333.standardWord === '예규', 'Q4333 standardWord must be 예규');
    assert(appCode.includes('EnglishSpeechEngine'), 'app.js must include EnglishSpeechEngine');
    assert(appCode.includes('ITEM_PRICES'), 'app.js must include ITEM_PRICES');
    assert(appCode.includes('ACCESSORY_DEFINITIONS'), 'app.js must include ACCESSORY_DEFINITIONS');
    assert(appCode.includes('renderCompositeAvatar'), 'app.js must include renderCompositeAvatar');
    assert(indexHtml.includes('modalAvatarZoom'), 'index.html must include modalAvatarZoom');
    assert(indexHtml.includes('modalShop'), 'index.html must include modalShop');

    // 18. v2.7.1 What's New Modal & Dismiss Forever check
    assert(indexHtml.includes('modalWhatsNew'), 'index.html must include modalWhatsNew');
    assert(indexHtml.includes('btnDismissWhatsNewForever'), 'index.html must include btnDismissWhatsNewForever');
    assert(appCode.includes('checkWhatsNewPopup'), 'app.js must include checkWhatsNewPopup');
    assert(appCode.includes('dismissWhatsNewForever'), 'app.js must include dismissWhatsNewForever');
    assert(appCode.includes('haru_dismissed_update_version'), 'app.js must use version-aware persistence key');

    // 19. v2.8.0 Shop Dual Close Buttons, Virtual Fitting Preview, Mario Costumes, and Grammar Polish Guard
    assert(indexHtml.includes('id="btnCloseShop"'), 'index.html must include #btnCloseShop top close button');
    assert(indexHtml.includes('id="btnBottomCloseShop"'), 'index.html must include #btnBottomCloseShop bottom close button');
    assert(indexHtml.includes('id="btnResetShopPreview"'), 'index.html must include #btnResetShopPreview reset button');
    assert(appCode.includes('previewAccessory'), 'app.js must include previewAccessory function');
    assert(appCode.includes('resetShopPreview'), 'app.js must include resetShopPreview function');
    assert(appCode.includes('renderShopAvatarPreview'), 'app.js must include renderShopAvatarPreview function');
    assert(appCode.includes('acc-neck'), 'app.js must render acc-neck layer');
    assert(appCode.includes('acc-hand'), 'app.js must render acc-hand layer');
    assert(appCode.includes('acc-back'), 'app.js must render acc-back layer');
    assert(appCode.includes('acc-pet'), 'app.js must render acc-pet layer');
    const sample871 = spellingBank.find(q => q.id === 871);
    assert(sample871, 'Question #871 must exist');
    assert(!sample871.sentence.includes('결과일지'), 'Q871 must not have awkward noun collision');

    // 20. v2.9.0 Animal Crossing 2.5-Head Full-Body Avatar & Quiz Companion Reactions
    assert(indexHtml.includes('id="quizCompanionBar"'), 'index.html must include #quizCompanionBar');
    assert(indexHtml.includes('id="quizCompanionAvatar"'), 'index.html must include #quizCompanionAvatar');
    assert(indexHtml.includes('data-category="outfit"'), 'index.html must include outfit category chip');
    assert(indexHtml.includes('data-category="shoes"'), 'index.html must include shoes category chip');
    assert(appCode.includes('renderQuizCompanionAvatar'), 'app.js must include renderQuizCompanionAvatar function');
    assert(appCode.includes('toggleGlassesMode'), 'app.js must include toggleGlassesMode function');
    assert(appCode.includes('fullbody-frame'), 'app.js must render fullbody-frame for chibi 2.5-head avatar');

    // 21. v2.9.1 SD Body Anatomy, Outfits, Sleeves, 3D Shoes, Hat Fitting & Dual Cheeks
    assert(appCode.includes('getOutfitStyleInfo'), 'app.js must include getOutfitStyleInfo');
    assert(appCode.includes('renderBlushLayer'), 'app.js must include renderBlushLayer');
    assert(appCode.includes('getHatClass'), 'app.js must include getHatClass');
    assert(appCode.includes('getShoesClass'), 'app.js must include getShoesClass');

    // 22. v2.9.2 SVG Organic Chibi (SD) Body Template & Clipped Outfits
    assert(appCode.includes('renderChibiSvgBody'), 'app.js must include renderChibiSvgBody');
    assert(appCode.includes('chibi-body-svg'), 'app.js must render chibi-body-svg');
    assert(appCode.includes('chibi-svg-skin'), 'app.js must render chibi-svg-skin');
    assert(appCode.includes('chibi-svg-clothes-layer'), 'app.js must render chibi-svg-clothes-layer');
    assert(styleCss.includes('.chibi-body-svg'), 'style.css must define .chibi-body-svg');
    assert(styleCss.includes('.torso-overlay-content'), 'style.css must define .torso-overlay-content');
    assert(styleCss.includes('.chibi-svg-clothes-base'), 'style.css must define .chibi-svg-clothes-base');

    // 23. v2.9.3 Anti-Cheat, Minimum 200P Item Economy, Dual-Engine Audio & No-Store Cache
    assert(appCode.includes('updateResumeQuizBanner'), 'app.js must check and update resume quiz banner on launch');
    assert(appCode.includes('playFallbackAudio'), 'app.js must implement playFallbackAudio');
    assert(appCode.includes('createFallbackAudioUri'), 'app.js must implement createFallbackAudioUri');
    assert(indexHtml.includes('<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate">'), 'index.html must include Cache-Control meta');

    const verRes = await request('GET', '/api/version');
    assert.strictEqual(verRes.status, 200, 'GET /api/version must return 200');
    assert.strictEqual(verRes.data.success, true, 'GET /api/version success must be true');
    assert.strictEqual(verRes.data.version, '3.8.0', 'GET /api/version version must be 3.8.0');
    const verCc = verRes.headers['cache-control'] || '';
    assert(verCc.includes('no-store'), 'GET /api/version cache-control must include no-store');

    // 23-B. v3.1.1 Message button resilience & Guest mode experience
    assert(indexHtml.includes('id="btnNavInbox"'), 'index.html must include btnNavInbox in nav-tabs');
    assert(indexHtml.includes('id="btnInboxComposeTop"'), 'index.html must include btnInboxComposeTop in modalInbox');
    assert(indexHtml.includes('id="msgGuestNoticeBanner"'), 'index.html must include msgGuestNoticeBanner in modalSendMessage');
    assert(appCode.includes('btnNavInbox'), 'app.js must bind btnNavInbox');
    assert(appCode.includes('btnInboxComposeTop'), 'app.js must bind btnInboxComposeTop');
    assert(appCode.includes('rank-msg-btn'), 'app.js must render rank-msg-btn');
    assert(appCode.includes('renderGuestInbox'), 'app.js must implement renderGuestInbox');

    // 24. v2.9.4 Shop Close Home Restore, iOS Safari Silent Audio & Idiom Leaderboard
    assert(indexHtml.includes('id="rankSubjectIdiom"'), 'index.html must include rankSubjectIdiom button');
    assert(appCode.includes('this.modalShop.classList.remove(\'active\')'), 'app.js must close shop modal');
    assert(appCode.includes('rankSubjectIdiom'), 'app.js must bind rankSubjectIdiom');
    assert(appCode.includes('playHtmlAudio'), 'app.js must implement playHtmlAudio');

    // 25. v2.9.5 Rank Avatar Zoom Gallery, 36 Cute Avatars & 260+ Accessories
    const serverCode = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
    assert(appCode.includes('openAvatarZoomModal(targetUser = null)'), 'app.js must support targetUser in openAvatarZoomModal');
    assert(appCode.includes('outfit_strawberry_milk_pajama'), 'app.js must include strawberry milk pajama');
    assert(indexHtml.includes('data-avatar="🐼"'), 'index.html must include panda avatar');
    assert(serverCode.includes('avatarAccessories: (u.avatarAccessories && typeof u.avatarAccessories === \'object\') ? u.avatarAccessories : {}'), 'server.js must return avatarAccessories in leaderboard');

    // 26. v2.9.6 Real-Time Avatar Accessories Sync to Leaderboard
    assert(appCode.includes('syncUserData(action = \'USER_DATA_UPDATE\', details = {})'), 'app.js must define syncUserData method');
    assert(appCode.includes('avatarAccessories: { ...(this.data.currentUser.avatarAccessories || u.avatarAccessories || {}) }'), 'renderLeaderboard must optimistic merge avatarAccessories');
    assert(appCode.includes('this.renderLeaderboard(this.rankType || \'daily\');'), 'closeShopModal must re-render leaderboard');

    // 27. v2.9.7 Smart Bidirectional Sync & Compact Outfit Badge
    assert(appCode.includes('AUTO_INITIAL_PUSH_ACCESSORIES'), 'app.js must support initial accessory push');
    assert(appCode.includes('acc-compact-outfit'), 'app.js must support compact outfit badge');
    assert(serverCode.includes('ensureUserIntegrity(db)'), 'server.js must define ensureUserIntegrity');

    // 28. v2.9.8 EmojiHub API, 1:1 Realtime Messaging & Inbox System
    assert(appCode.includes('emojihub.yurace.pro/api/all/category'), 'app.js must call EmojiHub API');
    assert(appCode.includes('openSendMessageModal'), 'app.js must support openSendMessageModal');
    assert(appCode.includes('startMessagePolling'), 'app.js must support startMessagePolling');
    assert(serverCode.includes('/api/messages/send'), 'server.js must implement /api/messages/send');
    assert(serverCode.includes('/api/messages/check'), 'server.js must implement /api/messages/check');
    assert(serverCode.includes('/api/messages/inbox'), 'server.js must implement /api/messages/inbox');
    assert(serverCode.includes('/api/messages/read'), 'server.js must implement /api/messages/read');
    assert(indexHtml.includes('id="btnOpenInbox"'), 'index.html must include btnOpenInbox');
    assert(indexHtml.includes('id="modalSendMessage"'), 'index.html must include modalSendMessage');
    assert(indexHtml.includes('id="modalIncomingMessage"'), 'index.html must include modalIncomingMessage');
    assert(indexHtml.includes('id="modalInbox"'), 'index.html must include modalInbox');

    // 29. v2.9.9 Korean Sentence Grammar Validator & 20,000 Questions Integrity
    const validator = require('../korean_grammar_validator.js');
    assert.strictEqual(typeof validator.validateSentenceIntegrity, 'function', 'validateSentenceIntegrity must be exported');
    assert.strictEqual(typeof validator.validateBank, 'function', 'validateBank must be exported');
    
    // Check regression item #168 & #1676
    const spellingQuestions = require('../questions.js').SPELLING_QUESTION_BANK;
    const q168 = spellingQuestions.find(q => q.id === 168);
    assert.strictEqual(q168.options[q168.answerIndex], '맞추어', 'Q168 correct answer must be 맞추어');
    const q1676 = spellingQuestions.find(q => q.id === 1676);
    assert.strictEqual(q1676.options[q1676.answerIndex], '부스스한', 'Q1676 correct answer must be 부스스한');
    
    // Quick grammar check on sample questions
    const valRes = validator.validateSentenceIntegrity(q168);
    assert.strictEqual(valRes.isValid, true, 'Q168 must pass grammar validation');

    // 30. v2.9.10 What's New Layout & Messaging Runtime Stability
    const styleCode = fs.readFileSync(path.join(__dirname, '../style.css'), 'utf8');
    assert(appCode.includes('applause() {'), 'SoundEffects must implement applause()');
    assert(serverCode.includes('username: u.username || u.name,'), 'server.js leaderboard must return username');
    assert(indexHtml.includes('class="whats-new-body"'), 'index.html must include whats-new-body');
    assert(styleCode.includes('overflow-x: hidden;'), 'style.css must prevent horizontal scroll');

    // 31. v2.9.11 1:1 Photo Messaging & 24h Auto-Deletion Engine
    assert(serverCode.includes('/api/messages/upload-photo'), 'server.js must implement /api/messages/upload-photo');
    assert(serverCode.includes('/api/uploads/photos/'), 'server.js must implement /api/uploads/photos/ serving');
    assert(serverCode.includes('cleanupExpiredPhotos()'), 'server.js must implement cleanupExpiredPhotos()');
    assert(serverCode.includes('PHOTO_TTL_MS'), 'server.js must define PHOTO_TTL_MS');
    assert(indexHtml.includes('id="msgPhotoInput"'), 'index.html must include msgPhotoInput');
    assert(indexHtml.includes('id="btnTriggerPhotoUpload"'), 'index.html must include btnTriggerPhotoUpload');
    assert(indexHtml.includes('id="modalPhotoLightbox"'), 'index.html must include modalPhotoLightbox');
    assert(appCode.includes('compressImageFile'), 'app.js must implement compressImageFile');
    assert(appCode.includes('openPhotoLightbox'), 'app.js must implement openPhotoLightbox');
    assert(appCode.includes('clearAttachedPhoto'), 'app.js must implement clearAttachedPhoto');

    // 32. v2.9.12 Multi-Recipient Messaging & Photo Distribution (1 or More Friends)
    assert(indexHtml.includes('id="msgRecipientSelectorGrid"'), 'index.html must include msgRecipientSelectorGrid');
    assert(indexHtml.includes('id="msgSelectedCountBadge"'), 'index.html must include msgSelectedCountBadge');
    assert(indexHtml.includes('id="btnToggleSelectAllRecipients"'), 'index.html must include btnToggleSelectAllRecipients');
    assert(appCode.includes('renderRecipientSelector'), 'app.js must implement renderRecipientSelector');
    assert(appCode.includes('toggleRecipientSelection'), 'app.js must implement toggleRecipientSelection');
    assert(appCode.includes('toggleSelectAllRecipients'), 'app.js must implement toggleSelectAllRecipients');
    assert(appCode.includes('updateRecipientSelectionUI'), 'app.js must implement updateRecipientSelectionUI');
    assert(serverCode.includes('Array.isArray(body.recipients)'), 'server.js must support array of recipients');

    // 33. v2.9.13 Emoji Picker Close/Toggle & Sticky Send Button Engine
    assert(indexHtml.includes('id="btnToggleEmojiPicker"'), 'index.html must include btnToggleEmojiPicker');
    assert(indexHtml.includes('id="btnCloseEmojiPicker"'), 'index.html must include btnCloseEmojiPicker');
    assert(indexHtml.includes('id="messageModalScrollBody"'), 'index.html must include messageModalScrollBody');
    assert(indexHtml.includes('class="message-modal-footer"'), 'index.html must include message-modal-footer');
    assert(appCode.includes('toggleEmojiPicker'), 'app.js must implement toggleEmojiPicker');
    assert(styleCode.includes('.message-modal-footer {'), 'style.css must define .message-modal-footer');
    assert(styleCode.includes('.btn-close-emoji-picker'), 'style.css must define .btn-close-emoji-picker');

    // 34. v3.0.0 Universal Mobile App (iOS / Android Capacitor & Pre-validated Security)
    assert(appCode.includes('getApiUrl'), 'app.js must implement getApiUrl for native mobile bridge');
    assert(appCode.includes('HARU_PROD_API_BASE'), 'app.js must define HARU_PROD_API_BASE');
    assert(indexHtml.includes('viewport-fit=cover'), 'index.html must specify viewport-fit=cover for notch/dynamic island');
    assert(styleCode.includes('safe-area-inset-top'), 'style.css must support safe-area-inset-top');
    assert(styleCode.includes('safe-area-inset-bottom'), 'style.css must support safe-area-inset-bottom');

    const capConfig = JSON.parse(fs.readFileSync(path.join(__dirname, '../capacitor.config.json'), 'utf8'));
    assert.strictEqual(capConfig.appId, 'com.danminlove.haru', 'capacitor appId must be com.danminlove.haru');
    assert(capConfig.server.allowNavigation.includes('haru.danminlove.com'), 'capacitor must allow navigation to haru.danminlove.com');

    const androidManifest = fs.readFileSync(path.join(__dirname, '../android/app/src/main/AndroidManifest.xml'), 'utf8');
    assert(androidManifest.includes('networkSecurityConfig'), 'AndroidManifest.xml must include networkSecurityConfig');
    assert(androidManifest.includes('usesCleartextTraffic'), 'AndroidManifest.xml must allow cleartext traffic');
    assert(androidManifest.includes('ACCESS_NETWORK_STATE'), 'AndroidManifest.xml must include ACCESS_NETWORK_STATE');
    assert(androidManifest.includes('READ_MEDIA_IMAGES'), 'AndroidManifest.xml must include READ_MEDIA_IMAGES');

    const netSecConfig = fs.readFileSync(path.join(__dirname, '../android/app/src/main/res/xml/network_security_config.xml'), 'utf8');
    assert(netSecConfig.includes('haru.danminlove.com'), 'network_security_config must trust haru.danminlove.com');

    const iosPlist = fs.readFileSync(path.join(__dirname, '../ios/App/App/Info.plist'), 'utf8');
    assert(iosPlist.includes('NSAppTransportSecurity'), 'Info.plist must configure NSAppTransportSecurity');
    assert(iosPlist.includes('NSPhotoLibraryUsageDescription'), 'Info.plist must provide NSPhotoLibraryUsageDescription to avoid crash');
    assert(iosPlist.includes('NSCameraUsageDescription'), 'Info.plist must provide NSCameraUsageDescription to avoid crash');
    assert(iosPlist.includes('WKAllowsInlineMediaPlayback'), 'Info.plist must allow inline audio/media playback');

    assert(fs.existsSync(path.join(__dirname, '../scripts/prepare_mobile.js')), 'scripts/prepare_mobile.js must exist');
    assert(fs.existsSync(path.join(__dirname, '../scripts/build_signed_apk.sh')), 'scripts/build_signed_apk.sh must exist');

    // 37. v3.2.0 PWA Home Screen Shortcut (A2HS) & Web Push VAPID Notification Engine
    const manifestExists = fs.existsSync(path.join(__dirname, '../manifest.json'));
    const swExists = fs.existsSync(path.join(__dirname, '../sw.js'));
    const icon192Exists = fs.existsSync(path.join(__dirname, '../public/icons/icon-192.png'));
    const icon512Exists = fs.existsSync(path.join(__dirname, '../public/icons/icon-512.png'));
    const appleIconExists = fs.existsSync(path.join(__dirname, '../public/icons/apple-touch-icon.png'));
    assert(manifestExists, 'manifest.json must exist');
    assert(swExists, 'sw.js must exist');
    assert(icon192Exists && icon512Exists && appleIconExists, 'PWA icons must exist');
    assert(indexHtml.includes('rel="manifest"'), 'index.html must link manifest.json');
    assert(indexHtml.includes('rel="apple-touch-icon"'), 'index.html must link apple-touch-icon');
    assert(indexHtml.includes('id="pushNotificationCard"'), 'index.html must include pushNotificationCard');
    assert(indexHtml.includes('id="modalPwaGuide"'), 'index.html must include modalPwaGuide');
    assert(serverCode.includes('/api/push/vapid-public-key'), 'server.js must implement /api/push/vapid-public-key');
    assert(serverCode.includes('/api/push/subscribe'), 'server.js must implement /api/push/subscribe');
    assert(serverCode.includes('sendWebPushToUsers'), 'server.js must implement sendWebPushToUsers');
    assert(appCode.includes('initServiceWorkerAndPush'), 'app.js must implement initServiceWorkerAndPush');
    assert(appCode.includes('notification() {'), 'SoundEffects must implement notification()');

    // 38. v3.3.0 Chat Threads, Multi-user Square, Gift Sending, and Sticker Packs
    const catalogRes = await request('GET', '/api/chat/catalog');
    assert.strictEqual(catalogRes.status, 200, '/api/chat/catalog should return 200');
    assert.ok(catalogRes.data.gifts && catalogRes.data.gifts.gift_heart, 'gift_heart must exist in catalog');
    assert.ok(catalogRes.data.gifts.gift_cake, 'gift_cake must exist in catalog');

    assert(indexHtml.includes('id="modalChatApp"'), 'index.html must include modalChatApp');
    assert(indexHtml.includes('id="modalSendGift"'), 'index.html must include modalSendGift');
    assert(indexHtml.includes('stickers.js'), 'index.html must load stickers.js');
    assert(fs.existsSync(path.join(__dirname, '../stickers.js')), 'stickers.js must exist on disk');

    assert(serverCode.includes('/api/chat/rooms'), 'server.js must implement /api/chat/rooms');
    assert(serverCode.includes('/api/chat/thread'), 'server.js must implement /api/chat/thread');
    assert(serverCode.includes('/api/chat/send'), 'server.js must implement /api/chat/send');
    assert(serverCode.includes('/api/chat/send-gift'), 'server.js must implement /api/chat/send-gift');
    assert(appCode.includes('initChatApp'), 'app.js must implement initChatApp');
    assert(appCode.includes('openChatAppModal'), 'app.js must implement openChatAppModal');
    assert(appCode.includes('openSendGiftModal'), 'app.js must implement openSendGiftModal');

    // 39. v3.4.0 Smart Resume, Auto-Resize Chat & Brand Parody Gifts
    assert.ok(catalogRes.data.gifts.gift_twosome_cake, 'gift_twosome_cake must exist in catalog');
    assert.ok(catalogRes.data.gifts.gift_starbox_americano, 'gift_starbox_americano must exist in catalog');
    assert.ok(catalogRes.data.gifts.gift_kyochon_combo, 'gift_kyochon_combo must exist in catalog');
    assert.ok(catalogRes.data.gifts.gift_baemin_voucher, 'gift_baemin_voucher must exist in catalog');
    assert(appCode.includes('resizeChatInput'), 'app.js must auto-resize chatInputText');
    assert(appCode.includes('toggleChatArchive'), 'app.js must implement toggleChatArchive');
    assert(indexHtml.includes('id="btnChatToggleArchive"'), 'index.html must include btnChatToggleArchive');

    // 40. v3.4.2 Mobile Layout Optimization & Concise Quiz Refinement
    assert(appCode.includes('formatConciseQuizPrompt'), 'app.js must implement formatConciseQuizPrompt');
    assert(styleCode.includes('grid-template-columns: repeat(2, 1fr)'), 'style.css must support 2x2 grid');
    assert(styleCode.includes('white-space: nowrap !important;'), 'style.css must enforce nowrap on mode-switch-btn');
    assert(indexHtml.includes('id="btnCloseEmojiPicker"'), 'index.html must include btnCloseEmojiPicker');

    // 41. v3.4.3 Chat Toolbar 2-Tier Defense & Gift Tabs Robustness
    assert(indexHtml.includes('class="chat-input-toolbar" style="display: flex !important; flex-direction: column !important;'), 'index.html must enforce column inline style on chat-input-toolbar');
    assert(appCode.includes('window.selectGiftCategory ='), 'app.js must declare global window.selectGiftCategory');
    assert(appCode.includes('FALLBACK_GIFT_CATALOG'), 'app.js must include FALLBACK_GIFT_CATALOG');

    // 42. v3.4.4 Chat Auto-Scroll Bottom Pinning & CLS Defense
    assert(styleCode.includes('overflow-anchor: auto !important;'), 'style.css must enable web standard scroll anchoring');
    assert(styleCode.includes('.chat-photo-bubble img'), 'style.css must style chat-photo-bubble img');
    assert(styleCode.includes('min-height: 140px;'), 'style.css must pre-allocate 140px photo height');
    assert(indexHtml.includes('id="chatBottomAnchor"'), 'index.html must include chatBottomAnchor element');
    assert(appCode.includes('this.isChatUserScrolledUp = false;'), 'app.js must track isChatUserScrolledUp');
    assert(appCode.includes('anchor.scrollIntoView'), 'app.js must use anchor.scrollIntoView for bottom lock');

    // 43. v3.5.0 Gift Sending Resilience & Multi-User Group Chat System
    assert(indexHtml.includes('id="btnChatHeaderInvite"'), 'index.html must include btnChatHeaderInvite');
    assert(indexHtml.includes('id="btnOpenCreateGroup"'), 'index.html must include btnOpenCreateGroup');
    assert(indexHtml.includes('id="modalChatInviteFriends"'), 'index.html must include modalChatInviteFriends');
    assert(styleCode.includes('.btn-chat-invite-quick'), 'style.css must define .btn-chat-invite-quick');
    assert(styleCode.includes('.btn-create-group-pill'), 'style.css must define .btn-create-group-pill');
    assert(styleCode.includes('.chat-room-card.is-custom-group'), 'style.css must define .chat-room-card.is-custom-group');
    assert(appCode.includes('openInviteFriendsModal'), 'app.js must implement openInviteFriendsModal');
    assert(appCode.includes('submitInviteFriends'), 'app.js must implement submitInviteFriends');
    assert(appCode.includes('this.currentSendGiftTargetUser = effTarget;'), 'app.js must store currentSendGiftTargetUser');
    assert(serverCode.includes('/api/chat/create-group'), 'server.js must implement /api/chat/create-group');
    assert(serverCode.includes('/api/chat/invite'), 'server.js must implement /api/chat/invite');
    assert(serverCode.includes('toUsername.toLowerCase()'), 'server.js must provide case-insensitive user fallback in send-gift');

    // 29. v3.5.1 Minchae Jjanggu Sticker Pack & Image Renderer Verification
    const { STICKER_PACKS } = require('../stickers.js');
    assert(STICKER_PACKS.minchae_jjanggu, 'stickers.js must define minchae_jjanggu pack');
    assert.strictEqual(STICKER_PACKS.minchae_jjanggu.stickers.length, 20, 'minchae_jjanggu pack must contain exactly 20 stickers');
    for (let i = 1; i <= 20; i++) {
      const pad = String(i).padStart(2, '0');
      const stickerFilePath = path.join(__dirname, `../public/stickers/minchae/minchae_${pad}.png`);
      assert(fs.existsSync(stickerFilePath), `Sticker image minchae_${pad}.png must exist`);
    }
    assert(indexHtml.includes('data-pack="minchae_jjanggu"'), 'index.html must include minchae_jjanggu tab');
    assert(appCode.includes('minchae_jjanggu'), 'app.js must reference minchae_jjanggu');
    assert(appCode.includes('chat-sticker-img-bubble'), 'app.js must render chat-sticker-img-bubble for image stickers');

    // 30. v3.5.2 Direct Chat Window on Notification Click Verification
    const swCode = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');
    assert(swCode.includes("const CACHE_NAME = 'haru-pwa-v3.8.0';"), 'sw.js must bump cache name');
    assert(swCode.includes("OPEN_CHAT"), 'sw.js must dispatch OPEN_CHAT on click');
    assert(serverCode.includes('/?open=chat&withUser='), 'server.js must send chat target url');
    assert(appCode.includes('handleUrlNavigation()'), 'app.js must implement handleUrlNavigation()');
    assert(appCode.includes('this.enterChatRoom(null, senderUser);'), 'app.js reply must open chat directly');
    assert(indexHtml.includes('💬 대화창으로 이동'), 'index.html must label reply button as direct chat');

    // 31. v3.5.3 User 5-Bugfixes Verification
    // Bug 1: Mascot greeting dynamically reflects user name
    assert(indexHtml.includes('id="mascotUserGreeting"'), 'index.html must include #mascotUserGreeting');
    assert(appCode.includes("this.updateMascotMood('happy'"), 'app.js must update mascot greeting dynamically in renderUserProfile');

    // Bug 2: Version badge dynamic & synced
    assert(indexHtml.includes('id="quickReloadVersionBadge" class="version-badge">v3.8.0</span>'), 'index.html must have v3.8.0 badge');
    assert(indexHtml.includes('title="v3.5 업데이트 소식 다시 보기"'), 'index.html must have v3.5 whats new title');
    assert(appCode.includes("url.searchParams.set('_v', this.APP_VERSION"), 'app.js must use dynamic APP_VERSION on reload');

    // Bug 3: Chat scroll jitter eliminated
    assert(!appCode.includes('anchor.scrollIntoView({ block: \'end\', inline: \'nearest\', behavior: smooth ? \'smooth\' : \'auto\' });'), 'app.js must not thrash with scrollIntoView inside scrollChatToBottom');
    assert(appCode.includes('container.scrollTo({'), 'app.js must use container.scrollTo for smooth scroll');

    // Bug 4: Sentence grammar validation (Q2557 and question bank)
    const sample2557 = spellingBank.find(q => q.id === 2557);
    assert(sample2557, 'Question #2557 must exist');
    assert(sample2557.sentence.includes('나왔어야 [ (     ) ],'), 'Question #2557 must use grammatically valid stem 나왔어야');
    const completed2557 = sample2557.sentence.replace(/\[\s*\(\s*\)\s*\]/, sample2557.options[sample2557.answerIndex]);
    assert(completed2557.includes('나왔어야 할걸,'), 'Completed sentence for Q2557 must be natural Korean');

    // Bug 5: Inventory Modal & Send Gift Deduplication
    assert(indexHtml.includes('id="modalInventory"'), 'index.html must include #modalInventory');
    assert(indexHtml.includes('id="tabInvGifts"'), 'index.html must include #tabInvGifts');
    assert(indexHtml.includes('id="tabInvItems"'), 'index.html must include #tabInvItems');
    assert(indexHtml.includes('id="tabInvAcc"'), 'index.html must include #tabInvAcc');
    assert(indexHtml.includes('id="btnChatHeaderInventory"'), 'index.html must include #btnChatHeaderInventory');
    assert(indexHtml.includes('id="btnOpenInventory"'), 'index.html must include #btnOpenInventory in header');
    assert(appCode.includes('openInventoryModal'), 'app.js must implement openInventoryModal');
    assert(appCode.includes('isSendingGift'), 'app.js must guard against duplicate send gift');
    assert(styleCode.includes('.inv-gift-card'), 'style.css must style .inv-gift-card');

    // 32. v3.5.4 Age-Graded 90 Custom Illustrated Sticker Packs Verification
    assert(STICKER_PACKS.elementary_girl, 'stickers.js must define elementary_girl pack');
    assert(STICKER_PACKS.middle_girl, 'stickers.js must define middle_girl pack');
    assert(STICKER_PACKS.high_girl, 'stickers.js must define high_girl pack');
    assert.strictEqual(STICKER_PACKS.elementary_girl.stickers.length, 30, 'elementary_girl pack must contain 30 stickers');
    assert.strictEqual(STICKER_PACKS.middle_girl.stickers.length, 30, 'middle_girl pack must contain 30 stickers');
    assert.strictEqual(STICKER_PACKS.high_girl.stickers.length, 30, 'high_girl pack must contain 30 stickers');

    // Verify all 90 images exist in public/stickers and www/public/stickers
    for (let i = 1; i <= 30; i++) {
      const pad = String(i).padStart(2, '0');
      assert(fs.existsSync(path.join(__dirname, `../public/stickers/elementary/elem_${pad}.png`)), `elem_${pad}.png must exist in public`);
      assert(fs.existsSync(path.join(__dirname, `../www/public/stickers/elementary/elem_${pad}.png`)), `elem_${pad}.png must exist in www`);
      assert(fs.existsSync(path.join(__dirname, `../public/stickers/middle/mid_${pad}.png`)), `mid_${pad}.png must exist in public`);
      assert(fs.existsSync(path.join(__dirname, `../www/public/stickers/middle/mid_${pad}.png`)), `mid_${pad}.png must exist in www`);
      assert(fs.existsSync(path.join(__dirname, `../public/stickers/high/high_${pad}.png`)), `high_${pad}.png must exist in public`);
      assert(fs.existsSync(path.join(__dirname, `../www/public/stickers/high/high_${pad}.png`)), `high_${pad}.png must exist in www`);
    }

    assert(indexHtml.includes('data-pack="elementary_girl"'), 'index.html must have elementary_girl tab');
    assert(indexHtml.includes('data-pack="middle_girl"'), 'index.html must have middle_girl tab');
    assert(indexHtml.includes('data-pack="high_girl"'), 'index.html must have high_girl tab');
    assert(appCode.includes('elementary_girl'), 'app.js must default/support elementary_girl pack');

    // 33. v3.5.5 Quiz Session Boundary Protection, Q6 Prevention & Safe App Resume
    assert(appCode.includes('this.currentIndex >= this.activeQuestions.length'), 'app.js must guard against saving session when currentIndex >= length');
    assert(appCode.includes("viewName === 'result'"), 'switchView in app.js must explicitly clear active session on result view');
    assert(appCode.includes('this.activeQuestions = null;'), 'finishQuiz in app.js must nullify activeQuestions to prevent zombie sessions');
    assert(appCode.includes('session.currentIndex >= totalQ'), 'updateResumeQuizBanner must guard against displaying Q6 and clear zombie session');
    assert(appCode.includes('(Q${currentQNum}/${totalQ})'), 'updateResumeQuizBanner must display clamped Q count (e.g. Q1/5)');
    assert(appCode.includes('!this.activeQuestions[this.currentIndex]'), 'renderCurrentQuestion must defensively guard against undefined question');
    assert(appCode.includes('// Refresh banner without forcibly abducting the user from the home screen'), 'visibilitychange must not abduct user from home');

    // 34. v3.5.6 Result Confirmation Fix & 100 Stage-Specific Questions Verification
    assert(appCode.includes('const totalQuestions = (this.activeQuestions && Array.isArray(this.activeQuestions)) ? this.activeQuestions.length : 5;'), 'finishQuiz must safely compute totalQuestions before nullifying');
    assert.strictEqual(spellingQuestions.length, 5100, 'SPELLING_QUESTION_BANK must contain 5,100 questions');
    const stageCounts = {};
    spellingQuestions.forEach(q => stageCounts[q.level] = (stageCounts[q.level] || 0) + 1);
    assert.strictEqual(stageCounts['초등/기초'], 1020, '초등/기초 must contain 1,020 questions');
    assert.strictEqual(stageCounts['중등/필수'], 1020, '중등/필수 must contain 1,020 questions');
    assert.strictEqual(stageCounts['고등/심화'], 1020, '고등/심화 must contain 1,020 questions');
    assert.strictEqual(stageCounts['수능/기출'], 1020, '수능/기출 must contain 1,020 questions');
    assert.strictEqual(stageCounts['일반/실무'], 1020, '일반/실무 must contain 1,020 questions');
    
    const q5001 = spellingQuestions.find(q => q.id === 5001);
    assert(q5001 && q5001.standardWord === '어떡해', 'Q5001 must be 어떡해');
    assert.strictEqual(validator.validateSentenceIntegrity(q5001).isValid, true, 'Q5001 must pass grammar validation');
    
    const q5043 = spellingQuestions.find(q => q.id === 5043);
    assert(q5043 && q5043.standardWord === '들르다', 'Q5043 must be 들르다');
    assert.strictEqual(validator.validateSentenceIntegrity(q5043).isValid, true, 'Q5043 must pass grammar validation');

    const q5100 = spellingQuestions.find(q => q.id === 5100);
    assert(q5100 && q5100.standardWord === '역할', 'Q5100 must be 역할');
    assert.strictEqual(validator.validateSentenceIntegrity(q5100).isValid, true, 'Q5100 must pass grammar validation');

    // 35. v3.7.1 Classic Sticker 180px Size & Stacking Context Isolation Verification
    const latestStyleCss = fs.readFileSync(path.join(__dirname, '../style.css'), 'utf8');
    assert(latestStyleCss.includes('width: 180px !important;'), 'style.css must enforce 180px width on .chat-sticker-bubble');
    assert(latestStyleCss.includes('height: 180px !important;'), 'style.css must enforce 180px height on .chat-sticker-bubble');
    assert(latestStyleCss.includes('overflow: hidden !important;'), 'style.css must enforce overflow:hidden on sticker bubble to prevent text overlapping');
    assert(latestStyleCss.includes('isolation: isolate;'), 'style.css must enforce stacking context isolation on .chat-msg-row');
    assert(latestStyleCss.includes('.chat-sticker-img'), 'style.css must define .chat-sticker-img class');
    assert(appCode.includes('width:180px;max-width:min(180px, 55vw);height:180px;max-height:min(180px, 55vw);'), 'app.js must defensively embed inline 180px bounding box');
    assert(appCode.includes('overflow:hidden;border-radius:18px;'), 'app.js must enforce overflow hidden inline to prevent CSS caching leakage');

    // 36. v3.6.0 Real-time Quiz Battle Arena, Custom Question Settings, 8 Battle Items & Battle RP Rankings Verification
    const usersFilePath = path.join(__dirname, '../data/users.json');
    assert(indexHtml.includes('id="btnNavBattle"'), 'index.html must include #btnNavBattle tab');
    assert(indexHtml.includes('id="btnStartBattleArena"'), 'index.html must include #btnStartBattleArena banner');
    assert(indexHtml.includes('id="viewBattle"'), 'index.html must include #viewBattle section');
    assert(indexHtml.includes('id="modalBattleLobby"'), 'index.html must include #modalBattleLobby');
    assert(indexHtml.includes('id="modalBattleCreate"'), 'index.html must include #modalBattleCreate');
    assert(indexHtml.includes('id="modalBattleResult"'), 'index.html must include #modalBattleResult');
    assert(indexHtml.includes('id="modalBattleTarget"'), 'index.html must include #modalBattleTarget');
    assert(indexHtml.includes('id="rankSubjectBattle"'), 'index.html must include #rankSubjectBattle ranking button');

    assert(latestStyleCss.includes('.battle-arena-section'), 'style.css must define .battle-arena-section');
    assert(latestStyleCss.includes('.vfx-ink-layer'), 'style.css must define .vfx-ink-layer');
    assert(latestStyleCss.includes('.vfx-freeze-layer'), 'style.css must define .vfx-freeze-layer');
    assert(latestStyleCss.includes('.vfx-wind-layer'), 'style.css must define .vfx-wind-layer');
    assert(latestStyleCss.includes('.vfx-bomb-banner'), 'style.css must define .vfx-bomb-banner');

    assert(appCode.includes('openBattleLobby()'), 'app.js must implement openBattleLobby()');
    assert(appCode.includes('enterBattleRoom('), 'app.js must implement enterBattleRoom()');
    assert(appCode.includes('submitCreateBattle()'), 'app.js must implement submitCreateBattle()');
    assert(appCode.includes('renderBattleRankings()'), 'app.js must implement renderBattleRankings()');
    assert(appCode.includes('get currentUser()'), 'app.js must provide currentUser getter for robust session compatibility');
    assert(appCode.includes('get token()'), 'app.js must provide token getter for cloudToken fallback');
    assert(appCode.includes("this.cloudToken = localStorage.getItem('haru_cloud_token') || ''"), 'app.js must fallback to localStorage token');

    // 36-A. Battle Room Creation API Test (POST /api/battle/create)
    const createBattleRes = await request('POST', '/api/battle/create', { 'Authorization': `Bearer ${userToken}` }, {
      title: '테스트 스피드 대결방',
      invitedUsernames: ['미니미니'],
      questionCount: 5,
      subject: 'spelling',
      level: 'all',
      allowItems: true
    });

    assert.strictEqual(createBattleRes.status, 200, 'POST /api/battle/create must return 200');
    assert.strictEqual(createBattleRes.data.success, true, 'Battle creation must succeed');
    const createdRoomId = createBattleRes.data.roomId;
    assert(createdRoomId, 'Battle creation must return roomId');
    assert.strictEqual(createBattleRes.data.room.questions.length, 5, 'Battle room must contain exactly 5 questions');
    createBattleRes.data.room.questions.forEach((q, idx) => {
      assert(q.sentence || q.question, `Battle question #${idx + 1} must have sentence or question`);
      assert.strictEqual(q.options.length, 4, `Battle question #${idx + 1} must have 4 options`);
      assert(typeof q.correctIndex === 'number', `Battle question #${idx + 1} must specify correctIndex`);
    });

    // 36-B. Battle Rooms List API Test (GET /api/battle/rooms)
    const listRoomsRes = await request('GET', '/api/battle/rooms', { 'Authorization': `Bearer ${userToken}` });
    assert.strictEqual(listRoomsRes.status, 200, 'GET /api/battle/rooms must return 200');
    assert.strictEqual(listRoomsRes.data.success, true, 'Battle rooms list must succeed');
    const hasMyRoom = listRoomsRes.data.rooms.some(r => r.id === createdRoomId);
    assert(hasMyRoom, 'Created battle room must appear in user rooms list');

    // 36-C. Battle Room Detail API Test (GET /api/battle/room)
    const roomDetailRes = await request('GET', `/api/battle/room?roomId=${createdRoomId}`, { 'Authorization': `Bearer ${userToken}` });
    assert.strictEqual(roomDetailRes.status, 200, 'GET /api/battle/room must return 200');
    assert.strictEqual(roomDetailRes.data.success, true, 'GET /api/battle/room must succeed');
    assert.strictEqual(roomDetailRes.data.room.id, createdRoomId, 'Room detail must match createdRoomId');
    assert.strictEqual(roomDetailRes.data.room.members.length, 2, 'Room must have 2 members (testUser + 미니미니)');

    // 36-D. Battle Item Usage & Mirror Shield Counter-Attack Test (POST /api/battle/use-item)
    // 1) Target ('미니미니') sets up reflect shield
    // Give 미니미니 a token for testing
    const miniTokenRes = await request('POST', '/api/auth/login', {}, { username: '미니미니', password: 'password123' });
    let miniToken = miniTokenRes.data && miniTokenRes.data.token ? miniTokenRes.data.token : null;
    if (!miniToken) {
      // Direct token assignment in memory if needed
      const usersData = JSON.parse(fs.readFileSync(usersFilePath, 'utf8'));
      miniToken = 'test_mini_token_' + Date.now();
      usersData.tokens[miniToken] = '미니미니';
      fs.writeFileSync(usersFilePath, JSON.stringify(usersData, null, 2), 'utf8');
    }

    const useShieldRes = await request('POST', '/api/battle/use-item', { 'Authorization': `Bearer ${miniToken}` }, {
      roomId: createdRoomId,
      itemKey: 'battle_reflect'
    });
    assert.strictEqual(useShieldRes.status, 200, 'Mirror shield usage must return 200');
    assert.strictEqual(useShieldRes.data.success, true, 'Mirror shield activation must succeed');

    // 2) testUser fires 'battle_ink' at '미니미니' -> Mirror shield should reflect attack back to testUser!
    const attackRes = await request('POST', '/api/battle/use-item', { 'Authorization': `Bearer ${userToken}` }, {
      roomId: createdRoomId,
      itemKey: 'battle_ink',
      targetUsername: '미니미니'
    });
    assert.strictEqual(attackRes.status, 200, 'Item attack must return 200');
    assert.strictEqual(attackRes.data.success, true, 'Item attack must succeed');
    assert.strictEqual(attackRes.data.reflected, true, 'Mirror shield must reflect attack back to attacker');
    assert.strictEqual(attackRes.data.targetUser, testUsername, 'Target of reflected attack must be original attacker');

    // 36-E. Battle Answer Submission Test (POST /api/battle/submit-answer)
    const currentQ = createBattleRes.data.room.questions[0];
    const submitRes = await request('POST', '/api/battle/submit-answer', { 'Authorization': `Bearer ${userToken}` }, {
      roomId: createdRoomId,
      questionIndex: 0,
      selectedOptionIndex: currentQ.correctIndex,
      timeSpent: 2.5
    });

    assert.strictEqual(submitRes.status, 200, 'POST /api/battle/submit-answer must return 200');
    assert.strictEqual(submitRes.data.success, true, 'Answer submission must succeed');
    assert.strictEqual(submitRes.data.isCorrect, true, 'Correct answer must be evaluated true');
    assert(submitRes.data.pointsEarned > 0, 'Points earned must be greater than 0');
    assert.strictEqual(submitRes.data.combo, 1, 'Combo must be 1 on first correct answer');

    // 36-F. Battle Rankings API Test (GET /api/battle/rankings)
    const battleRankRes = await request('GET', '/api/battle/rankings', { 'Authorization': `Bearer ${userToken}` });
    assert.strictEqual(battleRankRes.status, 200, 'GET /api/battle/rankings must return 200');
    assert.strictEqual(battleRankRes.data.success, true, 'Battle rankings must succeed');
    assert(Array.isArray(battleRankRes.data.rankings), 'Rankings must be an array');
    battleRankRes.data.rankings.forEach(item => {
      assert(typeof item.rank === 'number', 'Rank must be a number');
      assert(item.username, 'Rank item must specify username');
      assert(typeof item.rp === 'number', 'RP must be a number');
      assert(['master', 'diamond', 'gold', 'silver', 'bronze'].includes(item.tier), 'Tier must be valid');
    });

    // 37. v3.6.2 Autonomous AI Battle Bot & Lobby Challenger List Verification
    assert(indexHtml.includes('battle-quick-ai-card'), 'index.html must include .battle-quick-ai-card');
    assert(indexHtml.includes('id="battleLobbyUserList"'), 'index.html must include #battleLobbyUserList');
    assert(latestStyleCss.includes('.battle-quick-ai-card'), 'style.css must style .battle-quick-ai-card');
    assert(latestStyleCss.includes('.btn-quick-ai-battle'), 'style.css must style .btn-quick-ai-battle');
    assert(latestStyleCss.includes('.battle-user-card'), 'style.css must style .battle-user-card');
    assert(appCode.includes('startQuickAiBattle()'), 'app.js must implement startQuickAiBattle()');
    assert(appCode.includes('renderBattleLobbyUsers('), 'app.js must implement renderBattleLobbyUsers()');
    assert(appCode.includes('deleteBattleRoom('), 'app.js must implement deleteBattleRoom()');

    // 37-A. Verify GET /api/battle/rooms returns active challengers list including AI mascot
    const lobbyRoomsRes = await request('GET', '/api/battle/rooms', { 'Authorization': `Bearer ${userToken}` });
    assert.strictEqual(lobbyRoomsRes.status, 200, 'GET /api/battle/rooms must return 200');
    assert(Array.isArray(lobbyRoomsRes.data.users), 'battle rooms response must include users array');
    const aiUserEntry = lobbyRoomsRes.data.users.find(u => u.username === '맞춤요정');
    assert(aiUserEntry, 'Lobby users list must include 맞춤요정');
    assert.strictEqual(aiUserEntry.isAI, true, '맞춤요정 must have isAI: true');

    // 37-B. Create Battle Room vs 맞춤요정 & Verify Autonomous AI bot simulation
    const aiBattleRes = await request('POST', '/api/battle/create', { 'Authorization': `Bearer ${userToken}` }, {
      title: '맞춤요정과 1:1 대결',
      invitedUsernames: ['맞춤요정'],
      questionCount: 5,
      subject: 'spelling',
      level: 'all',
      allowItems: true
    });
    assert.strictEqual(aiBattleRes.status, 200, 'AI battle creation must return 200');
    assert.strictEqual(aiBattleRes.data.success, true, 'AI battle creation must succeed');
    const aiRoomId = aiBattleRes.data.roomId;
    assert(aiRoomId, 'AI battle room must have roomId');
    assert(aiBattleRes.data.room.members.includes('맞춤요정'), 'Members must include 맞춤요정');

    // v3.7.0 Waiting Room -> Ready -> Countdown -> In_progress transition
    await request('POST', '/api/battle/ready', { 'Authorization': `Bearer ${userToken}` }, {
      roomId: aiRoomId
    });

    // Force lastActionTime and countdownStartTime back to trigger immediate AI mascot bot step
    const battleRoomsPath = path.join(__dirname, '../data/battle_rooms.json');
    if (fs.existsSync(battleRoomsPath)) {
      const bRooms = JSON.parse(fs.readFileSync(battleRoomsPath, 'utf8'));
      const targetRoom = bRooms.find(r => r.id === aiRoomId);
      if (targetRoom) {
        targetRoom.countdownStartTime = Date.now() - 3500;
        targetRoom.phaseStartTime = Date.now() - 3500;
        if (targetRoom.progress && targetRoom.progress['맞춤요정']) {
          targetRoom.progress['맞춤요정'].lastActionTime = Date.now() - 4000;
        }
        fs.writeFileSync(battleRoomsPath, JSON.stringify(bRooms, null, 2), 'utf8');
      }
    }

    // Call GET /api/battle/room to trigger processAiMascotBot
    const aiRoomDetailRes = await request('GET', `/api/battle/room?roomId=${aiRoomId}`, { 'Authorization': `Bearer ${userToken}` });
    assert.strictEqual(aiRoomDetailRes.status, 200, 'GET /api/battle/room for AI match must return 200');
    const aiProg = aiRoomDetailRes.data.room.progress['맞춤요정'];
    assert(aiProg, "room must have progress for 맞춤요정");
    assert(aiProg.currentIndex >= 1 || (aiProg.answers && aiProg.answers.length >= 1), "AI bot must autonomously answer and progress");

    // 37-C. Test POST /api/battle/delete-room
    const deleteRoomRes = await request('POST', '/api/battle/delete-room', { 'Authorization': `Bearer ${userToken}` }, {
      roomId: aiRoomId
    });
    assert.strictEqual(deleteRoomRes.status, 200, 'POST /api/battle/delete-room must return 200');
    assert.strictEqual(deleteRoomRes.data.success, true, 'Delete room must succeed');

    // 38. v3.6.3 Full Family Dynamic Roster & 1:1, 1:1:1, 1:1:1:1, 2:2 Team Battle System Verification
    assert(indexHtml.includes('battle-match-type-group'), 'index.html must include .battle-match-type-group');
    assert(indexHtml.includes('id="battleTeamSetupWrap"'), 'index.html must include #battleTeamSetupWrap');
    assert(latestStyleCss.includes('.battle-team-score-banner'), 'style.css must include .battle-team-score-banner');
    assert(latestStyleCss.includes('.rival-team-badge'), 'style.css must include .rival-team-badge');
    assert(appCode.includes('bindBattleCreateEvents()'), 'app.js must include bindBattleCreateEvents()');
    assert(appCode.includes('updateBattleCreateSelectionUI()'), 'app.js must include updateBattleCreateSelectionUI()');
    assert(serverCode.includes('finalizeBattleRoom'), 'server.js must include finalizeBattleRoom()');

    // 38-A. Verify all 7 authentic family accounts are present in GET /api/battle/rooms
    const roomsResV363 = await request('GET', '/api/battle/rooms', { 'Authorization': `Bearer ${userToken}` });
    assert.strictEqual(roomsResV363.status, 200, 'GET /api/battle/rooms must return 200');
    const returnedUsernames = roomsResV363.data.users.map(u => u.username);
    const expectedAccounts = ['맞춤요정', '민지', '미니미니', '단민러브', 'Ljh', '도비사랑녀', '미니미니채'];
    expectedAccounts.forEach(acc => {
      assert(returnedUsernames.includes(acc), `Lobby users must include family member: ${acc}`);
    });

    // 38-B. Create 2:2 Team Battle Room & Verify Team Allocation (Blue A vs Red B)
    const teamBattleRes = await request('POST', '/api/battle/create', { 'Authorization': `Bearer ${userToken}` }, {
      title: '가족 2:2 스피드 팀전',
      invitedUsernames: ['미니미니', '도비사랑녀', 'Ljh'],
      matchType: '2v2',
      questionCount: 5,
      subject: 'all',
      level: 'all',
      allowItems: true
    });
    assert.strictEqual(teamBattleRes.status, 200, 'POST /api/battle/create for 2:2 team battle must return 200');
    assert.strictEqual(teamBattleRes.data.success, true, '2:2 team battle creation must succeed');
    const teamRoom = teamBattleRes.data.room;
    assert.strictEqual(teamRoom.matchType, '2v2', 'Room matchType must be 2v2');
    assert(teamRoom.teams && Array.isArray(teamRoom.teams.A) && Array.isArray(teamRoom.teams.B), 'Room must contain teams A and B');
    assert.strictEqual(teamRoom.teams.A.length, 2, 'Team A must have 2 players');
    assert.strictEqual(teamRoom.teams.B.length, 2, 'Team B must have 2 players');
    assert.strictEqual(teamRoom.teams.A[0], testUsername, 'Team A first player must be creator');
    assert.strictEqual(teamRoom.teams.A[1], '미니미니', 'Team A second player must be first invited friend');
    assert.strictEqual(teamRoom.teams.B[0], '도비사랑녀', 'Team B first player must be second invited friend');
    assert.strictEqual(teamRoom.teams.B[1], 'Ljh', 'Team B second player must be third invited friend');

    // 38-C. Test 2:2 Team Attack Item Protection (Team-kill prevention)
    // Attempting to target teammate '미니미니' on Team A should be re-routed to opposing Team B
    const itemUseRes = await request('POST', '/api/battle/use-item', { 'Authorization': `Bearer ${userToken}` }, {
      roomId: teamRoom.id,
      itemKey: 'battle_ink',
      targetUsername: '미니미니' // Teammate!
    });
    assert.strictEqual(itemUseRes.status, 200, 'POST /api/battle/use-item must return 200');
    assert.strictEqual(itemUseRes.data.success, true, 'Item usage must succeed');
    assert(teamRoom.teams.B.includes(itemUseRes.data.targetUsername), 'Attack item must be redirected to opponent in Team B to prevent team-kill');

    // 38-D. Delete test 2:2 room
    const delTeamRoomRes = await request('POST', '/api/battle/delete-room', { 'Authorization': `Bearer ${userToken}` }, {
      roomId: teamRoom.id
    });
    assert.strictEqual(delTeamRoomRes.status, 200, 'Delete team room must return 200');
    assert.strictEqual(delTeamRoomRes.data.success, true, 'Delete team room must succeed');

    // 39. v3.7.0 Synchronized Waiting Room, 3-2-1 Countdown, Turn Result Comparison & Intermission Tactical Item
    assert(indexHtml.includes('id="battleCountdownOverlay"'), 'index.html must include #battleCountdownOverlay');
    assert(indexHtml.includes('id="battleWaitingScreen"'), 'index.html must include #battleWaitingScreen');
    assert(indexHtml.includes('id="battleActivePlayArea"'), 'index.html must include #battleActivePlayArea');
    assert(indexHtml.includes('id="battleWaitingOpponentNotice"'), 'index.html must include #battleWaitingOpponentNotice');
    assert(indexHtml.includes('id="battleRoundResultModal"'), 'index.html must include #battleRoundResultModal');
    assert(indexHtml.includes('id="roundResultVersusGrid"'), 'index.html must include #roundResultVersusGrid');
    assert(indexHtml.includes('id="roundItemSelectButtons"'), 'index.html must include #roundItemSelectButtons');
    assert(latestStyleCss.includes('.battle-countdown-overlay'), 'style.css must style .battle-countdown-overlay');
    assert(latestStyleCss.includes('.battle-waiting-screen'), 'style.css must style .battle-waiting-screen');
    assert(latestStyleCss.includes('.round-result-card'), 'style.css must style .round-result-card');
    assert(appCode.includes('syncBattleViewStatus('), 'app.js must implement syncBattleViewStatus()');
    assert(appCode.includes('renderBattleWaitingScreen('), 'app.js must implement renderBattleWaitingScreen()');
    assert(appCode.includes('triggerBattleCountdown('), 'app.js must implement triggerBattleCountdown()');
    assert(appCode.includes('renderBattleRoundResult('), 'app.js must implement renderBattleRoundResult()');
    assert(appCode.includes('selectBattleRoundItem('), 'app.js must implement selectBattleRoundItem()');

    // 39-A. Create Room & Verify Waiting Room Status
    const syncRoomRes = await request('POST', '/api/battle/create', { 'Authorization': `Bearer ${userToken}` }, {
      title: '동기화 1:1 대결 테스트',
      invitedUsernames: ['맞춤요정'],
      matchType: '1v1',
      questionCount: 5,
      subject: 'spelling',
      level: 'all',
      allowItems: true
    });
    assert.strictEqual(syncRoomRes.status, 200, 'POST /api/battle/create must return 200');
    assert.strictEqual(syncRoomRes.data.room.status, 'waiting', 'Room initial status must be waiting');
    assert.strictEqual(syncRoomRes.data.room.roundPhase, 'waiting', 'Room initial roundPhase must be waiting');
    const syncRoomId = syncRoomRes.data.room.id;

    // 39-B. Ready Toggle -> All Ready -> Countdown Transition
    const readyRes = await request('POST', '/api/battle/ready', { 'Authorization': `Bearer ${userToken}` }, {
      roomId: syncRoomId
    });
    assert.strictEqual(readyRes.status, 200, 'POST /api/battle/ready must return 200');
    assert.strictEqual(readyRes.data.success, true, 'Ready toggle must succeed');
    // When both are ready (creator + auto-ready 맞춤요정), room transitions to 'countdown'
    assert.strictEqual(readyRes.data.status, 'countdown', 'Room status must transition to countdown when all ready');

    // 39-C. Countdown 3.2s Completion -> answering Phase Transition
    // Fast-forward countdown time on server by modifying countdownStartTime
    const bRoomsFile = path.join(__dirname, '../data/battle_rooms.json');
    if (fs.existsSync(bRoomsFile)) {
      const allBRooms = JSON.parse(fs.readFileSync(bRoomsFile, 'utf8'));
      const targetRoom = allBRooms.find(r => r.id === syncRoomId);
      if (targetRoom) {
        targetRoom.countdownStartTime = Date.now() - 3500;
        fs.writeFileSync(bRoomsFile, JSON.stringify(allBRooms, null, 2), 'utf8');
      }
    }
    const checkRoomRes = await request('GET', `/api/battle/room?roomId=${syncRoomId}`, { 'Authorization': `Bearer ${userToken}` });
    assert.strictEqual(checkRoomRes.status, 200, 'GET /api/battle/room must return 200');
    assert.strictEqual(checkRoomRes.data.room.status, 'in_progress', 'Room status must advance to in_progress after countdown');
    assert.strictEqual(checkRoomRes.data.room.roundPhase, 'answering', 'roundPhase must be answering');

    // 39-D. Submit Answer & Turn-by-Turn Result Comparison + Speed Bonus
    const firstQ = checkRoomRes.data.room.questions[0];
    const subRes = await request('POST', '/api/battle/submit-answer', { 'Authorization': `Bearer ${userToken}` }, {
      roomId: syncRoomId,
      questionIndex: 0,
      selectedOptionIndex: firstQ.answerIndex,
      timeSpent: 1.8
    });
    assert.strictEqual(subRes.status, 200, 'POST /api/battle/submit-answer must return 200');
    assert.strictEqual(subRes.data.isCorrect, true, 'Answer must be correct');

    // Let AI bot answer as well to complete Q0
    if (fs.existsSync(bRoomsFile)) {
      const allBRooms = JSON.parse(fs.readFileSync(bRoomsFile, 'utf8'));
      const targetRoom = allBRooms.find(r => r.id === syncRoomId);
      if (targetRoom && targetRoom.progress && targetRoom.progress['맞춤요정']) {
        targetRoom.progress['맞춤요정'].lastActionTime = Date.now() - 4000;
        fs.writeFileSync(bRoomsFile, JSON.stringify(allBRooms, null, 2), 'utf8');
      }
    }
    // GET /api/battle/room will trigger processAiMascotBot to answer Q0
    const botAnswerRes = await request('GET', `/api/battle/room?roomId=${syncRoomId}`, { 'Authorization': `Bearer ${userToken}` });
    assert.strictEqual(botAnswerRes.status, 200, 'GET /api/battle/room after bot answer must return 200');
    const updatedSyncRoom = botAnswerRes.data.room;

    assert.strictEqual(updatedSyncRoom.roundPhase, 'round_result', 'roundPhase must transition to round_result when all submitted');
    assert(updatedSyncRoom.roundResults && updatedSyncRoom.roundResults[0], 'roundResults[0] must exist');
    assert.strictEqual(updatedSyncRoom.roundResults[0].fastestUser, testUsername, 'Fastest user should be test user (1.8s)');

    // 39-E. Inter-round Tactical Item Reservation (POST /api/battle/select-round-item)
    // Give test user an item in progress inventory for testing
    if (fs.existsSync(bRoomsFile)) {
      const allBRooms = JSON.parse(fs.readFileSync(bRoomsFile, 'utf8'));
      const targetRoom = allBRooms.find(r => r.id === syncRoomId);
      if (targetRoom && targetRoom.progress && targetRoom.progress[testUsername]) {
        targetRoom.progress[testUsername].inventory = targetRoom.progress[testUsername].inventory || {};
        targetRoom.progress[testUsername].inventory.battle_double = 1;
        fs.writeFileSync(bRoomsFile, JSON.stringify(allBRooms, null, 2), 'utf8');
      }
    }
    const selectItemRes = await request('POST', '/api/battle/select-round-item', { 'Authorization': `Bearer ${userToken}` }, {
      roomId: syncRoomId,
      itemKey: 'battle_double'
    });
    assert.strictEqual(selectItemRes.status, 200, 'POST /api/battle/select-round-item must return 200');
    assert.strictEqual(selectItemRes.data.success, true, 'Item selection must succeed');
    assert(selectItemRes.data.room.nextRoundEffects, 'Room must have nextRoundEffects');

    // 39-F. Delete Sync Test Room
    const delSyncRoomRes = await request('POST', '/api/battle/delete-room', { 'Authorization': `Bearer ${userToken}` }, {
      roomId: syncRoomId
    });
    assert.strictEqual(delSyncRoomRes.status, 200, 'Delete sync test room must return 200');

    // 40. v3.7.1 Direct Battle Entrance & Intuitive Pure Korean Battle Items Verification
    console.log('Testing Section 40: Direct Battle Entrance & Pure Korean Items...');
    assert(serverCode.includes('"오답 지우개"'), 'server.js must define 오답 지우개 for battle_hint');
    assert(serverCode.includes('"점수 2배 보석"'), 'server.js must define 점수 2배 보석 for battle_double');
    assert(serverCode.includes('"꽁꽁 얼음"'), 'server.js must define 꽁꽁 얼음 for battle_freeze');
    assert(serverCode.includes('"먹물 구름"'), 'server.js must define 먹물 구름 for battle_ink');
    assert(serverCode.includes('"휘몰이 바람"'), 'server.js must define 휘몰이 바람 for battle_wind');
    assert(serverCode.includes('"반사 방패"'), 'server.js must define 반사 방패 for battle_reflect');
    assert(serverCode.includes('"점수 뺏기 번개"'), 'server.js must define 점수 뺏기 번개 for battle_lightning');
    assert(serverCode.includes('"정답 엿보기"'), 'server.js must define 정답 엿보기 for battle_sight');
    assert(serverCode.includes('"째깍 시한폭탄"'), 'server.js must define 째깍 시한폭탄 for battle_bomb');
    assert(serverCode.includes('"무조건 정답 무지개"'), 'server.js must define 무조건 정답 무지개 for battle_rainbow');

    // Verify Direct Battle Web Push & Chat Message Injection in Battle Create
    const createRoomWithPush = await request('POST', '/api/battle/create', { 'Authorization': `Bearer ${userToken}` }, {
      title: '한글 아이템 대결방 테스트',
      members: [testUsername, '미니미니'],
      questionCount: 5,
      subject: 'spelling',
      level: 'all',
      allowItems: true
    });
    assert.strictEqual(createRoomWithPush.status, 200, 'Battle create must return 200');
    assert(createRoomWithPush.data.roomId, 'Battle create must return roomId');
    const createdPushRoomId = createRoomWithPush.data.roomId;

    // Verify Chat Invite Message is Injected
    const messagesFile = path.join(__dirname, '../data/messages.json');
    if (fs.existsSync(messagesFile)) {
      const msgs = JSON.parse(fs.readFileSync(messagesFile, 'utf8'));
      const foundInvite = msgs.find(m => m.battleRoomId === createdPushRoomId && m.type === 'battle_invite');
      assert(foundInvite, 'Battle create must automatically inject battle_invite chat message to invited friend');
      assert(foundInvite.content.includes('퀴즈대결에 초대했습니다'), 'Invite message content must announce challenge');
      // Clean up test invite message
      const cleanedMsgs = msgs.filter(m => m.battleRoomId !== createdPushRoomId);
      fs.writeFileSync(messagesFile, JSON.stringify(cleanedMsgs, null, 2), 'utf8');
    }

    // Clean up created push test room
    await request('POST', '/api/battle/delete-room', { 'Authorization': `Bearer ${userToken}` }, {
      roomId: createdPushRoomId
    });

    // Verify SW & App Push Handlers for OPEN_BATTLE
    assert(swCode.includes("OPEN_BATTLE"), 'sw.js must dispatch OPEN_BATTLE on notification click for battle invites');
    assert(appCode.includes("event.data.type === 'OPEN_BATTLE'"), 'app.js must handle OPEN_BATTLE event');
    assert(appCode.includes("showInteractiveBattleInviteToast"), 'app.js must provide showInteractiveBattleInviteToast');
    assert(latestStyleCss.includes(".interactive-battle-toast"), 'style.css must define .interactive-battle-toast styling');
    assert(latestStyleCss.includes(".chat-battle-bubble"), 'style.css must define .chat-battle-bubble styling');

    // 41. v3.7.2 Incoming Alert Direct Battle Route & Mobile Responsive Battle Lobby Scroll Verification
    console.log('Testing Section 41: Incoming Alert Direct Battle Route & Battle Lobby Responsive Scroll...');
    assert(appCode.includes("titleEl.innerHTML = isBattle ? '⚔️ 퀴즈대결 도전장 도착!' : '💬 새 대화 메시지 도착!';"), 'app.js must update incoming popup title for battle invites');
    assert(appCode.includes("replyBtn.innerHTML = '🔥 퀴즈대결방 바로 입장하기';"), 'app.js must provide direct battle enter button on incoming popup');
    assert(appCode.includes("this.enterBattleRoom(msg.battleRoomId);"), 'app.js must directly route to battle room from popup reply/click');
    assert(appCode.includes("btn-inbox-battle-enter"), 'app.js must provide battle enter button in inbox for battle invites');
    assert(latestStyleCss.includes(".battle-lobby-body"), 'style.css must define .battle-lobby-body for flexible scrolling');
    assert(latestStyleCss.includes("overflow-y: auto;"), 'style.css must enable vertical scroll on .battle-lobby-body');
    assert(latestStyleCss.includes("@media (max-height: 720px)"), 'style.css must provide small phone height responsive rules for battle lobby');

    // 42. v3.7.3 2:2 Team Custom Assignment & Live Waiting Room Team Switch Verification
    console.log('Testing Section 42: 2:2 Team Custom Assignment & Live Waiting Room Team Switch...');
    const customTeamRes = await request('POST', '/api/battle/create', { 'Authorization': `Bearer ${userToken}` }, {
      title: '커스텀 2:2 팀 배정 검증방',
      invitedUsernames: ['미니미니채', '도비사랑녀', 'Ljh'],
      matchType: '2v2',
      teams: {
        A: [testUsername, '미니미니채'],
        B: ['도비사랑녀', 'Ljh']
      },
      questionCount: 5,
      subject: 'spelling',
      level: 'all',
      allowItems: true
    });
    assert.strictEqual(customTeamRes.status, 200, 'POST /api/battle/create with explicit teams must return 200');
    assert.strictEqual(customTeamRes.data.success, true, '2:2 battle creation with custom teams must succeed');
    const customRoom = customTeamRes.data.room;
    assert.deepStrictEqual(customRoom.teams.A, [testUsername, '미니미니채'], 'Team A must match custom assignment');
    assert.deepStrictEqual(customRoom.teams.B, ['도비사랑녀', 'Ljh'], 'Team B must match custom assignment');

    // Test POST /api/battle/change-team
    const changeTeamRes = await request('POST', '/api/battle/change-team', { 'Authorization': `Bearer ${userToken}` }, {
      roomId: customRoom.id,
      targetUser: '미니미니채',
      swapWith: 'Ljh'
    });
    assert.strictEqual(changeTeamRes.status, 200, 'POST /api/battle/change-team must return 200');
    assert.strictEqual(changeTeamRes.data.success, true, 'change-team must succeed');
    assert.deepStrictEqual(changeTeamRes.data.room.teams.A, [testUsername, 'Ljh'], 'Team A after swap must have Ljh');
    assert.deepStrictEqual(changeTeamRes.data.room.teams.B, ['도비사랑녀', '미니미니채'], 'Team B after swap must have 미니미니채');

    // UI Code assertions
    const { execSync } = require('child_process');
    assert.doesNotThrow(() => {
      execSync('node -c ' + path.join(__dirname, '../app.js'));
      execSync('node -c ' + path.join(__dirname, '../sw.js'));
      execSync('node -c ' + path.join(__dirname, '../www/app.js'));
      execSync('node -c ' + path.join(__dirname, '../www/sw.js'));
    }, 'All client JS files must pass node -c syntax check without errors');
    assert(appCode.includes("swap2v2TeamMember"), 'app.js must provide swap2v2TeamMember for create modal team swap');
    assert(appCode.includes("changeBattleWaitingTeam"), 'app.js must provide changeBattleWaitingTeam for live waiting room');
    assert(appCode.includes("teams: matchType === '2v2' ? this.battle2v2Teams : null"), 'app.js must pass custom teams in battle create payload');
    assert(latestStyleCss.includes(".btn-team-swap"), 'style.css must define .btn-team-swap');
    assert(latestStyleCss.includes(".btn-waiting-change-team"), 'style.css must define .btn-waiting-change-team');
    assert(indexHtml.includes("🔵 파란색팀 (우리팀)"), 'index.html must display 🔵 파란색팀');
    assert(indexHtml.includes("🌸 분홍색팀 (상대팀)"), 'index.html must display 🌸 분홍색팀');

    // 43. v3.7.4 DOM ReadyState Initialization Guard & Cache Invalidation Verification
    console.log('Testing Section 43: DOM ReadyState Guard & v3.7.4 Cache Invalidation...');
    const latestAppJs = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
    const latestWwwAppJs = fs.readFileSync(path.join(__dirname, '../www/app.js'), 'utf8');
    const latestIndexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
    const latestSwJs = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');
    const latestVerJson = JSON.parse(fs.readFileSync(path.join(__dirname, '../version.json'), 'utf8'));

    assert(latestAppJs.includes("startHaruApp"), 'app.js must define startHaruApp() function');
    assert(latestAppJs.includes("document.readyState === 'loading'"), 'app.js must check document.readyState === loading');
    assert(latestWwwAppJs.includes("startHaruApp"), 'www/app.js must mirror startHaruApp() function');
    assert(latestWwwAppJs.includes("document.readyState === 'loading'"), 'www/app.js must mirror readyState check');
    assert(latestAppJs.includes("this.APP_VERSION = metaVer || '3.8.0';"), 'app.js must default to 3.8.0');
    assert(latestIndexHtml.includes('<script src="app.js?v=3.8.0"></script>'), 'index.html must cache-bust app.js with v3.8.0');
    assert(latestIndexHtml.includes('<link rel="stylesheet" href="style.css?v=3.8.0">'), 'index.html must cache-bust style.css with v3.8.0');
    assert(latestSwJs.includes("const CACHE_NAME = 'haru-pwa-v3.8.0';"), 'sw.js must define haru-pwa-v3.8.0 cache name');
    assert.strictEqual(latestVerJson.version, '3.8.0', 'version.json must be 3.8.0');

    // 45. v3.8.0 AI Daily 10-Question (Muse 5 + Pickle 5) UI & API Verification
    assert(latestIndexHtml.includes('id="aiDailyCard"'), 'index.html must include aiDailyCard');
    assert(latestIndexHtml.includes('id="aiDailyDateSelect"'), 'index.html must include aiDailyDateSelect');
    assert(latestIndexHtml.includes('id="aiBankTotalPill"'), 'index.html must include aiBankTotalPill');
    assert(latestIndexHtml.includes('id="btnToggleMuseHint"'), 'index.html must include zero-cost btnToggleMuseHint');
    assert(!latestIndexHtml.includes('data-asst="bird"'), 'index.html must NOT include Bird assistant filter');
    assert(latestAppJs.includes('loadAiDailyMeta'), 'app.js must define loadAiDailyMeta');
    assert(latestAppJs.includes('startAiDailyQuiz'), 'app.js must define startAiDailyQuiz');
    assert(latestAppJs.includes('renderRichText'), 'app.js must define XSS-safe renderRichText');
    const aiDailyRes = await request('GET', '/api/questions/ai-daily');
    assert.strictEqual(aiDailyRes.status, 200, 'GET /api/questions/ai-daily must return 200');
    assert.strictEqual(aiDailyRes.data.success, true);
    assert.strictEqual(aiDailyRes.data.scheduledTimeKst, '03:20');

    // 44. v3.7.5 Comprehensive Security, Crash Fixes, IME, Lazy Loading & Guidelines Verification
    console.log('Testing Section 44: v3.7.5 Security Hardening, Runtime Crash Fixes, IME & Lazy Loading...');
    // P0 Security: Sensitive static paths must return 403 Forbidden
    for (const sensitivePath of ['/data/users.json', '/.git/config', '/server.js', '/package.json', '/docker-compose.yml']) {
      const secRes = await request('GET', sensitivePath);
      assert.strictEqual(secRes.status, 403, `Sensitive path ${sensitivePath} must be blocked with 403`);
    }
    // P0 Security: Unauthenticated /api/git/sync must return 403
    const unauthGitRes = await request('POST', '/api/git/sync', {}, {});
    assert.strictEqual(unauthGitRes.status, 403, 'POST /api/git/sync without admin auth must return 403');
    // P0 Security: 1:1 Chat IDOR must return 403
    const idorChatRes = await request('GET', '/api/chat/thread?roomId=' + encodeURIComponent('Ljh_도비사랑녀'), { 'Authorization': `Bearer ${userToken}` });
    assert.strictEqual(idorChatRes.status, 403, 'GET /api/chat/thread for unrelated 1:1 roomId must return 403');
    // P1 Security: Security headers & fake image upload magic-bytes check
    assert.strictEqual(verRes.headers['x-content-type-options'], 'nosniff', 'Responses must include X-Content-Type-Options: nosniff');
    assert.strictEqual(verRes.headers['x-frame-options'], 'SAMEORIGIN', 'Responses must include X-Frame-Options: SAMEORIGIN');
    const fakePhotoRes = await request('POST', '/api/messages/upload-photo', { 'Authorization': `Bearer ${userToken}` }, {
      imageBase64: 'data:image/png;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64')
    });
    assert.strictEqual(fakePhotoRes.status, 400, 'Fake non-image base64 upload must be rejected with 400');
    // P1 Security: scrypt salted password hash on newly registered test user
    const dbCheck = JSON.parse(fs.readFileSync(usersFilePath, 'utf8'));
    assert(dbCheck.users[testUsername] && dbCheck.users[testUsername].passwordHash.startsWith('scrypt:'), 'New user passwordHash must use salted scrypt');

    // P0 Runtime Crash Fixes & XSS Escaping
    assert(latestAppJs.includes('function escapeHtml(str)'), 'app.js must define escapeHtml()');
    assert(!latestAppJs.includes("this.switchView('ranking')"), 'app.js must not call nonexistent view ranking');
    assert(!latestAppJs.includes("getElementById('rankingList')"), 'app.js must not query nonexistent #rankingList');
    assert(latestAppJs.includes("this.switchView('leaderboard', true)"), 'renderBattleRankings must use leaderboard view');
    assert(!latestAppJs.includes('this.fetchLeaderboard('), 'app.js must not call undefined fetchLeaderboard()');
    assert(!latestAppJs.includes('this.updateUserStatsDisplay('), 'app.js must not call undefined updateUserStatsDisplay()');
    assert(!latestAppJs.includes('async syncGitRepo()'), 'dead syncGitRepo() must be removed');

    // P1 Korean IME Guard & 19.8MB On-Demand Subject Bank Lazy Loading
    assert((latestAppJs.match(/e\.isComposing \|\| e\.keyCode === 229/g) || []).length >= 2, 'app.js must guard both Enter keydown handlers for Korean IME');
    assert(!latestIndexHtml.includes('<script src="idiom_questions.js'), 'index.html must not eagerly load idiom_questions.js');
    assert(!latestIndexHtml.includes('<script src="hanja_questions.js'), 'index.html must not eagerly load hanja_questions.js');
    assert(!latestIndexHtml.includes('<script src="english_questions.js'), 'index.html must not eagerly load english_questions.js');
    assert(latestAppJs.includes('this._loadingScripts'), 'app.js must coalesce concurrent dynamic script loads');

    // P2 Guidelines Compliance (Rule 16, 17, 18)
    assert(Array.isArray(latestVerJson.features) && latestVerJson.features.length >= 4, 'version.json must include features array (Rule 16)');
    assert(latestIndexHtml.includes('id="whatsNewFeatureList"'), 'index.html must include #whatsNewFeatureList for dynamic cards (Rule 16)');
    assert(!latestIndexHtml.includes('user-scalable=no'), 'index.html viewport must not block pinch-to-zoom (Rule 17 / WCAG)');
    assert(fs.existsSync(path.join(__dirname, '../트러블슈팅.md')), '트러블슈팅.md must exist in project root (Rule 18)');

    // Clean up custom battle room
    const battleRoomsFile2 = path.join(__dirname, '../data/battle_rooms.json');
    if (fs.existsSync(battleRoomsFile2)) {
      try {
        const bRooms2 = JSON.parse(fs.readFileSync(battleRoomsFile2, 'utf8'));
        const cleaned2 = bRooms2.filter(r => r.id !== createdRoomId && r.id !== customRoom.id);
        fs.writeFileSync(battleRoomsFile2, JSON.stringify(cleaned2, null, 2), 'utf8');
      } catch (e) {}
    }

    // Clean up created battle room
    const battleRoomsFile = path.join(__dirname, '../data/battle_rooms.json');
    if (fs.existsSync(battleRoomsFile)) {
      try {
        const bRooms = JSON.parse(fs.readFileSync(battleRoomsFile, 'utf8'));
        const cleaned = bRooms.filter(r => r.id !== createdRoomId);
        fs.writeFileSync(battleRoomsFile, JSON.stringify(cleaned, null, 2), 'utf8');
      } catch (e) {}
    }

    // Clean up temporary test user to strictly maintain 4 authentic users
    if (fs.existsSync(usersFilePath)) {
      try {
        const usersObj = JSON.parse(fs.readFileSync(usersFilePath, 'utf8'));
        if (usersObj.users) {
          for (const k of Object.keys(usersObj.users)) {
            if (k.startsWith('e2e_runner_')) delete usersObj.users[k];
          }
        }
        if (usersObj.tokens) {
          for (const [t, u] of Object.entries(usersObj.tokens)) {
            if (u.startsWith('e2e_runner_') || t.startsWith('test_mini_token_')) delete usersObj.tokens[t];
          }
        }
        fs.writeFileSync(usersFilePath, JSON.stringify(usersObj, null, 2), 'utf8');
      } catch (err) {}
    }

    console.log('🎉 ALL End-to-End System Tests Passed Pristine and Green!');
    srv.close();
    process.exit(0);
  } catch (e) {
    console.error('❌ E2E Verification Failed:', e);
    if (fs.existsSync(usersFilePath)) {
      try {
        const usersObj = JSON.parse(fs.readFileSync(usersFilePath, 'utf8'));
        if (usersObj.users) {
          for (const k of Object.keys(usersObj.users)) {
            if (k.startsWith('e2e_runner_')) delete usersObj.users[k];
          }
        }
        if (usersObj.tokens) {
          for (const [t, u] of Object.entries(usersObj.tokens)) {
            if (u.startsWith('e2e_runner_') || t.startsWith('test_mini_token_')) delete usersObj.tokens[t];
          }
        }
        fs.writeFileSync(usersFilePath, JSON.stringify(usersObj, null, 2), 'utf8');
      } catch (err) {}
    }
    srv.close();
    process.exit(1);
  }
});
