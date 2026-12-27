const $ = id => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const port = window.SRLaunchPort;
const steps = {opening:4, workspace:17, themes:34, plugins:49, preinstall:56, content:64, updates:77, ready:91};
let state, scene, completed = false, timer, slowTimer, lastPaint = -Infinity;
const stillMotion = () => reduced.matches || state?.reducedMotion;
let introAt;
function introComplete() {
  if (introAt !== undefined || completed || state.error || state.paused) return;
  introAt = performance.now();
  port.postMessage('introComplete');
}
reduced.addEventListener('change', () => {
  if (state && stillMotion()) introComplete();
});
const retry = $('retry');
const label = $('label');
const slow = document.createElement('small');
slow.hidden = true;
$('status').append(slow);

function paint() {
  const {language, phase, error} = state;
  const lang = /^zh/i.test(language) ? 'zh-CN' : /^ja/i.test(language) ? 'ja' : 'en';
  document.documentElement.lang = lang;
  const text = LOCALES[lang];
  lastPaint = performance.now();
  $('launch').dataset.failed = String(!!error);
  $('track').hidden = !!error;
  retry.hidden = !error;
  slow.textContent = text.slow;
  if (error) {
    label.textContent = text[error];
    retry.textContent = error === 'service' ? text.reconnect : text.reload;
    slow.hidden = true;
    retry.focus();
    return;
  }
  const next = (state.mode === 'restore' && text.restore[phase]) || text[phase];
  if (next !== label.textContent && !stillMotion())
    label.animate([{opacity:.55, transform:'translateY(4px)'},{opacity:1, transform:'none'}],{duration:210});
  label.textContent = next;
  $('fill').style.width = steps[phase] + '%';
}

function receive(message) {
  const next = JSON.parse(message);
  if (completed || next.protocol !== 1 || !Number.isSafeInteger(next.seq) ||
      (state && (state.id !== next.id || next.seq <= state.seq))) return;
  if (next.type === 'dismiss') {
    if (!state || state.error || introAt === undefined) return;
    completed = true;
    clearTimeout(timer);
    clearTimeout(slowTimer);
    slow.hidden = true;
    const finish = () => {
      scene?.pause(true);
      port.postMessage('dismissComplete');
    };
    if (!scene || stillMotion()) {
      finish();
      return;
    }
    const hold = state.mode === 'launch' ? CONFIG.introHoldMs - (performance.now() - introAt) : 0;
    $('fill').style.transitionDuration = CONFIG.progressCompleteMs + 'ms';
    $('fill').style.width = '100%';
    const fade = document.body.animate([{opacity:1},{opacity:0}], {
      delay:Math.max(hold,CONFIG.progressCompleteMs), duration:CONFIG.exitFadeMs,
      easing:'ease-in-out', fill:'forwards',
    });
    fade.finished.then(finish,finish);
    return;
  }
  if (state?.error && next.error !== state.error) return;
  if (next.type !== 'state' || !Object.prototype.hasOwnProperty.call(steps,next.phase) ||
      (state && (steps[next.phase] < steps[state.phase] || state.mode !== next.mode))) return;
  const first = !state;
  state = next;
  const paused = !!state.paused || !!state.error;
  if (first) {
    $('launch').dataset.mode = state.mode;
    try {
      scene = createScene({mode:state.mode, $, reduced, stillMotion, MARK, CONFIG, BRAND, introComplete});
    } catch {
      $('launch').dataset.static = 'true';
    }
    slowTimer = setTimeout(() => {slow.hidden = !!state.error},8000);
  }
  scene?.pause(paused);
  if (!scene || stillMotion()) introComplete();
  if (state.reducedMotion) $('fill').style.transition = 'none';
  clearTimeout(timer);
  const wait = paused ? 0 : 250 - (performance.now() - lastPaint);
  if (first || state.error || wait <= 0) paint();
  else timer = setTimeout(paint,wait);
}

retry.onclick = () => {
  if (!state?.error || completed || retry.disabled) return;
  retry.disabled = true;
  port.postMessage('retry');
};
if (port.subscribe) port.subscribe(receive);
else port.onmessage = event => receive(event.data);
port.postMessage('mounted');
