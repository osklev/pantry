/* Demo only: visitor counting for the public Pantry demo, in step with the portfolio's Umami setup (cookie-free, EU).
   build-demo.sh copies this next to index.html and adds it before Umami's script. It counts a page view plus the first
   visit to each tab, so the dashboard shows how far people get. The opt-out is the portfolio's (localStorage 'umami.disabled';
   ?notrack sets it, ?track clears it), and Do Not Track is honoured by the Umami tag itself. */
(function () {
  try {
    var KEY = 'umami.disabled', q = location.search;
    try {
      if (/[?&]notrack\b/.test(q)) localStorage.setItem(KEY, '1');
      if (/[?&]track\b/.test(q)) localStorage.removeItem(KEY);
    } catch (e) { /* storage blocked */ }
    var off = function () { try { return !!localStorage.getItem(KEY); } catch (e) { return false; } };
    window.umamiGate = function (type, payload) { return off() ? false : payload; };

    var seen = {}, queue = [];
    function send(name) {
      if (off()) return;
      if (window.umami && window.umami.track) window.umami.track(name, { page: 'pantry-demo' });
      else queue.push(name);
    }
    window.addEventListener('load', function flush() {
      if (window.umami && window.umami.track) { while (queue.length) send(queue.shift()); }
      else if (queue.length) setTimeout(flush, 1000);
    });
    function tab() {
      var m = location.hash.match(/^#\/(\w+)/), id = m ? m[1] : 'stock';
      if (seen[id]) return;
      seen[id] = 1;
      send('pantry-demo: ' + id);
    }
    window.addEventListener('hashchange', tab);
    tab();
  } catch (e) { /* never break the app for counting */ }
})();
