/* Sahayak: pure logic (no DOM). Works in the browser and in Node (for tests).
 * Everything here is simple, readable rules. No AI model decides anything:
 * categories, departments and statuses come from fixed tables. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SahayakLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const NG = 'जानकारी नहीं दी गई'; // "not given"
  const nfc = (s) => String(s).normalize('NFC');

  // Fixed lookup table: category -> mock department. Order matters for ties.
  const CATEGORIES = {
    water: {
      hi: 'पानी', en: 'Water',
      dept: 'Water Supply Department', deptHi: 'जल आपूर्ति विभाग',
      keys: ['paani', 'pani', 'पानी', 'जल', 'nal', 'नल', 'tanki', 'टंकी', 'pipeline', 'पाइपलाइन',
        'handpump', 'हैंडपंप', 'borewell', 'नलकूप', 'tap', 'टोंटी'],
    },
    road: {
      hi: 'सड़क', en: 'Road',
      dept: 'Public Works Department', deptHi: 'लोक निर्माण विभाग',
      keys: ['sadak', 'sadaak', 'सड़क', 'road', 'gadda', 'gaddha', 'gaddhe', 'गड्ढा', 'गड्ढे', 'pothole',
        'potholes', 'pulia', 'पुलिया', 'rasta', 'रास्ता', 'footpath', 'फुटपाथ'],
    },
    electricity: {
      hi: 'बिजली', en: 'Electricity',
      dept: 'Electricity Department', deptHi: 'बिजली विभाग',
      keys: ['bijli', 'बिजली', 'light', 'lights', 'लाइट', 'current', 'करंट', 'transformer', 'ट्रांसफार्मर',
        'khamba', 'खंबा', 'khambe', 'खंभा', 'pole', 'taar', 'तार', 'meter', 'मीटर', 'voltage', 'power',
        'batti', 'बत्ती', 'streetlight'],
    },
    garbage: {
      hi: 'कचरा', en: 'Garbage',
      dept: 'Municipal Sanitation', deptHi: 'नगर स्वच्छता विभाग',
      keys: ['kachra', 'कचरा', 'कचरे', 'kuda', 'कूड़ा', 'कूड़े', 'गंदगी', 'gandagi', 'safai', 'सफाई',
        'dustbin', 'nali', 'नाली', 'naali', 'gutter', 'sewage', 'garbage', 'trash', 'badbu', 'बदबू'],
    },
  };
  const ORDER = ['water', 'road', 'electricity', 'garbage'];
  for (const id of ORDER) CATEGORIES[id].keys = CATEGORIES[id].keys.map(nfc);

  const STATUSES = [
    { key: 'registered', hi: 'दर्ज हुई', en: 'Registered' },
    { key: 'assigned', hi: 'विभाग को सौंपी गई', en: 'Assigned to department' },
    { key: 'in_progress', hi: 'कार्रवाई जारी है', en: 'In progress' },
  ];

  const DEV_DIGITS = '०१२३४५६७८९';
  function normalize(text) {
    return nfc(String(text || '').toLowerCase()).replace(/[०-९]/g, (d) => String(DEV_DIGITS.indexOf(d)));
  }
  function tokenize(text) {
    return normalize(text).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  }

  // ---- category ------------------------------------------------------------
  // Counts keyword hits per category; a tie goes to the first category in ORDER.
  // That tie rule is deliberate: it is what produces the "first guess wrong" demo.
  function detectCategory(text) {
    const tokens = new Set(tokenize(text));
    let best = null;
    let bestScore = 0;
    for (const id of ORDER) {
      let score = 0;
      for (const k of CATEGORIES[id].keys) if (tokens.has(k)) score += 1;
      if (score > bestScore) { best = id; bestScore = score; }
    }
    return best;
  }

  // ---- since when ----------------------------------------------------------
  const NUM = {
    ek: 1, 'एक': 1, do: 2, 'दो': 2, teen: 3, 'तीन': 3, char: 4, chaar: 4, 'चार': 4,
    paanch: 5, panch: 5, 'पांच': 5, 'पाँच': 5, chhe: 6, che: 6, chah: 6, 'छह': 6, 'छे': 6,
    saat: 7, 'सात': 7, aath: 8, 'आठ': 8, nau: 9, 'नौ': 9, das: 10, 'दस': 10,
  };
  const NUMN = {};
  for (const k of Object.keys(NUM)) NUMN[nfc(k)] = NUM[k];
  const UNITS = {
    din: 'दिन', 'दिन': 'दिन', 'दिनों': 'दिन',
    hafte: 'हफ्ते', hafta: 'हफ्ते', 'हफ्ते': 'हफ्ते', 'हफ्ता': 'हफ्ते', 'सप्ताह': 'हफ्ते',
    mahine: 'महीने', mahina: 'महीने', 'महीने': 'महीने', 'महीना': 'महीने',
    ghante: 'घंटे', ghanta: 'घंटे', 'घंटे': 'घंटे', 'घंटा': 'घंटे',
    saal: 'साल', 'साल': 'साल', 'वर्ष': 'साल',
  };
  const UNITSN = {};
  for (const k of Object.keys(UNITS)) UNITSN[nfc(k)] = UNITS[k];
  const RELATIVE = {
    kal: 'कल से', 'कल': 'कल से', parso: 'परसों से', 'परसों': 'परसों से', aaj: 'आज से', 'आज': 'आज से',
  };
  const RELATIVEN = {};
  for (const k of Object.keys(RELATIVE)) RELATIVEN[nfc(k)] = RELATIVE[k];

  function numOf(tok) {
    if (/^\d+$/.test(tok)) return parseInt(tok, 10);
    return Object.prototype.hasOwnProperty.call(NUMN, tok) ? NUMN[tok] : null;
  }
  function parseSince(text) {
    const t = tokenize(text);
    for (let i = 0; i < t.length - 1; i++) {
      const n = numOf(t[i]);
      if (n !== null && UNITSN[t[i + 1]]) return n + ' ' + UNITSN[t[i + 1]] + ' से';
      if ((t[i] === 'kai' || t[i] === nfc('कई')) && UNITSN[t[i + 1]]) {
        const u = UNITSN[t[i + 1]];
        return 'कई ' + (u === 'दिन' ? 'दिनों' : u) + ' से';
      }
    }
    for (const tok of t) if (RELATIVEN[tok]) return RELATIVEN[tok];
    return null;
  }

  // ---- how many affected ---------------------------------------------------
  const AREA = new Set(['sab', 'sabhi', 'सब', 'सभी', 'poori', 'puri', 'पूरी', 'पूरे', 'pura', 'पूरा',
    'mohalla', 'मोहल्ला', 'मोहल्ले', 'gali', 'गली', 'colony', 'कॉलोनी', 'area', 'ilaka', 'इलाका',
    'sabke', 'सबके', 'gaon', 'गांव', 'गाँव', 'basti', 'बस्ती'].map(nfc));
  const HOUSE = new Set(['ghar', 'घर'].map(nfc));
  const ONLY = new Set(['ek', 'एक', 'mera', 'mere', 'मेरा', 'मेरे', 'meri', 'sirf', 'सिर्फ', 'apne', 'अपने',
    'akele', 'अकेले'].map(nfc));
  function parseScope(text) {
    const t = tokenize(text);
    if (t.some((x) => AREA.has(x))) return 'पूरी गली/मोहल्ला';
    if (t.some((x) => HOUSE.has(x)) && t.some((x) => ONLY.has(x))) return 'सिर्फ एक घर';
    return null;
  }

  // ---- ward / area name ----------------------------------------------------
  function parseWard(text) {
    const s = normalize(text);
    let m = s.match(/(?:ward|वार्ड)\s*(?:number|no\.?|नंबर|नं\.?)?\s*(\d+)/u);
    if (m) return 'वार्ड ' + m[1];
    return null;
  }
  // Looser version used only when the caller is correcting a field.
  function parseWardLoose(text) {
    const strict = parseWard(text);
    if (strict) return strict;
    const m = normalize(text).match(/(?:इलाका|इलाक़ा|ilaka|mohalla|मोहल्ला|गाँव|गांव|gaon|village)\s+([^\s,।.]+(?:\s+[^\s,।.]+)?)/u);
    return m ? m[1].trim() : null;
  }

  // ---- yes / no ------------------------------------------------------------
  const YES = new Set(['haan', 'han', 'ha', 'हाँ', 'हां', 'हा', 'sahi', 'सही', 'theek', 'ठीक', 'yes', 'ji', 'जी',
    'correct', 'bilkul', 'बिल्कुल', 'ok', 'okay', '1', 'one', 'एक'].map(nfc));
  const NO = new Set(['nahi', 'nahin', 'nhi', 'नहीं', 'नही', 'no', 'galat', 'गलत', 'ग़लत', 'na', 'ना', '2', 'two',
    'दो'].map(nfc));
  // Conservative on purpose: any "no" word wins, so nothing is filed on a doubtful answer.
  function parseYesNo(text) {
    const t = tokenize(text);
    if (t.some((x) => NO.has(x))) return 'no';
    if (t.some((x) => YES.has(x))) return 'yes';
    return null;
  }

  // ---- complaint object ----------------------------------------------------
  function newComplaint() {
    return { raw: '', category: null, ward: null, since: null, scope: null, pin: null, phone: null,
      id: null, asked: {}, createdAt: null, unfinished: false };
  }
  function applyDetection(c, text) {
    c.raw = c.raw ? c.raw + ' ' + text : text;
    if (!c.category) c.category = detectCategory(text);
    if (!c.ward) c.ward = parseWard(text);
    if (!c.since) c.since = parseSince(text);
    if (!c.scope) c.scope = parseScope(text);
    return c;
  }
  // Follow-up questions still to ask, always in this order.
  function missingQuestions(c) {
    return ['ward', 'since', 'scope'].filter((k) => !c[k] && !c.asked[k]);
  }
  // Applies a spoken correction. Returns the list of fields that changed.
  function applyCorrection(c, text) {
    const changed = [];
    const cat = detectCategory(text);
    if (cat && cat !== c.category) { c.category = cat; changed.push('category'); }
    const ward = parseWardLoose(text);
    if (ward && ward !== c.ward) { c.ward = ward; changed.push('ward'); }
    const since = parseSince(text);
    if (since && since !== c.since) { c.since = since; changed.push('since'); }
    const scope = parseScope(text);
    if (scope && scope !== c.scope) { c.scope = scope; changed.push('scope'); }
    return changed;
  }
  function department(c) {
    return c.category ? CATEGORIES[c.category] : null;
  }
  function summaryParts(c) {
    const cat = department(c);
    return {
      category: cat ? cat.hi : NG,
      ward: c.ward || NG,
      since: c.since || NG,
      scope: c.scope || NG,
      dept: cat ? cat.deptHi : 'तय नहीं',
      deptEn: cat ? cat.dept : 'Not decided',
    };
  }
  function summaryText(c) {
    const p = summaryParts(c);
    return 'आपकी शिकायत: ' + p.category + '। इलाका: ' + p.ward + '। समय: ' + p.since +
      '। कितने लोग प्रभावित: ' + p.scope + '। विभाग: ' + p.dept + '।';
  }

  // ---- reference ID and mock status ---------------------------------------
  function newRefId(rand) {
    const r = typeof rand === 'function' ? rand : Math.random;
    return String(100000 + Math.floor(r() * 900000));
  }
  function hashStr(s) { // FNV-1a
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  // Same ID always gives the same mock status.
  function statusFor(id) {
    return STATUSES[hashStr(String(id)) % STATUSES.length];
  }
  function digitsSpoken(id) {
    return String(id).split('').join(' ');
  }

  return { NG, CATEGORIES, ORDER, STATUSES, tokenize, detectCategory, parseSince, parseScope, parseWard,
    parseWardLoose, parseYesNo, newComplaint, applyDetection, missingQuestions, applyCorrection,
    department, summaryParts, summaryText, newRefId, statusFor, digitsSpoken };
});
