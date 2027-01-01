(function () {
  var MAX = 20;
  var early = []; /* errors raised before Sentry loads, replayed when it arrives */
  var queued = []; /* app events raised before Sentry loads, replayed the same way */
  function noteError(message, error) {
    if (early.length < MAX) early.push({ message: message, error: error });
  }
  window.addEventListener(
    'error',
    function (e) {
      /* A failed image or script has no Error object and no useful line: skip that noise. */
      if (!e.error && !e.message) return;
      noteError(
        (e.message || 'error') +
          ' @ ' +
          (e.filename || '') +
          ':' +
          (e.lineno || 0) +
          ':' +
          (e.colno || 0),
        e.error
      );
    },
    true
  );
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    noteError('unhandledrejection: ' + ((r && (r.message || String(r))) || 'rejection'), r);
  });
  /* The app reports its own events through this (see shareDiag); before Sentry arrives they
     wait in the queue instead of being dropped. */
  window.sentryReport = function (message, level) {
    if (window.Sentry && typeof Sentry.captureMessage === 'function') {
      Sentry.captureMessage(message, level || 'info');
    } else if (queued.length < MAX) {
      queued.push([message, level || 'info']);
    }
  };
  function addScript(src, crossOrigin, onload) {
    var s = document.createElement('script');
    s.async = true;
    s.src = src;
    if (crossOrigin) s.crossOrigin = 'anonymous';
    if (onload) s.addEventListener('load', onload);
    document.head.appendChild(s);
  }
  function startAnalytics() {
    if (location.hostname !== 'matrix135790.github.io') return;
    window.dataLayer = window.dataLayer || [];
    function gtag() {
      dataLayer.push(arguments);
    }
    window.gtag = gtag;
    gtag('js', new Date());
    gtag('config', 'G-F1DNZ22M9R');
    addScript('https://www.googletagmanager.com/gtag/js?id=G-F1DNZ22M9R');
  }
  function flush() {
    if (!window.Sentry) return;
    for (var i = 0; i < early.length; i++) {
      try {
        if (early[i].error && typeof Sentry.captureException === 'function')
          Sentry.captureException(early[i].error);
        else if (typeof Sentry.captureMessage === 'function')
          Sentry.captureMessage(early[i].message, 'error');
      } catch (_) {}
    }
    for (var j = 0; j < queued.length; j++) {
      try {
        Sentry.captureMessage(queued[j][0], queued[j][1]);
      } catch (_) {}
    }
    early.length = 0;
    queued.length = 0;
  }
  function startMonitoring() {
    /* Error monitoring is not a measurement: it can wait for idle time, with a ceiling. */
    function loadSentry() {
      addScript('https://js.sentry-cdn.com/34bed5856c55b4b388336d52b7c1144a.min.js', true, flush);
    }
    if ('requestIdleCallback' in window) requestIdleCallback(loadSentry, { timeout: 2000 });
    else setTimeout(loadSentry, 300);
  }
  var started = false;
  function afterLoad() {
    if (started) return;
    started = true;
    startAnalytics();
    startMonitoring();
  }
  if (document.readyState === 'complete') afterLoad();
  else {
    window.addEventListener('load', afterLoad, { once: true });
    /* A request that never finishes must not mean no analytics at all. */
    setTimeout(afterLoad, 3000);
  }
})();
