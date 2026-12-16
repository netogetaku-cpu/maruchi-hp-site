<?php
/*
 * 丸智コーポレーション ホームページ：相談フォームの受け口（/contact/send.php）
 * 12-02 Claude 作成。
 *
 * 置き方：このファイルと config.php を /contact/ に置く。設定は config.php だけを書き換える。
 * 動き：
 *   GET  ?token=1  → 送信用の札（時刻つき）を返す。ページを開いたときに /assets/mt-send.js が取りに来る
 *   GET  ?ping=1   → メールを送る機能がサーバーにあるかを返す（確かめ用。個人情報は返さない）
 *   POST           → 入力を確かめて会社のアドレスへメールで送る。メールの入力があればお客様に控えを送る。結果を JSON で返す
 * 迷惑な送信への備え：札（ページを開いてから3秒以上・3時間以内）、同じ接続元からの回数の上限、必須の欄、文字数の上限、
 *   メールの見出しへの改行の差し込みを拒む。
 * 入力の内容はサーバーに保存しない（メールで送るだけ）。
 */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

$cfg = require __DIR__ . '/config.php';
date_default_timezone_set('Asia/Tokyo');
mb_language('Japanese');
mb_internal_encoding('UTF-8');

function out(array $a, int $code = 200): void { http_response_code($code); echo json_encode($a, JSON_UNESCAPED_UNICODE); exit; }
function sign(string $t, string $key): string { return hash_hmac('sha256', $t, $key); }
function clean(string $v, int $max): string {
  $v = str_replace(["\r\n", "\r"], "\n", $v);
  $v = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $v) ?? '';
  return mb_substr(trim($v), 0, $max);
}
function oneline(string $v): string { return trim(preg_replace('/[\r\n]+/', ' ', $v) ?? ''); }

$ready = isset($cfg['to']) && strpos((string)$cfg['to'], '@') !== false && strpos((string)$cfg['to'], 'example.') === false
  && isset($cfg['secret']) && strlen((string)$cfg['secret']) >= 32;

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
  if (isset($_GET['ping'])) out(['ok' => true, 'ready' => $ready, 'mail' => function_exists('mb_send_mail')]);
  if (isset($_GET['token'])) { $t = (string)time(); out(['ok' => true, 't' => $t . '.' . sign($t, (string)$cfg['secret'])]); }
  out(['ok' => false], 400);
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') out(['ok' => false], 405);
if (!$ready) { error_log('maruchi send.php: config.php の to / secret が未設定'); out(['ok' => false, 'msg' => 'setup'], 503); }

// 札：ページを開いてから3秒以上・3時間以内
$tok = (string)($_POST['t'] ?? '');
$parts = explode('.', $tok, 2);
if (count($parts) !== 2 || !hash_equals(sign($parts[0], (string)$cfg['secret']), $parts[1])) out(['ok' => false, 'msg' => 'token'], 400);
$age = time() - (int)$parts[0];
if ($age < 3 || $age > 10800) out(['ok' => false, 'msg' => 'token'], 400);

// 回数の上限：同じ接続元から10分に5回まで（接続元はハッシュにして一時フォルダに置く）
$ip = (string)($_SERVER['REMOTE_ADDR'] ?? '');
$rl = sys_get_temp_dir() . '/maruchi_form_' . substr(hash('sha256', $ip . (string)$cfg['secret']), 0, 24);
$now = time(); $hits = [];
if (is_file($rl)) { $hits = array_filter(array_map('intval', explode(',', (string)file_get_contents($rl))), fn($x) => $x > $now - 600); }
if (count($hits) >= 5) out(['ok' => false, 'msg' => 'rate'], 429);
$hits[] = $now; @file_put_contents($rl, implode(',', $hits), LOCK_EX);

// 受け取る欄（名前 → 文字数の上限）。ここに無い欄は捨てる
$fields = ['page' => 200, 'kind' => 100, 'qfp' => 20, 'qfc' => 40, 'qtp' => 20, 'qtc' => 40, 'cargo' => 200, 'nisugata' => 200,
  'date' => 20, 'date2' => 20, 'days' => 100, 'trucks' => 50, 'weight' => 100, 'car' => 100, 'cond' => 300,
  'vtype' => 100, 'vehicle' => 100, 'vname' => 100, 'units' => 50, 'plate' => 100, 'drive' => 50,
  'note' => 2000, 'company' => 100, 'person' => 100, 'tel' => 30, 'email' => 200];
