/* 丸智トップ「運賃を試算する」専用。既存のボタンも計算処理も変更しない。 */
(() => {
  'use strict';
  const key = 'mt.fareBanner.closed.v1';
  function start() {
    const slot = document.getElementById('mt-fare-slot');
    const hero = document.querySelector('#top[data-sec="hero"]');
    const road = document.querySelector('.dv[data-dv="hero"]');
    if (!slot || !hero || !road || slot.dataset.ready || slot.nextElementSibling !== road) return;
    const actions = hero.querySelector('.h-bt');
    const link = slot.querySelector('a');
    const image = slot.querySelector('img');
    const button = slot.querySelector('button');
    if (!actions || !link || !image || !button || !hero.querySelector('a[href="' + link.getAttribute('href') + '"]')) return;
    slot.dataset.ready = '1';
    function closed() {
      try { return sessionStorage.getItem(key) === '1'; } catch (_) { return false; }
    }
    if (closed()) return;
    const bar = document.querySelector('nav.spb');
    const header = document.querySelector('header.hd');
    const mobile = matchMedia('(max-width: 959px)');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const abort = new AbortController();
    const events = {signal: abort.signal, passive: true};
    let seen = false, active = false, frame = 0;
    const delay = setTimeout(() => { active = true; schedule(); }, 2000);
    const sizes = window.ResizeObserver ? new ResizeObserver(schedule) : null;
    for (const node of [hero, road, actions, bar, header]) if (node) sizes?.observe(node);
    const menu = new MutationObserver(schedule);
    for (const node of [header, bar, document.getElementById('spmenu')]) {
      if (node) menu.observe(node, {subtree: true, attributes: true, attributeFilter: ['aria-expanded','aria-hidden','class']});
    }
    function stop() {
      active = false;
      clearTimeout(delay);
      cancelAnimationFrame(frame);
      abort.abort();
      menu.disconnect();
      sizes?.disconnect();
    }
    function busy() {
      return document.hidden || document.documentElement.classList.contains('spm-lock') ||
        document.querySelector('.spm.open, header [aria-expanded="true"], .spb [aria-expanded="true"], dialog[open]') ||
        document.activeElement?.matches('input, textarea, select, [contenteditable="true"]');
    }
    function schedule() {
      if (active && !frame) frame = requestAnimationFrame(place);
    }
    function place() {
      frame = 0;
      if (!active) return;
      if (closed()) { slot.hidden = true; stop(); return; }
      const r = road.getBoundingClientRect();
      if (!seen && r.bottom <= 0) { stop(); return; }
      if (busy() || !image.complete || !image.naturalWidth || !r.height ||
          getComputedStyle(slot).position !== 'relative') {
        slot.hidden = true;
        return;
      }
      const small = mobile.matches;
      const height = small ? 72 : 126;
      const low = (small && bar) ? bar.getBoundingClientRect().height : 0;
      const edge = window.innerHeight - low - 10;
      // 基準は道路。低い画面でも追従表示にせず、全体が見えるまで待つ。
      const minY = Math.max(small ? 0 : -36, actions.getBoundingClientRect().bottom - r.top + 10);
      const maxY = r.height - height - (small ? 8 : 5);
      const preferred = Math.min(r.height - (small ? 10 : 15), edge - (r.top + window.scrollY)) - height;
      const y = Math.max(minY, Math.round(preferred));
      const top = r.top + y;
      const head = Math.max(0, header?.getBoundingClientRect().bottom || 0);
      if (y > maxY || r.width < (small ? 300 : 488) || top + height > edge + 1 || top < head + 4) {
        slot.hidden = true;
        return;
      }
      slot.style.setProperty('--mtf-y', y + 'px');
      slot.hidden = false;
      if (!seen) {
        seen = true;
        if (!reduce.matches) {
          slot.classList.add('mtf-enter');
          setTimeout(() => slot.classList.remove('mtf-enter'), 340);
        }
      }
    }
    function dismiss() {
      if (slot.hidden || !active) return;
      stop();
      try { sessionStorage.setItem(key, '1'); } catch (_) { /* このページでのみ保持 */ }
      if (slot.contains(document.activeElement)) {
        actions.querySelector('a[href="' + link.getAttribute('href') + '"]')?.focus({preventScroll:true});
      }
      slot.classList.remove('mtf-enter');
      slot.inert = true;
      if (reduce.matches) { slot.hidden = true; return; }
      slot.classList.add('mtf-exit');
      setTimeout(() => { slot.hidden = true; }, 110);
    }
    button.addEventListener('click', dismiss, events);
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing && !busy()) dismiss();
    }, {...events, capture:true});
    for (const name of ['resize','scroll','pageshow','focusin','focusout']) window.addEventListener(name, schedule, events);
    document.addEventListener('visibilitychange', schedule, events);
    image.addEventListener('load', schedule, events);
    image.addEventListener('error', () => { slot.hidden = true; }, events);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once:true});
  else start();
})();
