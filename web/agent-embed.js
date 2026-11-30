// BotrixAI voice agent ("Sahayak - civic complaint desk"), Headless mode:
// the widget draws no UI, the Talk / End buttons below are ours.
//
// The embed token is a public, domain-restricted token (it is meant to sit in
// page source). The widget only works from the domains listed under
// Allowed Domains in the agent's Configure Widget dialog (include localhost
// for local runs). Voice needs HTTPS or http://localhost for the microphone.
//
// Set WIDGET_SRC to '' to turn the voice-agent box off; the offline
// prototype (browser speech + built-in rules) is then the whole app.
(function () {
  var WIDGET_SRC = 'https://voice-app.botrixai.com/embed/botrixai-widget.js' +
    '?token=emb_OWf709DYdrg2K6KrFz0J3GSXw0sRr1PP54qS4v2xJlw' +
    '&environment=production&apiEndpoint=https://voice-app.botrixai.com';
  if (!WIDGET_SRC) return;

  var box = document.getElementById('agent-box');
  var btn = document.getElementById('agent-talk');
  var label = document.getElementById('agent-status');
  if (!box || !btn || !label) return;
  box.hidden = false;

  var status = 'idle';
  var TEXT = {
    idle: 'तैयार · Ready',
    connecting: 'जुड़ रहा है… · Connecting',
    connected: 'बात करें, सहायक सुन रहा है · Listening',
    failed: 'कनेक्ट नहीं हुआ, फिर कोशिश करें · Could not connect',
  };
  function render() {
    var live = status === 'connected' || status === 'connecting';
    btn.textContent = live ? '⏹ कॉल खत्म करें · End call' : '🎙 सहायक से बात करें · Talk to Sahayak';
    label.textContent = TEXT[status] || status;
  }

  btn.addEventListener('click', function () {
    var w = window.BotrixAIWidget;
    if (!w) { label.textContent = 'वॉइस एजेंट लोड हो रहा है… · Still loading'; return; }
    // start() must run inside this click so the browser grants the microphone.
    if (status === 'connected' || status === 'connecting') w.end();
    else w.start();
  });

  var js = document.createElement('script');
  js.id = 'botrixai-widget';
  js.src = WIDGET_SRC;
  js.async = true;
  js.setAttribute('data-botrixai-context', JSON.stringify({
    page_url: window.location.href,
    today: new Date().toISOString().slice(0, 10),
  }));
  js.onerror = function () { status = 'failed'; render(); };
  document.body.appendChild(js);

  // The widget attaches window.BotrixAIWidget asynchronously: poll briefly.
  var tries = 0;
  var timer = setInterval(function () {
    var w = window.BotrixAIWidget;
    if (w && typeof w.onStatusChange === 'function') {
      clearInterval(timer);
      w.onStatusChange(function (s) { status = s; render(); });
      if (typeof w.onError === 'function') w.onError(function () { status = 'failed'; render(); });
    } else if (++tries > 100) {
      clearInterval(timer);
    }
  }, 100);
  render();
})();
