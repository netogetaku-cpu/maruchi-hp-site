/* ブログの記事のページの動き（見本 BlogPost.html と同じ：スマホのメニューの開け閉め・下へ読むと上の帯を隠す・帯が見えたら出す）。claude_blog_static_1210.py */
(function () {
  var d = document, h = d.documentElement, from = null;
  function menu(open, back) {
    if (open) from = d.activeElement;
    h.classList.toggle('spm-lock', open);
    var m = d.getElementById('spmenu'); if (m) m.classList.toggle('open', open);
    d.querySelectorAll('[aria-controls="spmenu"]').forEach(function (b) { b.setAttribute('aria-expanded', open ? 'true' : 'false'); });
    if (!open && back === false) return;
    setTimeout(function () { var el = open ? d.getElementById('spclose') : from; if (el && el.focus) el.focus({ preventScroll: true }); }, 0);
  }
  d.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-sp]'); if (!t) return;
    var k = t.getAttribute('data-sp');
    if (k === 't') menu(!h.classList.contains('spm-lock')); else if (k === 'c') menu(false); else menu(false, false);
  });
  window.addEventListener('keydown', function (e) {
    var open = h.classList.contains('spm-lock');
    if (e.key === 'Escape' && open) menu(false);
    if (e.key === 'Tab' && open) {
      var m = d.getElementById('spmenu'); if (!m) return;
      var L = Array.prototype.filter.call(m.querySelectorAll('a[href],button:not([disabled])'), function (x) { return x.offsetParent !== null; });
      if (!L.length) return;
      var i = L.indexOf(d.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); L[L.length - 1].focus(); }
      else if (!e.shiftKey && (i < 0 || i === L.length - 1)) { e.preventDefault(); L[0].focus(); }
    }
  });
  var y0 = window.scrollY, raf = 0;
  window.addEventListener('scroll', function () {
    if (raf) return;
    raf = requestAnimationFrame(function () {
      raf = 0; var y = window.scrollY, dy = y - y0;
      h.classList.toggle('sph-y', y > 56);
      if (y > 120 && Math.abs(dy) < 8) return;
      var sb = d.querySelector('.spb'), sr = sb && sb.getBoundingClientRect();
      var barOn = !!(sr && sr.height > 0 && getComputedStyle(sb).display !== 'none' && sr.bottom <= window.innerHeight + 1 && sr.top >= 0);
      if (y > 120 && dy > 0 && barOn && !h.classList.contains('spm-lock')) h.classList.add('sph-hide');
      else if (!barOn || dy < 0 || y <= 120) h.classList.remove('sph-hide');
      y0 = y;
    });
  }, { passive: true });
  d.addEventListener('focusin', function (e) { var t = e.target; if (t && t.matches && t.matches('input,select,textarea')) h.classList.remove('sph-hide'); });
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (en) {
      var on = new Set((h.getAttribute('data-amb-on') || '').split(' ').filter(Boolean));
      en.forEach(function (x) { var k = x.target.getAttribute('data-amb'); if (x.isIntersecting) on.add(k); else on.delete(k); });
      h.setAttribute('data-amb-on', Array.from(on).join(' '));
    }, { threshold: 0 });
    d.querySelectorAll('.dv[data-amb]').forEach(function (el) { io.observe(el); });
  }
})();