$val = [];
foreach ($fields as $k => $max) {
  if (!isset($_POST[$k])) continue;
  $v = $_POST[$k];
  if (is_array($v)) $v = implode($k === 'nisugata' ? '、' : '・', array_map(fn($x) => oneline(clean((string)$x, 100)), array_slice($v, 0, 20)));
  $v = clean((string)$v, $max);
  if ($k !== 'note') $v = oneline($v);
  if ($v !== '') $val[$k] = $v;
}
foreach (['person', 'tel'] as $k) if (empty($val[$k])) out(['ok' => false, 'msg' => 'required'], 400);
$telDigits = preg_replace('/\D/', '', mb_convert_kana($val['tel'], 'n')) ?? '';
if (!preg_match('/^0\d{9,10}$/', $telDigits)) out(['ok' => false, 'msg' => 'tel'], 400);
$email = $val['email'] ?? '';
if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) out(['ok' => false, 'msg' => 'email'], 400);

// どのフォームから来たか（陸送のページか、輸送の相談か）
$isRiku = strpos($val['page'] ?? '', 'rikuso') !== false;
$kind = $isRiku ? '車両の陸送' : ($val['kind'] ?? 'ご相談');
// 日付は「2026年12月5日（土）」の形に
function jdate(string $v): string {
  if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $v, $m)) return $v;
  $w = ['日', '月', '火', '水', '木', '金', '土'][(int)date('w', mktime(0, 0, 0, (int)$m[2], (int)$m[3], (int)$m[1]))];
  return (int)$m[1] . '年' . (int)$m[2] . '月' . (int)$m[3] . '日（' . $w . '）';
}
foreach (['date', 'date2'] as $k) if (isset($val[$k])) $val[$k] = jdate($val[$k]);
// 区間は1行に（積み地 → 降ろし地）
$from = trim(($val['qfp'] ?? '') . ' ' . ($val['qfc'] ?? ''));
$to = trim(($val['qtp'] ?? '') . ' ' . ($val['qtc'] ?? ''));
$route = ($from === '' && $to === '') ? '' : ($from !== '' ? $from : '（未入力）') . ' → ' . ($to !== '' ? $to : '（未入力）');
// 補足から「運賃の目安で試算」の行を抜き出して、別の行にする
$est = ''; $note = $val['note'] ?? '';
if (preg_match('/^運賃の目安で試算：(.+)$/mu', $note, $m)) { $est = trim($m[1]); $note = trim(preg_replace('/^運賃の目安で試算：.+$\n?/mu', '', $note) ?? ''); }

// ご相談の内容（並び順もこの順）。陸送とそれ以外で項目の名前を変える
if ($isRiku) {
  $items = [['区間（引き取り先 → 納車先）', $route], ['引き取りの希望日', $val['date'] ?? ''], ['車種', $val['vtype'] ?? ''],
    ['大きさ', $val['vehicle'] ?? ''], ['メーカー・車名', $val['vname'] ?? ''], ['台数', $val['units'] ?? ''],
    ['ナンバーの状態', $val['plate'] ?? ''], ['運賃の目安（試算）', $est]];
} else {
  $k0 = $val['kind'] ?? '';
  $dl = strpos($k0, '定期') !== false ? '開始の希望日' : (strpos($k0, '臨時') !== false ? '期間のはじめ' : '希望日');
  $items = [['ご用件', $val['kind'] ?? ''], ['区間（積み地 → 降ろし地）', $route], ['荷姿', $val['nisugata'] ?? ''], ['数や大きさ', $val['cargo'] ?? ''],  // 12-17 荷姿は絵から選ぶ（いくつでも。「・」でつなぐ）
    [$dl, $val['date'] ?? ''], ['期間のおわり', $val['date2'] ?? ''], ['運行の曜日', $val['days'] ?? ''], ['台数', $val['trucks'] ?? ''],
    ['重さ', $val['weight'] ?? ''], ['車種の希望', $val['car'] ?? ''], ['積み降ろしの条件', $val['cond'] ?? ''],
    ['陸送する車', $val['vehicle'] ?? ''], ['陸送の台数', $val['units'] ?? ''], ['ナンバー', $val['plate'] ?? ''], ['自走', $val['drive'] ?? ''],
    ['運賃の目安（試算）', $est]];
}
$noteLabel = $isRiku ? '備考' : '補足';
function block(array $items, string $noteLabel, string $note): string {
  $b = '';
  foreach ($items as [$l, $v]) if ($v !== '') $b .= '・' . $l . '：' . $v . "\n";
  if ($note !== '') $b .= '・' . $noteLabel . "：\n" . $note . "\n";
  return $b;
}
$who = ($val['company'] ?? '') !== '' ? $val['company'] . ' ' . $val['person'] : $val['person'];
$autoOn = !empty($cfg['autoreply']) && $email !== '';

