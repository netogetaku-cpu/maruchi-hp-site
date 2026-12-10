/* 公開版の運賃の目安：距離（道のり）を Google の Routes API で出すための問い合わせ（12-04 Claude）。
 * ページの台本（運賃の目安・陸送の運賃の目安の「試算する」）が
 *   window.MT_ROUTE(出発の都道府県の番号, 出発の市区町村, 到着の都道府県の番号, 到着の市区町村)
 * を呼ぶ。/contact/route.php に聞いて km（整数）を返す。だめなときは 0 を返し、ページは今までの計算で金額を出す。
 * 2.5秒で打ち切る。キーが未設定・回数の上限・route.php が無いときは、このページを開いている間はもう聞かない（MT_ROUTE.off）。
 * 地図用のキーが入っている時は、結果の下に出す Google の地図の宛先も受け取る（MT_ROUTE.maps）。
 * 受け取った距離はどこにも保存しない。プレビューにはこのファイルが無いので、今までの計算のまま。 */
(function () {
  var ENDPOINT = '/contact/route.php';
  var STOP = { nokey: 1, limit: 1, rate: 1, setup: 1, origin: 1, method: 1 };
  function ask(fp, fc, tp, tc) {
    if (ask.off || !window.fetch || !window.URLSearchParams) return Promise.resolve(0);
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 2500);
    var body = new URLSearchParams();
    body.set('fp', String(fp)); body.set('fc', String(fc)); body.set('tp', String(tp)); body.set('tc', String(tc));
    var opt = { method: 'POST', body: body, credentials: 'same-origin', cache: 'no-store' };
    if (ctl) opt.signal = ctl.signal;
    return fetch(ENDPOINT, opt)
      .then(function (r) {
        // JSON が返らない（route.php が無い・PHP が動いていない）ときは、もう聞かない
        if ((r.headers.get('content-type') || '').indexOf('application/json') < 0) { ask.off = true; return null; }
        return r.json();
      })
      .then(function (j) {
        clearTimeout(timer);
        if (j && j.ok === true && j.km > 0) {
          // 結果の下に出す地図（Maps Embed API の経路の表示）の宛先。地図用のキーが入っている時だけ route.php が返す。Google の地図の宛先だけを受け付ける
          if (typeof j.map === 'string' && j.map.indexOf('https://www.google.com/maps/embed/v1/directions?') === 0) ask.maps[String(fp) + '|' + fc + '|' + tp + '|' + tc] = j.map;
          return Math.round(j.km);
        }
        if (j && STOP[j.why]) ask.off = true;
        return 0;
      })
      .catch(function () { clearTimeout(timer); return 0; });
  }
  ask.off = false;
  ask.maps = Object.create(null);   // 出発と到着の組 → 地図の宛先（このページを開いている間だけ。保存しない）
  window.MT_ROUTE = ask;
})();
