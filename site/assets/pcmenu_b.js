/* PC のヘッダーのメニュー（案イ「下にずいっと」）の開け閉め。B 担当 2026-11-28（research/design/menu/pc/B/apply/）。
   書き出したページ（scripts/claude_site_export.py）で dc-site.js と同じく <script defer> で読む。
   - マウスを置いて 0.15秒で開く（通りすぎで開かないように）・離れて 0.2秒で閉じる・押しても開け閉め
   - Enter／Space（ボタンの押す動き）・↓ で開いて最初の項目へ・Esc で閉じてボタンへ戻る・外を押す／フォーカスがメニューの外へ出ると閉じる
   - 開いているあいだ：nav に .open と data-pm-g（印を付けるまとまり）、まとまりに .open、header に .pm-on、ボタン3つの aria-expanded="true"
   - document に付けるので、ページの組み立て直し（morphdom）のあとも効く。組み立て直しで aria-expanded が下書きの値に戻ったら付け直す
     （.open・.pm-on は dc-site.js の keepClasses で残る）。白い面の高さは、開くたびに中身から測って <head> の style に書く */
(() => {
  document.documentElement.classList.add('pm-js');
  let open = '';
  let tOpen = 0, tClose = 0;
  const nav = () => document.querySelector('.pm-vi');
  const hover = matchMedia('(hover: hover) and (pointer: fine)');
  const css = document.createElement('style');
  document.head.appendChild(css);
  const measure = () => {
    const n = nav(); const h = n && n.closest('header'); if (!h) return;
    const top = h.getBoundingClientRect().bottom;
    let bottom = top;
    n.querySelectorAll('.pm-p').forEach((p) => { bottom = Math.max(bottom, p.getBoundingClientRect().bottom); });
    const sh = Math.ceil(bottom - top + 38) + 'px';   // 閉じた姿の列は 10px 上にあるので、下の余白が 28px になる
    if (css.textContent.indexOf(sh) < 0) css.textContent = '.pm-vi{--pm-sh:' + sh + '}';
  };
  const apply = () => {
    const n = nav(); if (!n) return;
    n.querySelectorAll('[data-pm-b]').forEach((b) => {
      const on = String(open !== '');
      if (b.getAttribute('aria-expanded') !== on) b.setAttribute('aria-expanded', on);
      b.closest('.pm-g').classList.toggle('open', open === b.dataset.pmB);
    });
    n.classList.toggle('open', open !== '');
    if (open) n.dataset.pmG = open; else delete n.dataset.pmG;
    const h = n.closest('header'); if (h) h.classList.toggle('pm-on', open !== '');
  };
  const set = (g, focus) => {
    clearTimeout(tOpen); clearTimeout(tClose);
    const was = open;
    open = g || '';
    if (open && !was) measure();
    apply();
    if (open && focus) { const a = nav().querySelector('#pm-p' + open + ' a'); if (a) a.focus(); }
  };
  const btnOf = (g) => nav() && nav().querySelector('[data-pm-b="' + g + '"]');
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pm-b]');
    if (b) { set(open === b.dataset.pmB ? '' : b.dataset.pmB); return; }
    if (open && !e.target.closest('.pm-p')) set('');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open) {
      const inG = document.activeElement && document.activeElement.closest('.pm-g');
      const g = inG ? inG.dataset.g : open; set(''); const b = btnOf(g); if (b) b.focus(); return;
    }
    const b = e.target.closest && e.target.closest('[data-pm-b]');
    if (b && e.key === 'ArrowDown') { e.preventDefault(); set(b.dataset.pmB, true); }
  });
  document.addEventListener('focusin', (e) => {
    if (!open) return;
    const g = e.target.closest('.pm-g');
    if (!g) { set(''); return; }
    if (g.dataset.g !== open) { open = g.dataset.g; apply(); }
  });
  document.addEventListener('mouseover', (e) => {
    if (!hover.matches) return;
    const g = e.target.closest('.pm-g'), inSheet = e.target.closest('.pm-sheet');
    if (g || inSheet) {
      clearTimeout(tClose);
      if (g && g.dataset.g !== open) { clearTimeout(tOpen); tOpen = setTimeout(() => set(g.dataset.g), open ? 0 : 150); }
    } else if (open) { clearTimeout(tOpen); clearTimeout(tClose); tClose = setTimeout(() => set(''), 200); }
    else clearTimeout(tOpen);
  });
  addEventListener('resize', () => { if (open) measure(); });
  new MutationObserver(() => {
    const n = nav(); if (!n) return;
    if ([...n.querySelectorAll('[data-pm-b]')].some((b) => b.getAttribute('aria-expanded') !== String(open !== ''))) apply();
  }).observe(document.documentElement, {subtree: true, attributes: true, attributeFilter: ['aria-expanded']});
})();
