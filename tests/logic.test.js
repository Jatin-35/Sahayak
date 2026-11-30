'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../web/logic.js');

test('category: clear single-category sentences', () => {
  assert.equal(L.detectCategory('मेरे इलाके में तीन दिन से पानी नहीं आ रहा'), 'water');
  assert.equal(L.detectCategory('Paani nahi aa raha hai'), 'water');
  assert.equal(L.detectCategory('सड़क पर बड़ा गड्ढा है'), 'road');
  assert.equal(L.detectCategory('bijli nahi aa rahi'), 'electricity');
  assert.equal(L.detectCategory('खंबे की लाइट खराब है'), 'electricity');
  assert.equal(L.detectCategory('कचरा नहीं उठाया गया'), 'garbage');
  assert.equal(L.detectCategory('nali ki safai nahi hui'), 'garbage');
});

test('category: no keyword gives null', () => {
  assert.equal(L.detectCategory('mujhe madad chahiye'), null);
  assert.equal(L.detectCategory(''), null);
});

test('category: a tie goes to water (the deliberate wrong-first-guess demo)', () => {
  assert.equal(L.detectCategory('सड़क पर पानी भरा है'), 'water');
});

test('category: more hits beat the tie rule', () => {
  assert.equal(L.detectCategory('सड़क पर गड्ढा है और पानी भरा है'), 'road');
});

test('category: latin words do not match inside other words', () => {
  assert.equal(L.detectCategory('final decision'), null);
});

test('category: nukta spelling variants match', () => {
  assert.equal(L.detectCategory('सड़क टूटी है'), 'road'); // decomposed ड + ़
  assert.equal(L.detectCategory('सड़क टूटी है'), 'road'); // precomposed ड़
});

test('since: number plus unit', () => {
  assert.equal(L.parseSince('teen din se paani nahi'), '3 दिन से');
  assert.equal(L.parseSince('तीन दिन से'), '3 दिन से');
  assert.equal(L.parseSince('2 hafte se'), '2 हफ्ते से');
  assert.equal(L.parseSince('पाँच महीने से'), '5 महीने से');
  assert.equal(L.parseSince('दो घंटे से'), '2 घंटे से');
  assert.equal(L.parseSince('३ दिन से'), '3 दिन से');
});

test('since: relative words and vague counts', () => {
  assert.equal(L.parseSince('kal se'), 'कल से');
  assert.equal(L.parseSince('परसों से बंद है'), 'परसों से');
  assert.equal(L.parseSince('kai din se'), 'कई दिनों से');
  assert.equal(L.parseSince('abhi abhi'), null);
});

test('since: "ek ghar" is not a duration', () => {
  assert.equal(L.parseSince('ek ghar mein'), null);
});

test('scope: whole street versus one house', () => {
  assert.equal(L.parseScope('poori gali mein'), 'पूरी गली/मोहल्ला');
  assert.equal(L.parseScope('पूरे मोहल्ले में नहीं है'), 'पूरी गली/मोहल्ला');
  assert.equal(L.parseScope('sirf mere ghar mein'), 'सिर्फ एक घर');
  assert.equal(L.parseScope('एक घर में'), 'सिर्फ एक घर');
  assert.equal(L.parseScope('pata nahi'), null);
});

test('ward: number forms', () => {
  assert.equal(L.parseWard('ward number 5'), 'वार्ड 5');
  assert.equal(L.parseWard('वार्ड 12 में'), 'वार्ड 12');
  assert.equal(L.parseWard('gandhi nagar'), null);
  assert.equal(L.parseWardLoose('इलाका गांधी नगर है'), 'गांधी नगर');
});

test('yes/no: clear answers', () => {
  assert.equal(L.parseYesNo('हाँ, सही है'), 'yes');
  assert.equal(L.parseYesNo('haan'), 'yes');
  assert.equal(L.parseYesNo('1'), 'yes');
  assert.equal(L.parseYesNo('नहीं'), 'no');
  assert.equal(L.parseYesNo('galat hai'), 'no');
  assert.equal(L.parseYesNo('2'), 'no');
});

test('yes/no: doubtful input never counts as yes', () => {
  assert.equal(L.parseYesNo('sahi nahi hai'), 'no');
  assert.equal(L.parseYesNo('haan nahi'), 'no');
  assert.equal(L.parseYesNo('pata nahi kya'), 'no');
  assert.equal(L.parseYesNo('mujhe samajh nahin aaya'), 'no');
  assert.equal(L.parseYesNo('kuch bhi'), null);
  assert.equal(L.parseYesNo(''), null);
});

test('detection fills fields from the first sentence', () => {
  const c = L.newComplaint();
  L.applyDetection(c, 'तीन दिन से पानी नहीं आ रहा, पूरी गली में, वार्ड 7');
  assert.equal(c.category, 'water');
  assert.equal(c.since, '3 दिन से');
  assert.equal(c.scope, 'पूरी गली/मोहल्ला');
  assert.equal(c.ward, 'वार्ड 7');
  assert.deepEqual(L.missingQuestions(c), []);
});

test('follow-up questions come in the fixed order and each is asked once', () => {
  const c = L.newComplaint();
  L.applyDetection(c, 'bijli nahi aa rahi');
  assert.deepEqual(L.missingQuestions(c), ['ward', 'since', 'scope']);
  c.asked.ward = true;
  assert.deepEqual(L.missingQuestions(c), ['since', 'scope']);
  c.asked.since = true; c.asked.scope = true;
  assert.deepEqual(L.missingQuestions(c), []);
});

test('correction fixes the department when the first guess was wrong', () => {
  const c = L.newComplaint();
  L.applyDetection(c, 'सड़क पर पानी भरा है तीन दिन से');
  assert.equal(c.category, 'water');
  assert.equal(L.department(c).dept, 'Water Supply Department');
  const changed = L.applyCorrection(c, 'ये सड़क की शिकायत है');
  assert.deepEqual(changed, ['category']);
  assert.equal(c.category, 'road');
  assert.equal(L.department(c).dept, 'Public Works Department');
  assert.equal(c.since, '3 दिन से'); // untouched fields stay
});

test('correction with nothing recognisable changes nothing', () => {
  const c = L.newComplaint();
  L.applyDetection(c, 'paani nahi aa raha');
  assert.deepEqual(L.applyCorrection(c, 'kuch galat hai'), []);
  assert.equal(c.category, 'water');
});

test('summary marks missing fields as not given', () => {
  const c = L.newComplaint();
  L.applyDetection(c, 'kachra nahi uthta');
  const s = L.summaryText(c);
  assert.ok(s.includes('कचरा'));
  assert.ok(s.includes(L.NG));
  assert.ok(s.includes('नगर स्वच्छता विभाग'));
});

test('summary with no category still renders', () => {
  const c = L.newComplaint();
  assert.ok(L.summaryText(c).includes('तय नहीं'));
});

test('reference id: six digits, never a leading zero', () => {
  for (let i = 0; i < 2000; i++) assert.match(L.newRefId(), /^[1-9]\d{5}$/);
  assert.equal(L.newRefId(() => 0), '100000');
  assert.equal(L.newRefId(() => 0.9999999), '999999');
});

test('status: same id always gives the same status, all three occur', () => {
  assert.equal(L.statusFor('123456').key, L.statusFor('123456').key);
  const seen = new Set();
  for (let i = 100000; i < 100200; i++) seen.add(L.statusFor(String(i)).key);
  assert.equal(seen.size, 3);
});

test('digits are spoken one by one', () => {
  assert.equal(L.digitsSpoken('481926'), '4 8 1 9 2 6');
});
