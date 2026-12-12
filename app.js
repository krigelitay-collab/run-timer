// חיבור לשרת, כניסה בקוד, ותרגום google.script.run לבקשות POST.
// קוד גישה אחד לכל האפליקציה. אחרי כניסה השרת שולח את רשימת הקבוצות (עם השמות והמונחים), את הלוגו
// ואסימון. בטלפון נשמר האסימון ולא הקוד עצמו. בוחרים קבוצה במסך הראשי, והיא נשמרת ב-session.b.
var APP = (function () {
  var API_URL = 'https://script.google.com/macros/s/AKfycbzbOtFR7dg26M_DyC_6W89kU1xphbv0aiaENAGJ6VIhmqmnPq4-96ItqA3OvA5KamBHmA/exec';
  var SKEY = 'rt_session';
  function get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function put(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) {} }

  var session = null;
  try { session = JSON.parse(get(SKEY) || 'null'); } catch (e) {}
  var page = (location.pathname.match(/(timer|names)\.html$/) || [])[1] || 'home';
  // הדפים (טיימר, רישום) מוצגים בתוך המעטפת. מי שפותח אותם ישירות עובר למעטפת.
  var EMBED = false;
  try { EMBED = window.parent !== window && !!window.parent.APP; } catch (e) {}
  if (EMBED) document.documentElement.classList.add('embed');
  function current() {
    if (!session || !session.battalions) return null;
    return session.battalions.filter(function (x) { return x.b === session.b; })[0] || null;
  }
  var cur = current();
  if (page !== 'home' && !EMBED) location.replace('./');

  function post(body) {
    return fetch(API_URL, { method: 'POST', body: JSON.stringify(body) }).then(function (r) {
      if (!r.ok) throw new Error('שגיאת שרת ' + r.status);
      return r.json();
    }).then(function (res) {
      if (res.status === 'ok') return res.result;
      var err = new Error(res.status === 'denied' ? res.reason : (res.message || 'שגיאה'));
      err.denied = res.status === 'denied';
      throw err;
    });
  }

  function save() { put(SKEY, JSON.stringify(session)); }
  function keep(s, token) {
    var prev = session && session.b;
    s.token = token;
    s.b = s.battalions.some(function (x) { return x.b === prev; }) ? prev : '';
    session = s; save(); cur = current();
    return s;
  }
  // כניסה בקוד: השרת מחזיר את כל הקבוצות ואסימון. הבחירה הקודמת נשמרת אם הקבוצה עדיין קיימת.
  function login(code) {
    return post({ action: 'login', code: code }).then(function (s) { return keep(s, s.token); });
  }
  // רענון ברקע בפתיחה. טלפון שנכנס לפני העדכון (שמר את הקוד) מקבל אסימון והקוד נמחק.
  function refresh() {
    if (session && !session.token && session.code) return login(session.code);
    return post({ action: 'session', token: session && session.token }).then(function (s) { return keep(s, session.token); });
  }
  function choose(b) { session.b = b; save(); cur = current(); }
  function logout() { session = null; put(SKEY, ''); }

  function call(action, args) {
    if (!session) return Promise.reject(Object.assign(new Error('no_session'), { denied: true }));
    var body = { action: action, b: cur ? cur.b : '', args: args || [] };
    if (session.token) body.token = session.token; else body.code = session.code;
    return post(body);
  }

  // google.script.run כמו בדפים המקוריים: הארגומנט הראשון (הקבוצה) מוחלף בזו של הכניסה
  function runner() {
    var ok = function () {}, fail = function () {};
    var p = new Proxy({}, {
      get: function (_, name) {
        if (name === 'withSuccessHandler') return function (f) { ok = f; return p; };
        if (name === 'withFailureHandler') return function (f) { fail = f; return p; };
        return function () {
          var args = Array.prototype.slice.call(arguments, 1);
          call(name, args).then(function (r) { ok(r); }, function (e) {
            // בטיימר לא יוצאים מהמסך באמצע ריצה: הזמנים נשמרים בטלפון, ומוצגת אזהרה
            if (e.denied && e.message !== 'locked' && page !== 'timer') {
              logout();
              try { if (EMBED) { window.parent.SHELL.denied(e.message); return; } } catch (err) {}
              location.replace('./?login=' + encodeURIComponent(e.message));
              return;
            }
            fail(e);
            if (e.denied && page === 'timer') {
              var st = document.getElementById('status');
              if (st) { st.textContent = 'קוד הגישה הוחלף. הזמנים שמורים בטלפון. צאו מההגדרות למעלה, היכנסו בקוד החדש, והם יישלחו.'; st.className = 'warn'; }
            }
          });
        };
      }
    });
    return p;
  }
  window.google = { script: { get run() { return runner(); } } };

  document.addEventListener('DOMContentLoaded', function () {
    var imgs = document.querySelectorAll('img[data-logo]');
    for (var i = 0; i < imgs.length; i++) {
      if (session && session.logo) imgs[i].src = session.logo; else imgs[i].src = 'icons/icon-192.png';
    }
  });

  if ('serviceWorker' in navigator && !EMBED) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }

  // חלון אישור של האפליקציה, במקום confirm/prompt של הדפדפן (שנחסמים בחלק מהטלפונים).
  // מתוך מסגרת הוא נפתח במעטפת, על כל המסך. o: {title, text, ok, cancel, danger, input}. cb(ok, text)
  var ASK_CSS = '.rtAsk{position:fixed;inset:0;z-index:1000;background:rgba(10,30,20,.45);display:flex;align-items:center;justify-content:center;padding:22px;opacity:0;transition:opacity .16s}' +
    '.rtAsk.on{opacity:1}.rtAskC{background:#fff;color:#0f3b2c;border-radius:24px;padding:22px 20px 16px;width:100%;max-width:380px;font-family:Rubik,-apple-system,Arial,sans-serif;direction:rtl;text-align:right;transform:scale(.96);transition:transform .16s}' +
    '.rtAsk.on .rtAskC{transform:none}.rtAskC b{display:block;font-size:21px;font-weight:800;line-height:1.25}.rtAskC p{margin:8px 0 0;font-size:15px;line-height:1.5;color:#4d6358}' +
    '.rtAskC input{display:block;width:100%;margin-top:14px;border:0;outline:none;background:#e5ebe5;border-radius:14px;padding:13px 14px;font:inherit;font-size:18px;color:#0f3b2c;box-sizing:border-box}' +
    '.rtAskB{display:flex;flex-direction:column;gap:8px;margin-top:18px}.rtAskB button{font:inherit;font-size:17px;font-weight:700;border:0;border-radius:999px;height:52px;cursor:pointer}' +
    '.rtAskB .ok{background:#0f3b2c;color:#fff}.rtAskB .ok.danger{background:#d1241b}.rtAskB .no{background:#e5ebe5;color:#0f3b2c}';
  function escA(t) { return String(t === undefined || t === null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  function ask(o, cb) {
    try { if (EMBED && window.parent.APP && window.parent.APP.ask) { window.parent.APP.ask(o, cb); return; } } catch (e) {}
    if (!document.getElementById('rtAskCss')) { var st = document.createElement('style'); st.id = 'rtAskCss'; st.textContent = ASK_CSS; document.head.appendChild(st); }
    var box = document.createElement('div'); box.className = 'rtAsk';
    box.innerHTML = '<div class="rtAskC" role="alertdialog"><b>' + escA(o.title) + '</b>' + (o.text ? '<p>' + escA(o.text).replace(/\n/g, '<br>') + '</p>' : '') +
      (o.input !== undefined ? '<input autocomplete="off" autocapitalize="off" placeholder="' + escA(o.input) + '">' : '') +
      '<div class="rtAskB"><button class="ok' + (o.danger ? ' danger' : '') + '">' + escA(o.ok || 'אישור') + '</button><button class="no">' + escA(o.cancel || 'ביטול') + '</button></div></div>';
    document.body.appendChild(box);
    requestAnimationFrame(function () { box.classList.add('on'); });
    var inp = box.querySelector('input'); if (inp) setTimeout(function () { inp.focus(); }, 60);
    var closed = false;
    var done = function (ok) { if (closed) return; closed = true; var v = inp ? inp.value.trim() : ''; box.remove(); try { cb(ok, v); } catch (e) {} };
    box.querySelector('.ok').addEventListener('click', function () { done(true); });
    box.querySelector('.no').addEventListener('click', function () { done(false); });
    box.addEventListener('click', function (e) { if (e.target === box) done(false); });
    if (inp) inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') done(true); });
  }

  var c = cur || {};
  return {
    page: page, login: login, refresh: refresh, logout: logout, choose: choose, call: call, get: get, put: put, ask: ask,
    get session() { return session; },
    bat: c.b || '', kind: c.kind || '', batName: c.name || '', labels: c.labels || {}
  };
})();
