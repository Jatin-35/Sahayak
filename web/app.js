/* Sahayak: browser voice prototype. No keys, no backend, no build step.
 * Voice in:  Chrome SpeechRecognition (hi-IN).  Voice out: speechSynthesis (hi-IN).
 * Digits (pincode, phone, reference number) are keypad-only on purpose.
 * Everything saved stays in this browser (localStorage). */
(function () {
  'use strict';
  const L = window.SahayakLogic;
  const $ = (id) => document.getElementById(id);
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const synth = window.speechSynthesis || null;
  const KEY = 'sahayak.v1';
  const PANELS = ['panel-cats', 'panel-summary', 'panel-edit', 'panel-keypad', 'panel-done'];

  const S = {
    token: 0, speakGen: 0, pending: null, queued: null, recog: null, micBlocked: false, noMic: false,
    digits: null, current: null, lastId: null, sdigits: '', view: 'file',
  };

  // ---------- storage -----------------------------------------------------
  let mem = null;
  function seed() {
    const now = Date.now();
    return [
      { id: '100233', category: 'electricity', ward: 'वार्ड 2', since: '2 दिन से', scope: 'सिर्फ एक घर', pin: '110001', phone: '9000000003', createdAt: new Date(now - 3600e3).toISOString(), demo: true },
      { id: '100232', category: 'road', ward: 'वार्ड 9, बाज़ार के पास', since: '1 हफ्ते से', scope: 'पूरी गली/मोहल्ला', pin: '110001', phone: '9000000002', createdAt: new Date(now - 26 * 3600e3).toISOString(), demo: true },
      { id: '100231', category: 'water', ward: 'वार्ड 4', since: '3 दिन से', scope: 'पूरी गली/मोहल्ला', pin: '110001', phone: '9000000001', createdAt: new Date(now - 50 * 3600e3).toISOString(), demo: true },
    ];
  }
  function load() {
    if (mem) return mem;
    try { const raw = localStorage.getItem(KEY); if (raw) { mem = JSON.parse(raw); return mem; } } catch (e) { /* storage blocked */ }
    mem = seed(); persist(); return mem;
  }
  function persist() { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) { /* keep in memory */ } }
  function addComplaint(c) { load().unshift(c); persist(); }

  // ---------- small DOM helpers -------------------------------------------
  function show(id, on) { $(id).hidden = !on; }
  function hideAllPanels() { PANELS.forEach((p) => show(p, false)); }
  function addBubble(kind, text, sub) {
    const d = document.createElement('div');
    d.className = 'bubble ' + kind;
    d.textContent = text;
    if (sub) { const s = document.createElement('small'); s.textContent = sub; d.appendChild(s); }
    $('chat').appendChild(d);
    d.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function setLive(text, listening) {
    const el = $('live');
    el.textContent = text || '';
    el.className = 'live' + (listening ? ' listening' : '');
  }
  function setListening(on) {
    if (on) setLive('सुन रहा हूँ… बोलिए · Listening…', true);
    else if ($('live').classList.contains('listening')) setLive('');
  }
  function warn(hi) { const w = $('support-warn'); w.textContent = hi; w.hidden = !hi; }

  // ---------- speech out ---------------------------------------------------
  function hindiVoice() {
    if (!synth) return null;
    const v = synth.getVoices();
    return v.find((x) => x.lang === 'hi-IN') || v.find((x) => /^hi/i.test(x.lang)) || null;
  }
  function speak(text) {
    return new Promise((res) => {
      if (!synth || !$('speak-toggle').checked) { res(); return; }
      const gen = ++S.speakGen;
      synth.cancel();
      const parts = text.split(/(?<=[।.?!])\s*/).filter(Boolean);
      let i = 0;
      const next = () => {
        if (gen !== S.speakGen || i >= parts.length) { res(); return; }
        const u = new SpeechSynthesisUtterance(parts[i++]);
        u.lang = 'hi-IN';
        const v = hindiVoice(); if (v) u.voice = v;
        u.rate = 0.9;
        let done = false;
        const fin = () => { if (done) return; done = true; clearTimeout(t); next(); };
        const t = setTimeout(fin, 3000 + u.text.length * 120);
        u.onend = fin; u.onerror = fin;
        synth.speak(u);
      };
      next();
    });
  }
  function cutSpeech() { S.speakGen++; if (synth) synth.cancel(); }

  // ---------- speech in ----------------------------------------------------
  function stopRecog() {
    if (S.recog) { S.recog._cancel(); try { S.recog.abort(); } catch (e) { /* ignore */ } S.recog = null; }
    setListening(false);
  }
  function startRecog(onFinal, onFail) {
    let r;
    try { r = new SR(); } catch (e) { onFail(); return; }
    S.recog = r;
    r.lang = 'hi-IN'; r.interimResults = true; r.maxAlternatives = 1; r.continuous = false;
    let finalT = '', lastAll = '', heard = false, done = false, t5, tmax;
    const clear = () => { clearTimeout(t5); clearTimeout(tmax); };
    r._cancel = () => { done = true; clear(); };
    const end = () => {
      if (done) return; done = true; clear();
      if (S.recog === r) S.recog = null;
      setListening(false);
      const v = (finalT || lastAll).trim();
      if (v) onFinal(v); else onFail();
    };
    r.onresult = (e) => {
      heard = true; finalT = ''; let interim = '';
      for (let i = 0; i < e.results.length; i++) {
        const tr = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalT += tr + ' '; else interim += tr;
      }
      lastAll = (finalT + interim).trim();
      setLive(lastAll, true);
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        S.micBlocked = true;
        warn('माइक की अनुमति नहीं मिली। लिखकर या बटन दबाकर जारी रखें। · Microphone blocked. You can still type or tap.');
      }
      end();
    };
    r.onend = end;
    t5 = setTimeout(() => { if (!heard) { try { r.stop(); } catch (e) { /* ignore */ } } }, 6000); // silence timeout
    tmax = setTimeout(() => { try { r.stop(); } catch (e) { /* ignore */ } }, 20000);
    try { r.start(); setListening(true); } catch (e) { end(); }
  }
  const micOk = () => !!SR && !S.micBlocked && !S.noMic;

  // Resolves with whatever comes first: a spoken answer, typed text, a button token, or '' (silence).
  function getInput(listen) {
    return new Promise((res) => {
      if (S.queued !== null) { const q = S.queued; S.queued = null; res(q); return; }
      const me = (v) => { if (S.pending === me) { S.pending = null; stopRecog(); setLive(''); res(v); } };
      S.pending = me;
      if (listen && micOk()) startRecog((t) => me(t), () => me(''));
      else if (listen) setLive('लिखकर या बटन से बताइए · Please type or tap below');
    });
  }
  function submitInput(v) {
    if (S.pending) { S.pending(v); return; }
    S.queued = v; cutSpeech(); // answer given while the agent was still talking
  }

  // ---------- keypad -------------------------------------------------------
  function buildKeypad(el, handler) {
    el.textContent = '';
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].forEach((k) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = k;
      b.setAttribute('aria-label', k === 'C' ? 'Clear' : k === '⌫' ? 'Backspace' : k);
      b.addEventListener('click', () => handler(k === 'C' ? 'clear' : k === '⌫' ? 'back' : k));
      el.appendChild(b);
    });
  }
  function dotsText(val, n) {
    const out = [];
    for (let i = 0; i < n; i++) out.push(i < val.length ? val[i] : '○');
    return out.join(' ');
  }
  function getDigits(n, title) {
    return new Promise((res) => {
      S.digits = { n, val: '', res };
      $('keypad-title').textContent = title;
      $('dots').textContent = dotsText('', n);
      show('panel-keypad', true);
      $('panel-keypad').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }
  function pressDigit(k) {
    const D = S.digits; if (!D) return;
    if (k === 'back') D.val = D.val.slice(0, -1);
    else if (k === 'clear') D.val = '';
    else if (D.val.length < D.n) D.val += k;
    $('dots').textContent = dotsText(D.val, D.n);
    if (D.val.length === D.n) { const v = D.val; S.digits = null; show('panel-keypad', false); D.res(v); }
  }

  // ---------- summary / done rendering ------------------------------------
  function renderSummary(c) {
    const p = L.summaryParts(c);
    const dl = $('summary-dl'); dl.textContent = '';
    [['श्रेणी · Category', p.category], ['इलाका · Area', p.ward], ['कब से · Since', p.since],
      ['प्रभावित · Affected', p.scope], ['विभाग · Department', p.dept + ' (' + p.deptEn + ')']].forEach(([k, v], i) => {
      const dt = document.createElement('dt'); dt.textContent = k;
      const dd = document.createElement('dd'); dd.textContent = v; if (i === 4) dd.className = 'dept';
      dl.appendChild(dt); dl.appendChild(dd);
    });
    show('panel-summary', true);
  }
  function fillEdit(c) {
    $('e-cat').value = c.category || '';
    $('e-ward').value = c.ward || '';
    $('e-since').value = c.since || '';
    $('e-scope').value = c.scope || '';
  }
  function statusLine(id) { const s = L.statusFor(id); return s.hi + ' · ' + s.en; }

  // ---------- the filing conversation -------------------------------------
  const Q = {
    ward: ['आपके इलाके या वार्ड का नाम क्या है? पास की कोई जगह भी बता सकते हैं।', 'Which area or ward is it? A nearby landmark is fine.'],
    since: ['यह समस्या कब से है?', 'Since when has this been happening?'],
    scope: ['क्या सिर्फ आपके घर में है, या पूरी गली में?', 'Only your house, or the whole street?'],
  };
  const cleanAns = {
    ward: (t) => L.parseWard(t) || t.trim(),
    since: (t) => L.parseSince(t) || t.trim(),
    scope: (t) => L.parseScope(t) || t.trim(),
  };

  function resetTalkUI() {
    hideAllPanels(); $('chat').textContent = ''; setLive(''); $('typed').value = ''; $('yesno').hidden = false;
  }
  function goHome() {
    S.token++; cutSpeech(); stopRecog(); S.pending = null; S.queued = null; S.digits = null; S.current = null;
    resetTalkUI(); show('home', true); show('talk', false);
  }
  function stopFlow(save) {
    const c = S.current;
    if (save && c && !c.id && (c.category || c.ward || c.since || c.scope || c.raw)) {
      c.unfinished = true; c.createdAt = new Date().toISOString(); addComplaint(c);
      warn('अधूरी शिकायत सहेज ली गई (बिना नंबर के)। · Unfinished complaint saved, no reference number.');
      setTimeout(() => { if ($('support-warn').textContent.startsWith('अधूरी')) warn(''); }, 6000);
    }
    goHome();
  }

  async function fileFlow(preset, typedOnly) {
    const tok = ++S.token;
    const alive = () => tok === S.token;
    cutSpeech(); stopRecog(); S.pending = null; S.queued = null; S.digits = null;
    S.noMic = !!typedOnly;
    resetTalkUI(); show('home', false); show('talk', true); warn('');
    const c = L.newComplaint(); S.current = c;

    const sayA = async (hi, en) => { addBubble('agent', hi, en); await speak(hi); return alive(); };
    const heard = (t) => { if (t && t[0] !== '_' ) addBubble('user', t); else if (t === '__yes__') addBubble('user', '1 · हाँ'); else if (t === '__no__') addBubble('user', '2 · नहीं'); };
    // Ask one question: up to two spoken tries, then fall back to typing/tapping.
    async function ask(hi, en, withCats) {
      if (!await sayA(hi, en)) return null;
      show('panel-cats', !!withCats);
      for (let tries = 0; tries < 2; tries++) {
        const t = await getInput(true);
        if (!alive()) return null;
        if (t) { show('panel-cats', false); heard(t); return t; }
        if (tries === 0 && micOk()) { if (!await sayA('फिर से बोलिए।', 'Please say it again.')) return null; }
        else break;
      }
      if (micOk()) { if (!await sayA('आवाज़ साफ़ नहीं आई। नीचे लिखकर या बटन दबाकर बताइए।', 'I could not hear that. Please type or tap below.')) return null; }
      const t = await getInput(false);
      if (!alive()) return null;
      show('panel-cats', false); heard(t); return t;
    }

    // 1. the problem, in the caller's own words
    let first;
    if (preset) {
      if (!await sayA('अपनी शिकायत अपने शब्दों में बताइए।', 'Describe your complaint in your own words.')) return;
      await new Promise((r) => setTimeout(r, 600)); if (!alive()) return;
      first = preset; heard(preset);
    } else {
      first = await ask('अपनी शिकायत अपने शब्दों में बताइए।', 'Describe your complaint in your own words.');
      if (first === null) return;
    }
    if (first && first !== '__skip__') L.applyDetection(c, first);

    // 2. category, only if it is not clear yet
    for (let attempt = 0; attempt < 2 && !c.category; attempt++) {
      const t = await ask(attempt === 0 ? 'किस चीज़ की शिकायत है? पानी, सड़क, बिजली या कचरा?' : 'समझ नहीं आया। पानी, सड़क, बिजली या कचरा — बोलिए या बटन दबाइए।',
        attempt === 0 ? 'What is it about? Water, road, electricity or garbage?' : 'Not understood. Say or tap: water, road, electricity or garbage.', true);
      if (t === null) return;
      if (t !== '__skip__') c.category = L.detectCategory(t);
    }

    // 3. up to three follow-ups, one at a time, in fixed order
    for (const k of L.missingQuestions(c)) {
      c.asked[k] = true;
      const t = await ask(Q[k][0], Q[k][1]);
      if (t === null) return;
      if (t !== '__skip__' && t) c[k] = cleanAns[k](t);
    }

    // 4. read back and confirm; nothing is filed without a clear yes
    let confirmed = false;
    while (!confirmed) {
      renderSummary(c); show('panel-edit', false);
      if (!await sayA(L.summaryText(c) + ' क्या यह सही है? हाँ के लिए 1, नहीं के लिए 2 दबाइए, या बोलिए।',
        'Is this correct? Press 1 for yes, 2 for no, or say it.')) return;
      let t = await getInput(true);
      if (!alive()) return;
      heard(t);
      const yn = t === '__yes__' ? 'yes' : t === '__no__' ? 'no' : L.parseYesNo(t);
      if (yn === 'yes') { confirmed = true; break; }
      if (yn === 'no') {
        fillEdit(c); show('panel-edit', true);
        if (!await sayA('क्या गलत है? बोलकर बताइए, या नीचे सुधार कीजिए।', 'What is wrong? Say it, or fix it below.')) return;
        let fix = await getInput(true);
        if (!alive()) return;
        heard(fix);
        if (fix && fix !== '__edited__' && fix !== '__skip__') {
          const changed = L.applyCorrection(c, fix);
          if (!changed.length) {
            if (!await sayA('समझ नहीं आया। नीचे से सुधार कीजिए।', 'Not understood. Please fix it below.')) return;
            fix = await getInput(false);
            if (!alive()) return;
          }
        }
        show('panel-edit', false);
        continue; // read the corrected summary back again
      }
      if (!await sayA('कृपया हाँ या नहीं कहिए, या बटन दबाइए।', 'Please say yes or no, or tap a button.')) return;
    }
    show('panel-summary', true); $('yesno').hidden = true;

    // 5. numbers go on the keypad, never by voice
    let p = getDigits(6, 'पिनकोड · Pincode (6 digits)');
    if (!await sayA('अब अपना 6 अंकों का पिनकोड कीपैड से दर्ज कीजिए।', 'Now enter your 6-digit pincode on the keypad.')) return;
    c.pin = await p; if (!alive()) return;
    addBubble('user', '●●●●●●');
    p = getDigits(10, 'फ़ोन नंबर · Phone number (10 digits)');
    if (!await sayA('अब अपना 10 अंकों का फ़ोन नंबर कीपैड से दर्ज कीजिए।', 'Now enter your 10-digit phone number on the keypad.')) return;
    c.phone = await p; if (!alive()) return;
    addBubble('user', '●●●●●●●●●●');

    // 6. file it
    const used = new Set(load().map((x) => x.id));
    do { c.id = L.newRefId(); } while (used.has(c.id));
    c.createdAt = new Date().toISOString(); c.unfinished = false;
    addComplaint(c); S.lastId = c.id;
    hideAllPanels();
    const p2 = L.summaryParts(c);
    $('done-title').textContent = 'शिकायत दर्ज हो गई · Complaint filed';
    $('done-id').textContent = c.id;
    $('done-body').textContent = p2.dept + ' (' + p2.deptEn + ') · ' + statusLine(c.id);
    show('panel-done', true);
    $('panel-done').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    await sayA('आपकी शिकायत दर्ज हो गई। आपका रेफ़रेंस नंबर है ' + L.digitsSpoken(c.id) + '। दोबारा सुनिए: ' + L.digitsSpoken(c.id) + '। स्थिति जानने के लिए यही नंबर कीपैड से डालिए।',
      'Filed. Your reference number is ' + c.id + '. Use it on the Status tab.');
    if (alive()) S.current = null;
  }

  // ---------- status tab --------------------------------------------------
  function renderStatusDots() { $('s-dots').textContent = dotsText(S.sdigits, 6); }
  function pressStatusDigit(k) {
    if (k === 'back') S.sdigits = S.sdigits.slice(0, -1);
    else if (k === 'clear') S.sdigits = '';
    else if (S.sdigits.length < 6) S.sdigits += k;
    renderStatusDots();
    if (S.sdigits.length === 6) { const id = S.sdigits; S.sdigits = ''; setTimeout(renderStatusDots, 400); lookupStatus(id); }
  }
  function lookupStatus(id) {
    const box = $('s-result'); box.textContent = ''; box.hidden = false;
    const c = load().find((x) => x.id === id);
    const h = document.createElement('h3');
    const body = document.createElement('div');
    let say;
    if (!c) {
      h.textContent = id + ' · नहीं मिला · Not found'; h.className = 'bad';
      body.textContent = 'यह नंबर इस डिवाइस में दर्ज नहीं है। नंबर दोबारा जाँचिए। · This number is not saved on this device. Check it and try again.';
      say = 'यह नंबर नहीं मिला। कृपया दोबारा जाँचिए।';
    } else {
      const p = L.summaryParts(c); const st = L.statusFor(id);
      h.textContent = id + ' · ' + st.hi + ' · ' + st.en; h.className = 'ok';
      body.textContent = p.category + ' · ' + p.ward + ' · ' + p.since + ' · ' + p.dept + ' (' + p.deptEn + ')';
      say = 'शिकायत नंबर ' + L.digitsSpoken(id) + '। स्थिति: ' + st.hi + '।';
    }
    box.appendChild(h); box.appendChild(body);
    speak(say);
  }

  // ---------- operator list -----------------------------------------------
  function renderOps() {
    const t = $('ops-table'); t.textContent = '';
    const head = document.createElement('tr');
    ['नंबर · ID', 'श्रेणी', 'विभाग · Department', 'इलाका', 'कब से', 'प्रभावित', 'स्थिति · Status', 'फ़ोन', 'समय'].forEach((x) => {
      const th = document.createElement('th'); th.textContent = x; head.appendChild(th);
    });
    t.appendChild(head);
    load().slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).forEach((c) => {
      const p = L.summaryParts(c);
      const tr = document.createElement('tr');
      const phone = c.phone ? 'XXXXXX' + c.phone.slice(-4) : '—';
      const when = c.createdAt ? new Date(c.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
      const status = c.unfinished || !c.id ? 'अधूरी · Unfinished' : statusLine(c.id);
      [c.id || '—', p.category, p.dept + ' (' + p.deptEn + ')', p.ward, p.since, p.scope, status, phone, when].forEach((x, i) => {
        const td = document.createElement('td'); td.textContent = x;
        if (i === 0 && c.demo) { const g = document.createElement('div'); g.className = 'tag demo'; g.textContent = 'डेमो'; td.appendChild(g); }
        if (i === 6 && (c.unfinished || !c.id)) { td.textContent = ''; const g = document.createElement('span'); g.className = 'tag unfinished'; g.textContent = x; td.appendChild(g); }
        tr.appendChild(td);
      });
      t.appendChild(tr);
    });
  }

  // ---------- tabs ---------------------------------------------------------
  function setTab(name) {
    if (S.view === 'file' && name !== 'file' && !$('talk').hidden) stopFlow(true);
    S.view = name;
    [['file', 'view-talk'], ['status', 'view-status'], ['ops', 'view-ops']].forEach(([n, v]) => {
      show(v, n === name);
      $('tab-' + n).setAttribute('aria-selected', String(n === name));
    });
    if (name === 'ops') renderOps();
    if (name === 'status') { $('s-result').hidden = true; S.sdigits = ''; renderStatusDots(); }
  }

  // ---------- wiring -------------------------------------------------------
  function wire() {
    buildKeypad($('keypad'), pressDigit);
    buildKeypad($('s-keypad'), pressStatusDigit);
    $('tab-file').onclick = () => setTab('file');
    $('tab-status').onclick = () => setTab('status');
    $('tab-ops').onclick = () => setTab('ops');
    $('btn-start').onclick = () => fileFlow(null, false);
    $('btn-start-typed').onclick = () => fileFlow(null, true);
    $('btn-demo-wrong').onclick = () => fileFlow('सड़क पर पानी भरा है तीन दिन से', false);
    $('btn-demo-quick').onclick = () => fileFlow('मेरे इलाके में तीन दिन से बिजली नहीं है, वार्ड 7, पूरी गली में', false);
    $('btn-stop').onclick = () => stopFlow(true);
    $('btn-again').onclick = () => goHome();
    $('btn-send').onclick = () => { const v = $('typed').value.trim(); if (!v) return; $('typed').value = ''; submitInput(v); };
    $('typed').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('btn-send').click(); } });
    $('btn-skip').onclick = () => submitInput('__skip__');
    $('btn-mic').onclick = () => {
      if (!SR) { warn('इस ब्राउज़र में आवाज़ पहचान नहीं है। Chrome इस्तेमाल करें। · Voice input needs Chrome.'); return; }
      S.noMic = false; S.micBlocked = false;
      if (S.pending && !S.recog) startRecog((t) => S.pending && S.pending(t), () => {});
    };
    $('panel-cats').querySelectorAll('[data-cat]').forEach((b) => { b.onclick = () => submitInput(b.dataset.cat); });
    $('btn-yes').onclick = () => submitInput('__yes__');
    $('btn-no').onclick = () => submitInput('__no__');
    $('btn-edit-save').onclick = () => {
      const c = S.current; if (!c) return;
      if ($('e-cat').value) c.category = $('e-cat').value;
      if ($('e-ward').value.trim()) c.ward = $('e-ward').value.trim();
      if ($('e-since').value.trim()) c.since = $('e-since').value.trim();
      if ($('e-scope').value) c.scope = $('e-scope').value;
      submitInput('__edited__');
    };
    $('btn-copy').onclick = () => { try { navigator.clipboard.writeText($('done-id').textContent); $('btn-copy').textContent = 'कॉपी हो गया ✓'; } catch (e) { /* ignore */ } };
    $('btn-repeat-id').onclick = () => { if (S.lastId) speak('रेफ़रेंस नंबर है ' + L.digitsSpoken(S.lastId)); };
    $('btn-clear').onclick = () => { if (window.confirm('सारा डेटा हटाकर डेमो डेटा वापस लाएँ? · Reset all saved complaints to the demo data?')) { mem = seed(); persist(); renderOps(); } };
    document.addEventListener('keydown', (e) => {
      if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      const k = e.key;
      if (S.digits) { if (/^\d$/.test(k)) pressDigit(k); else if (k === 'Backspace') pressDigit('back'); }
      else if (S.view === 'status') { if (/^\d$/.test(k)) pressStatusDigit(k); else if (k === 'Backspace') pressStatusDigit('back'); }
    });
  }

  function checkSupport() {
    const msgs = [];
    if (!SR) msgs.push('इस ब्राउज़र में आवाज़ पहचान नहीं है। Chrome इस्तेमाल करें; लिखकर और बटन से सब चलेगा। · Voice input needs Chrome. Typing and buttons work everywhere.');
    if (synth && synth.getVoices().length && !hindiVoice()) msgs.push('इस कंप्यूटर पर हिंदी आवाज़ नहीं मिली, इसलिए जवाब अलग लहजे में बोले जा सकते हैं। · No Hindi voice installed; replies may sound off.');
    warn(msgs.join(' '));
  }

  wire();
  load();
  checkSupport();
  if (synth) synth.addEventListener && synth.addEventListener('voiceschanged', () => { if ($('talk').hidden) checkSupport(); });
  window.__sahayak = { S, L, load }; // handy for tests and demos
})();
