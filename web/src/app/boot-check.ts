/**
 * A startup check that runs before any of the app's own code, inlined into the
 * page head. If the app has not started eight seconds after the page loads, it
 * shows what went wrong: the errors it caught (a script that failed to load or
 * parse), and the iOS version. A phone has no console, so without this a
 * failed start is just a page that does nothing.
 *
 * Deliberately ES5 with no dependencies: it has to run on exactly the browsers
 * the app's own bundle may not. The app sets `window.__readsStarted` once it
 * runs (see ServiceWorker.tsx), which also removes the box if it was showing.
 *
 * "Clear cache and reload" removes the offline copy of the app only. Progress
 * lives in localStorage and IndexedDB and is not touched.
 */
export const BOOT_CHECK = `(function () {
  var errors = [];
  function add(m) { if (errors.length < 6) errors.push(String(m)); }
  window.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t !== window && (t.src || t.href)) add('Failed to load ' + (t.src || t.href).replace(location.origin, ''));
    else add((e.message || 'Error') + (e.filename ? ' (' + e.filename.split('/').pop() + ':' + e.lineno + ')' : ''));
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason; add('Unhandled: ' + (r && r.message ? r.message : r));
  });
  function show() {
    if (window.__readsStarted || document.getElementById('boot-check')) return;
    var m = /OS (\\d+)_(\\d+)(?:_(\\d+))? like Mac/.exec(navigator.userAgent);
    var os = m ? 'iOS ' + m[1] + '.' + m[2] + (m[3] ? '.' + m[3] : '') : navigator.userAgent;
    var standalone = navigator.standalone ? 'home screen app' : 'browser tab';
    var box = document.createElement('div');
    box.id = 'boot-check';
    box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:99;' +
      'background:#27333a;color:#e8e4da;border:1px solid #c9503f;border-radius:3px;padding:14px;' +
      'font:13px/1.45 ui-sans-serif,system-ui,sans-serif;max-height:60vh;overflow:auto';
    var h = document.createElement('p');
    h.style.cssText = 'margin:0 0 6px;font-weight:600;font-size:15px';
    h.textContent = 'The app did not start.';
    box.appendChild(h);
    var info = document.createElement('p');
    info.style.cssText = 'margin:0 0 8px;color:#9aa4a8';
    info.textContent = os + ', ' + standalone + '. Screenshot this.';
    box.appendChild(info);
    var list = document.createElement('ul');
    list.style.cssText = 'margin:0 0 12px;padding-left:18px;word-break:break-word';
    var lines = errors.length ? errors : ['No error was reported: the scripts may be blocked or still loading.'];
    for (var i = 0; i < lines.length; i++) { var li = document.createElement('li'); li.textContent = lines[i]; list.appendChild(li); }
    box.appendChild(list);
    function button(label, fn) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = 'min-height:44px;padding:0 14px;margin-right:8px;border:1px solid #647177;border-radius:2px;' +
        'background:#e8e4da;color:#1e262b;font:inherit;font-weight:600';
      b.onclick = fn;
      box.appendChild(b);
    }
    button('Reload', function () { location.reload(); });
    button('Clear cache and reload', function () {
      var jobs = [];
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) {
          return Promise.all(rs.map(function (r) { return r.unregister(); }));
        }));
      }
      if (window.caches) {
        jobs.push(caches.keys().then(function (ks) {
          return Promise.all(ks.map(function (k) { return caches.delete(k); }));
        }));
      }
      Promise.all(jobs).then(function () { location.reload(); }, function () { location.reload(); });
    });
    document.body.appendChild(box);
  }
  function arm() { setTimeout(show, 8000); }
  if (document.readyState === 'complete') arm(); else window.addEventListener('load', arm);
})();`
