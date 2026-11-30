# Sahayak (सहायक)

A voice desk for civic complaints. A CSC operator, panchayat worker or citizen **speaks** a complaint. Sahayak asks for what is missing, reads a short summary back, and files it **only after a clear yes**. The citizen gets a 6-digit reference number to check status later.

> **Prototype.** Not connected to CPGRAMS or any government system. Departments, reference numbers and statuses are mock data.

Built for the *Build for Bharat* round 2 (theme: public infrastructure and civic services).

## The problem

People who file grievances for villagers (Village Level Entrepreneurs at CSCs, panchayat workers, NGO staff) get vague complaints: "paani nahi aa raha". It does not say which ward, since when, or how many houses. The operator guesses, rewrites it in formal language, and the complaint often comes back or is closed. Each missing detail costs the citizen another visit.

Central helplines and voice bots already take complaints and route them. The gap is the step **before filing**: making the complaint complete and getting the citizen's confirmation.

## Run it (no keys, no setup)

```
docker compose up
```

Open **http://localhost:8080** in **Google Chrome** (desktop or Android), and allow the microphone.

No Docker? Open `web/index.html` through any static server, for example `python -m http.server -d web 8080`. (Double-clicking the file also works for typing and buttons, but Chrome only allows the microphone on `http://localhost` or `https`.)

Needs: a modern Chrome, a microphone, and an internet connection. Chrome sends the speech to Google for recognition and uses the computer's installed Hindi voice for replies. **No API key of ours is involved.** If voice is unavailable, everything also works by typing and tapping.

## How to try it (2 minutes)

1. Press **शिकायत बताइए** and say: *"Teen din se paani nahi aa raha"*.
2. Answer the follow-up questions (area, since when, one house or whole street). Skip anything with **छोड़ें**.
3. Sahayak reads the summary and shows the department. Say **"haan"** or press **1** to confirm, **"nahi"** or press **2** to fix it.
4. Enter the pincode and phone number on the **on-screen keypad** (numbers are never taken by voice, because voice mishears digits in a noisy room).
5. You get a 6-digit reference number. Open **स्थिति देखें** and enter it on the keypad to see the status.
6. **ऑपरेटर सूची** lists every saved complaint, newest first.

No microphone to hand? Two demo buttons run the same flow:
- **Demo: wrong department, corrected**: "सड़क पर पानी भरा है" first lands in the Water department; the caller says no and corrects it to Road. This is the confirmation step doing its job.
- **Demo: complete complaint**: one full sentence fills every field.

## What it does when things go wrong

| Situation | What happens |
|---|---|
| Noise or silence | Says "फिर से बोलिए" once. After a second miss it asks the caller to type or tap. |
| Accent or dialect misheard | The recognised text is always shown. The summary is read back, and nothing is filed without a yes. |
| Hinglish / mixed language | Accepted as is; Hindi, Devanagari and Roman spellings are all understood. |
| Unclear or doubtful answer to the confirmation | Never counts as yes. "nahi" anywhere in the answer opens the fix panel. |
| Missing details | Marked "जानकारी नहीं दी गई" (not given) in the summary. |
| Caller stops half way | Saved as an unfinished complaint, with no reference number. |
| No microphone / not Chrome | A banner says so; typing and buttons cover the whole flow. |

## How it works

- `web/index.html`, `web/app.js`: the interface and the conversation.
- `web/logic.js`: the rules, with no browser code in it. Keyword tables decide the category, a fixed table maps category to department, and a hash of the number decides the mock status. **No AI model decides anything**, so it cannot invent a department or an answer.
- Voice in: the browser's `SpeechRecognition` (`hi-IN`). Voice out: `speechSynthesis`.
- Data: this browser's `localStorage`. Nothing leaves the device except Chrome's own speech recognition.

Departments (mock): water → Water Supply Department, road → Public Works Department, electricity → Electricity Department, garbage → Municipal Sanitation.

## Tests

```
node --test tests/logic.test.js
```

22 tests for the rules (category, since-when, scope, yes/no, correction, reference number, status). Needs only Node 18+.

## Limits (honest list)

- Not tested with real operators or on real dialects yet. The first pilot would measure how many complaints come back for missing details.
- Keyword rules cover four complaint types and common Hindi / Hinglish phrasing. Unusual wording falls back to asking the caller to choose.
- Browser speech recognition quality depends on Chrome, the microphone and the room.
- It does not file anything anywhere. A real launch would connect to the department's portal through an operator-approved step.
- The phone-line version (callers dial in) is the launch plan, not part of this prototype. It would need telephony and speech-service keys, which this repo deliberately does not require.