// 会社あてのメール
$subject = '【ホームページ】' . $kind . '：' . ($route !== '' ? mb_substr($route, 0, 40) . '　' : '') . mb_substr($who, 0, 40) . ' 様';
$body = 'ホームページの' . ($isRiku ? '陸送のフォーム' : '相談フォーム') . "から届きました。\n"
  . '受け付けた日時：' . date('Y年n月j日 H:i') . "\n"
  . "お客様には「3営業日以内にご連絡します」とお伝えしています。\n\n"
  . "【お客様】\n"
  . (($val['company'] ?? '') !== '' ? '・会社名：' . $val['company'] . "\n" : '')
  . '・お名前：' . $val['person'] . " 様\n"
  . '・電話番号：' . $val['tel'] . "\n"
  . '・メール：' . ($email !== '' ? $email . ($autoOn ? '（控えのメールを自動で送りました）' : '') : '（入力なし）') . "\n\n"
  . "【ご相談の内容】\n" . block($items, $noteLabel, $note) . "\n"
  . "――\n"
  . ($email !== '' ? "このメールに返信するとお客様のメールに届きます。\n" : "お客様のメールの入力が無いので、お返事はお電話でお願いします。\n")
  . '送信したページ：' . ($val['page'] ?? '') . "\n";

$headers = 'From: ' . mb_encode_mimeheader((string)$cfg['from_name']) . ' <' . $cfg['from'] . '>';
if ($email !== '') $headers .= "\r\nReply-To: " . $email;
$param = !empty($cfg['envelope_from']) ? '-f' . $cfg['from'] : '';
$sent = $param !== '' ? mb_send_mail((string)$cfg['to'], $subject, $body, $headers, $param)
                      : mb_send_mail((string)$cfg['to'], $subject, $body, $headers);
if (!$sent) { error_log('maruchi send.php: mb_send_mail が失敗'); out(['ok' => false, 'msg' => 'mail'], 500); }

// お客様への控え（config.php の autoreply が true で、メールの入力があるときだけ）
// 入力された文をそのまま他人に送る道具にされないよう、控えでは URL を伏せ、補足は 500 字までにする
if ($autoOn) {
  $mask = fn(string $v): string => preg_replace('~(https?://|www\.)\S+~iu', '（URLは省略）', $v) ?? '';
  $items2 = array_map(fn($x) => [$x[0], $mask($x[1])], $items);
  $note2 = $mask(mb_substr($note, 0, 500)) . (mb_strlen($note) > 500 ? '…（以下省略）' : '');
  $cond = $isRiku ? (string)($cfg['conditions_rikuso'] ?? '') : (string)($cfg['conditions'] ?? '');
  $ar = (($val['company'] ?? '') !== '' ? $mask($val['company']) . "\n" : '') . $mask($val['person']) . " 様\n\n"
    . (string)$cfg['autoreply_text'] . "\n\n"
    . "【ご相談の内容】\n" . block($items2, $noteLabel, $note2) . "\n"
    . ($cond !== '' ? "【お見積もりの条件】\n" . $cond . "\n\n" : '')
    . (string)$cfg['signature'];
  $h2 = 'From: ' . mb_encode_mimeheader((string)$cfg['from_name']) . ' <' . $cfg['from'] . '>'
    . "\r\nReply-To: " . (((string)($cfg['reply_to'] ?? '')) !== '' ? $cfg['reply_to'] : $cfg['to']);
  $param !== '' ? @mb_send_mail($email, (string)$cfg['autoreply_subject'], $ar, $h2, $param) : @mb_send_mail($email, (string)$cfg['autoreply_subject'], $ar, $h2);
}
out(['ok' => true]);
