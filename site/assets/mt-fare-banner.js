/* 丸智トップの運賃試算。画像が読めたら待機なしで一度だけ表示する。 */
(() => {
  'use strict';
  const key = 'mt.fareBanner.closed.v1';

  function start() {
    const slot = document.getElementById('mt-fare-slot');
    if (!slot || slot.dataset.ready) return;
    const image = slot.querySelector('img');
    const button = slot.querySelector('button');
    const link = slot.querySelector('a');
    if (!image || !button || !link) return;
    slot.dataset.ready = '1';

    function dismissed() {
      try { return sessionStorage.getItem(key) === '1'; } catch (_) { return false; }
    }
    if (dismissed()) return;

    const bar = document.querySelector('nav.spb');
    const compact = matchMedia('(max-width: 959px)');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const controller = new AbortController();
    const events = {signal: controller.signal, passive: true};
    const observer = bar && window.ResizeObserver ? new ResizeObserver(schedule) : null;
    let frame = 0, lastHeight = -1, entered = false;

    // 固定はCSSに任せ、下部メニューが画面に出た部分だけ避ける。
    function measure() {
      frame = 0;
      if (controller.signal.aborted) return;
      let h = 0;
      if (bar && compact.matches) {
        const r = bar.getBoundingClientRect();
        h = Math.ceil(Math.max(0, Math.min(window.innerHeight, r.bottom) - Math.max(0, r.top)));
      }
      if (h !== lastHeight) {
        slot.style.setProperty('--mtf-bar', h + 'px');
        lastHeight = h;
      }
    }
    function schedule() {
      if (!frame && !controller.signal.aborted) frame = requestAnimationFrame(measure);
    }
    function show() {
      if (controller.signal.aborted || !image.complete || !image.naturalWidth) return;
      if (getComputedStyle(slot).position !== 'fixed') return;
      measure();
      if (!entered && !reduce.matches) slot.classList.add('mtf-enter');
      entered = true;
      slot.hidden = false;
    }
    function stop(animate) {
      controller.abort();
      observer?.disconnect();
      cancelAnimationFrame(frame);
      slot.classList.remove('mtf-enter');
      slot.inert = true;
      if (!animate || reduce.matches) {
        slot.hidden = true;
        return;
      }
      slot.classList.add('mtf-exit');
      setTimeout(() => { slot.hidden = true; }, 110);
    }
    function close() {
      if (slot.hidden || controller.signal.aborted) return;
      try { sessionStorage.setItem(key, '1'); } catch (_) { /* このページでは閉じておく */ }
      if (slot.contains(document.activeElement)) {
        const prior = document.querySelector('#top .h-bt a[href="' + link.getAttribute('href') + '"]');
        if (prior && prior.getBoundingClientRect().bottom > 0) prior.focus({preventScroll:true});
      }
      stop(true);
    }

    button.addEventListener('click', close, events);
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
      if (document.querySelector('.spm.open, header [aria-expanded="true"], .spb [aria-expanded="true"], dialog[open]')) return;
      close();
    }, {...events, capture:true});
    slot.addEventListener('animationend', e => {
      if (e.animationName === 'mtf-in') slot.classList.remove('mtf-enter');
    }, events);
    if (bar) {
      observer?.observe(bar);
      window.addEventListener('scroll', () => { if (compact.matches) schedule(); }, events);
      window.addEventListener('resize', schedule, events);
      window.visualViewport?.addEventListener('resize', schedule, events);
    }
    window.addEventListener('pageshow', () => {
      if (dismissed()) stop(false);
      else show();
    }, events);
    image.addEventListener('load', show, events);
    image.addEventListener('error', () => { slot.hidden = true; }, events);
    show();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once:true});
  else start();
})();
