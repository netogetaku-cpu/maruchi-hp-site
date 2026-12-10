<?php
/*
 * 丸智コーポレーション ホームページ：運賃の目安の距離（道のり）の受け口（/contact/route.php）
 * 12-04 Claude 作成。
 *
 * 置き方：このファイルと route_cities.json を /contact/ に置く。設定は config.php の google_key と google_daily_max。
 * 動き：
 *   POST  fp・fc（出発の都道府県の番号・市区町村名）と tp・tc（到着）
 *         → Google の Routes API に車の道のりを聞き、km を JSON で返す（場所は「福島県福島市」の形の地名で渡す）
 *         成功 {"ok":true,"km":285}　だめなとき {"ok":false,"why":"…"}（ページは今までの計算で金額を出す）
 * 守り：POST だけ。同じサイトのページからだけ。市区町村は route_cities.json にある組だけ（位置はこの一覧から引く。外から位置は受け取らない）。
 *   同じ接続元から10分に20回まで。全体で1日に google_daily_max 回まで。
 * Google から受け取った距離はサーバーに保存しない（数えるのは回数だけ）。キーは応答にもログにも出さない。
 */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

function out(array $a, int $code = 200): void { http_response_code($code); echo json_encode($a, JSON_UNESCAPED_UNICODE); exit; }
function no(string $why, int $code = 200): void { out(['ok' => false, 'why' => $why], $code); }

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') { header('Allow: POST'); no('method', 405); }

// 同じサイトのページからの呼び出しだけ（Origin、無ければ Referer の host がこのサイトと同じ）
function hostOf(string $h): string { return (string)preg_replace('/:(80|443)$/', '', strtolower(trim($h))); }
$self = hostOf((string)($_SERVER['HTTP_HOST'] ?? ''));
$from = (string)($_SERVER['HTTP_ORIGIN'] ?? '');
if ($from === '' || $from === 'null') $from = (string)($_SERVER['HTTP_REFERER'] ?? '');
$u = $from !== '' ? parse_url($from) : false;
$fromHost = (is_array($u) && isset($u['host'])) ? hostOf($u['host'] . (isset($u['port']) ? ':' . $u['port'] : '')) : '';
$site = (string)($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '');
if ($self === '' || $fromHost !== $self || ($site !== '' && $site !== 'same-origin')) no('origin', 403);

$cfg = require __DIR__ . '/config.php';
date_default_timezone_set('Asia/Tokyo');
$key = trim((string)($cfg['google_key'] ?? ''));
if ($key === '') no('nokey');   // キーを入れるまでは Google を呼ばない

// 出発と到着：都道府県の番号と市区町村名。一覧（route_cities.json）にある組だけ受ける
$list = json_decode((string)@file_get_contents(__DIR__ . '/route_cities.json'), true);
if (!is_array($list) || !isset($list['c']) || !is_array($list['c'])) { error_log('maruchi route.php: route_cities.json が読めない'); no('setup'); }
function place(array $c, string $k): ?array {
  $p = $_POST[$k . 'p'] ?? null; $n = $_POST[$k . 'c'] ?? null;
  if (!is_string($p) || !is_string($n) || !preg_match('/^\d{1,2}$/', $p) || $n === '' || strlen($n) > 60) return null;
  $v = $c[(int)$p][$n] ?? null;
  return (is_array($v) && count($v) === 2 && is_numeric($v[0]) && is_numeric($v[1])) ? [(float)$v[0], (float)$v[1]] : null;
}
$a = place($list['c'], 'f'); $b = place($list['c'], 't');
if ($a === null || $b === null) no('place', 400);
if ($_POST['fp'] === $_POST['tp'] && $_POST['fc'] === $_POST['tc']) no('same');   // 同じ市区町村どうしは聞かない

// 回数の上限①：同じ接続元から10分に20回まで（接続元はハッシュにして一時フォルダに置く。send.php と同じやり方）
$tmp = sys_get_temp_dir();
$salt = (string)($cfg['secret'] ?? '');
$ip = (string)($_SERVER['REMOTE_ADDR'] ?? '');
$rl = $tmp . '/maruchi_route_' . substr(hash('sha256', $ip . $salt), 0, 24);
$now = time(); $hits = [];
if (is_file($rl)) { $hits = array_filter(array_map('intval', explode(',', (string)file_get_contents($rl))), fn($x) => $x > $now - 600); }
if (count($hits) >= 20) no('rate', 429);
$hits[] = $now; @file_put_contents($rl, implode(',', $hits), LOCK_EX);

// 回数の上限②：全体で1日に google_daily_max 回まで（日付と回数だけを一時フォルダに置く。日付が変わったら0に戻る）
$max = (int)($cfg['google_daily_max'] ?? 300);
$df = $tmp . '/maruchi_route_day_' . substr(hash('sha256', 'day' . $salt), 0, 24);
$today = date('Y-m-d'); $go = false;
$fh = @fopen($df, 'c+');
if ($fh !== false) {
  if (flock($fh, LOCK_EX)) {
    $p = explode(',', (string)stream_get_contents($fh), 2);
    $n = (count($p) === 2 && $p[0] === $today) ? (int)$p[1] : 0;
    if ($n < $max) { ftruncate($fh, 0); rewind($fh); fwrite($fh, $today . ',' . ($n + 1)); fflush($fh); $go = true; }
    flock($fh, LOCK_UN);
  }
  fclose($fh);
}
if (!$go) no('limit');   // 数えられないときも呼ばない

