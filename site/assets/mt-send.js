/* 公開版の相談フォームの送信（12-02 Claude）。
 * ページの台本（trySend）が入力を確かめたあと、window.MT_SEND(form, button) を呼ぶ。
 * /contact/send.php へ送り、うまくいけばボタンのリンク先（送信完了ページ）へ移る。失敗したらボタンの下に理由を出す。 */
(function () {
  var ENDPOINT = '/contact/send.php';
  var token = '';
  function getToken() {
    return fetch(ENDPOINT + '?token=1', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j && j.t) token = j.t; })
      .catch(function () {});
  }
  getToken();
  var MSG = {
    tel: '電話番号をもう一度お確かめください（数字10桁か11桁）。',
    email: 'メールアドレスをもう一度お確かめください。',
    required: 'お名前と電話番号をご記入ください。',
    rate: '短時間に送信が続いたため受け付けを一時止めています。しばらく時間をおいてからお試しください。',
  };
  var FALLBACK = '送信できませんでした。時間をおいてもう一度お試しいただくか、お電話（024-585-3384 受付時間 月〜金 9:00〜17:00）でご連絡ください。';
  function say(btn, text) {
    var box = btn.parentNode, p = box.querySelector('.mt-send-msg');
    if (!p) { p = document.createElement('p'); p.className = 'mt-send-msg'; p.setAttribute('role', 'alert');
      p.style.cssText = 'margin:12px 0 0;font-size:14px;line-height:1.8;color:#B3261E'; box.appendChild(p); }
    p.textContent = text;
  }
  function busy(btn, on) {
    if (on) { btn.setAttribute('aria-busy', 'true'); btn.style.opacity = '.6'; btn.style.pointerEvents = 'none'; }
    else { btn.removeAttribute('aria-busy'); btn.style.opacity = ''; btn.style.pointerEvents = ''; }
  }
  window.MT_SEND = function (form, btn) {
    if (!form || !btn || btn.getAttribute('aria-busy') === 'true') return;
    busy(btn, true); say(btn, '送信しています…');
    var go = function () {
      var fd = new FormData(form);
      // 選ぶ欄（都道府県など）は、番号ではなく見えている文字を送る
      Array.prototype.forEach.call(form.querySelectorAll('select[name]'), function (s) {
        var o = s.options[s.selectedIndex];
        if (o && o.value !== '') fd.set(s.name, o.text.trim());
      });
      // 同じ名前の欄が複数（積み降ろしの条件・運行の曜日のチェック）は「・」でつないで1つにする（サーバーは最後の1つしか受け取らないため）
      var seen = {};
      fd.forEach(function (v, k) { if (typeof v === 'string') { (seen[k] = seen[k] || []).push(v); } });
      // 12-17 荷姿は「段ボール・ケース」と名前に・を含むので、区切りを、にする
      Object.keys(seen).forEach(function (k) { if (seen[k].length > 1) fd.set(k, seen[k].join(k.indexOf('nisugata') === 0 ? '、' : '・')); });
      fd.append('page', location.pathname);
      fd.append('t', token);
      return fetch(ENDPOINT, { method: 'POST', body: fd, credentials: 'same-origin' })
        .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
        .then(function (j) {
          if (j && j.ok) { location.href = btn.getAttribute('href'); return; }
          if (j && j.msg === 'token') { return getToken().then(function () { busy(btn, false); say(btn, 'ページを開いてから時間がたったため、もう一度「この内容で相談する」を押してください。'); }); }
          busy(btn, false); say(btn, (j && MSG[j.msg]) || FALLBACK);
        })
        .catch(function () { busy(btn, false); say(btn, FALLBACK); });
    };
    if (token) go(); else getToken().then(go);
  };
})();