// Google の Routes API（computeRoutes）。交通状況を使わない道のり（TRAFFIC_UNAWARE）で、返してもらうのは距離だけ
$endpoint = trim((string)($cfg['google_endpoint'] ?? ''));
if ($endpoint === '') $endpoint = 'https://routes.googleapis.com/directions/v2:computeRoutes';
// 出発と到着は「福島県福島市」の形の地名で渡す。結果に出す Google の地図（下の map）にも同じ地名を渡すので、
// 金額に使う距離と地図の中に出る距離が同じ場所どうしの道のりになる（12-04 本人：計算の距離と地図に出る値を同じにしたい）。
// 地名は一覧（route_cities.json）にある物だけ。都道府県名の一覧が無い時は役所の緯度・経度で渡す
$pn = (isset($list['p']) && is_array($list['p'])) ? $list['p'] : [];
$nameOf = function (string $k) use ($pn): string {
  $p = $pn[(int)$_POST[$k . 'p']] ?? null;
  return (is_string($p) && $p !== '') ? $p . (string)$_POST[$k . 'c'] : '';
};
$on = $nameOf('f'); $dn = $nameOf('t'); $byName = ($on !== '' && $dn !== '');
$body = (string)json_encode([
  'origin' => $byName ? ['address' => $on] : ['location' => ['latLng' => ['latitude' => $a[0], 'longitude' => $a[1]]]],
  'destination' => $byName ? ['address' => $dn] : ['location' => ['latLng' => ['latitude' => $b[0], 'longitude' => $b[1]]]],
  'travelMode' => 'DRIVE',
  'routingPreference' => 'TRAFFIC_UNAWARE',
  'routeModifiers' => ['avoidFerries' => true],
  'regionCode' => 'JP',
], JSON_UNESCAPED_UNICODE);
$headers = ['Content-Type: application/json', 'X-Goog-Api-Key: ' . $key, 'X-Goog-FieldMask: routes.distanceMeters'];
$status = 0; $res = false;
if (function_exists('curl_init')) {
  $ch = curl_init($endpoint);
  curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_HTTPHEADER => $headers,
    CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => false, CURLOPT_NOSIGNAL => true,
    CURLOPT_CONNECTTIMEOUT_MS => 2000, CURLOPT_TIMEOUT_MS => 3500]);   // 待つのは合計3.5秒まで
  $res = curl_exec($ch);
  $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
  curl_close($ch);
} elseif (ini_get('allow_url_fopen')) {
  $ctx = stream_context_create(['http' => ['method' => 'POST', 'header' => implode("\r\n", $headers), 'content' => $body,
    'timeout' => 3.5, 'ignore_errors' => true, 'follow_location' => 0]]);
  $res = @file_get_contents($endpoint, false, $ctx);
  if (isset($http_response_header[0]) && preg_match('/\s(\d{3})(\s|$)/', (string)$http_response_header[0], $m)) $status = (int)$m[1];
} else {
  error_log('maruchi route.php: curl も allow_url_fopen も使えない'); no('setup');
}
if ($res === false || $status === 0) no('timeout');   // つながらない・時間切れ
$j = json_decode((string)$res, true);
if ($status !== 200) {
  $st = is_array($j) && isset($j['error']['status']) && is_string($j['error']['status']) ? preg_replace('/[^A-Z_]/', '', $j['error']['status']) : '';
  error_log('maruchi route.php: Google の応答 ' . $status . ($st !== '' ? ' ' . $st : ''));
  no('google');
}
$meters = (is_array($j) && isset($j['routes'][0]['distanceMeters']) && is_numeric($j['routes'][0]['distanceMeters'])) ? (int)$j['routes'][0]['distanceMeters'] : 0;
if ($meters <= 0) no('noroute');   // 道が見つからない（routes が空）
$km = (int)max(1, round($meters / 1000));
if ($km > 3000) no('noroute');
$ret = ['ok' => true, 'km' => $km];
// 結果の下に出す地図（Maps Embed API の経路の表示）の宛先。地図用のキー（config.php の google_embed_key）が入っている時だけ返す。
// このキーはページの中（iframe の宛先）に出る物。Google Cloud の側で、使える API を Maps Embed API だけ・使えるサイトを自分のサイトだけに絞っておく。
// 道のりのキー（google_key）とは別の物で、こちらは応答に出さない
$mk = trim((string)($cfg['google_embed_key'] ?? ''));
if ($mk !== '' && preg_match('/^[A-Za-z0-9_\-]{20,80}$/', $mk)) {
  // 出発と到着は「福島県福島市」の形の地名で渡す（緯度・経度で渡すと、地図の上の札が番地や建物名になって読みにくい。12-04 に本物の埋め込み地図で確かめた）。
  // 地名は一覧（route_cities.json）にある物だけ。都道府県名の一覧が無い時は緯度・経度で渡す
  $f = function ($v) { return rtrim(rtrim(sprintf('%.6F', (float)$v), '0'), '.'); };
  if ($byName) { $o = rawurlencode($on); $d = rawurlencode($dn); }
  else { $o = $f($a[0]) . ',' . $f($a[1]); $d = $f($b[0]) . ',' . $f($b[1]); }
  $ret['map'] = 'https://www.google.com/maps/embed/v1/directions?key=' . rawurlencode($mk)
    . '&origin=' . $o . '&destination=' . $d
    . '&mode=driving&avoid=ferries&units=metric&language=ja&region=JP';
}
out($ret);
