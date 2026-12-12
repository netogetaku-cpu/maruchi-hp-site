/* 試作の .dc.html を、ふつうのホームページとして動かすための小さな仕組み（claude_site_export.py が各ページに付ける）。
   - ページの中身（{{ }}・<sc-for>・<sc-if> の入った下書き）を、ページの台本（class Component）の renderVals() の値で組み立てる
   - 押す・選ぶ・送る（onClick・onChange・onSubmit）を台本の関数につなぐ
   - setState のたびに組み立て直し、morphdom で変わった所だけ入れ替える（入力中の文字や選んだ項目は消さない）
   作り：Claude（2026-11-26）。morphdom は MIT ライセンス（morphdom-LICENSE.txt） */
(function () {
  'use strict';
  var BOOL = { checked: 1, hidden: 1, disabled: 1, selected: 1, open: 1, required: 1 };
  var fns = [];
  var comp = null;
  var queued = false;
  var afterRender = [];

  function json(id) {
    var el = document.getElementById(id);
    return el ? JSON.parse(el.textContent) : null;
  }

  function lookup(path, scopes) {
    path = path.trim();
    if (path === 'true') return true;
    if (path === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(path)) return parseFloat(path);
    var parts = path.split('.'), head = parts[0];
    for (var i = scopes.length - 1; i >= 0; i--) {
      var sc = scopes[i];
      if (sc && Object.prototype.hasOwnProperty.call(sc, head)) {
        var v = sc[head];
        for (var j = 1; j < parts.length; j++) v = (v !== null && typeof v === 'object') ? v[parts[j]] : undefined;
        return v;
      }
    }
    return undefined;
  }

  function text(v) {
    if (v === true) return 'true';
    if (v === false) return 'false';
    return v === null || v === undefined ? '' : String(v);
  }

  function esc(s, q) {
    s = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return q ? s.replace(/"/g, '&quot;') : s;
  }

  // 下書きの一部（sc タグを含まない所）の {{ }} を埋める
  function fill(t, scopes) {
    t = t.replace(/\s([a-zA-Z][\w:-]*)="\{\{\s*([^}]+?)\s*\}\}"/g, function (m, name, path) {
      var v = lookup(path, scopes);
      if (/^on[A-Z]/.test(name)) {
        if (typeof v !== 'function') return '';
        fns.push(v);
        return ' data-on-' + name.slice(2).toLowerCase() + '="' + (fns.length - 1) + '"';
      }
      var mark = (name === 'value' || name === 'checked' || name === 'open') ? ' data-dcb-' + name : '';
      if (BOOL[name]) return (v ? ' ' + name : '') + mark;
      if (name === 'aria-describedby' && text(v) === '') return '';
      return ' ' + name + '="' + esc(text(v), true) + '"' + mark;
    });
    t = t.replace(/(<select\b[^>]*?) value="([^"]*)" data-dcb-value/g, '$1 data-dcb-value="$2"');
    return t.replace(/\{\{\s*([^}]+?)\s*\}\}/g, function (m, path) { return esc(text(lookup(path, scopes)), true); });
  }

  function matchClose(t, start, tag) {
    var re = new RegExp('<' + tag + '\\b|</' + tag + '>', 'g'), depth = 0, m;
    re.lastIndex = start;
    while ((m = re.exec(t))) {
      if (m[0].charAt(1) === '/') { depth--; if (depth === 0) return [m.index, m.index + m[0].length]; }
      else depth++;
    }
    throw new Error('閉じていない ' + tag);
  }

  function expand(t, scopes) {
    var out = [], pos = 0, re = /<(sc-for|sc-if)\b([^>]*)>/g, m;
    while (true) {
      re.lastIndex = pos;
      m = re.exec(t);
      if (!m) { out.push(fill(t.slice(pos), scopes)); return out.join(''); }
      out.push(fill(t.slice(pos, m.index), scopes));
      var tag = m[1], attrs = m[2], ce = matchClose(t, m.index, tag), inner = t.slice(m.index + m[0].length, ce[0]);
      if (tag === 'sc-if') {
        var vp = /value="\{\{\s*([^}]+?)\s*\}\}"/.exec(attrs);
        if (vp && lookup(vp[1], scopes)) out.push(expand(inner, scopes));
      } else {
        var lp = /list="\{\{\s*([^}]+?)\s*\}\}"/.exec(attrs), as = /as="(\w+)"/.exec(attrs);
        var list = (lp && lookup(lp[1], scopes)) || [];
        for (var i = 0; i < list.length; i++) {
          var sc = { $index: i };
          sc[as ? as[1] : 'item'] = list[i];
          out.push(expand(inner, scopes.concat([sc])));
        }
      }
      pos = ce[1];
    }
  }

  // 台本が手で付けた class（スクロールで出す印など）は残す。下書きの class との差だけを足し戻す
  function keepClasses(f, t) {
    var prev = f.getAttribute('data-dcc');
    if (prev === null) return;
    var was = prev.split(/\s+/), extra = [];
    for (var i = 0; i < f.classList.length; i++) {
      var c = f.classList[i];
      if (was.indexOf(c) < 0 && !t.classList.contains(c)) extra.push(c);
    }
    if (extra.length) t.className = (t.className + ' ' + extra.join(' ')).trim();
  }

  function syncAttrs(f, t) {
    var i, a;
    for (i = f.attributes.length - 1; i >= 0; i--) { a = f.attributes[i]; if (!t.hasAttribute(a.name)) f.removeAttribute(a.name); }
    for (i = 0; i < t.attributes.length; i++) { a = t.attributes[i]; if (f.getAttribute(a.name) !== a.value) f.setAttribute(a.name, a.value); }
  }

  function beforeUpdate(f, t) {
    // 12-02：data-dc-keep の付いた要素は組み立て直しで触らない（公開版でブログ欄を WordPress の記事に差し替えるため）
    if (f.hasAttribute && f.hasAttribute('data-dc-keep')) return false;
    keepClasses(f, t);
    var tag = f.nodeName;
    if (tag === 'INPUT') {
      var ty = (f.getAttribute('type') || 'text').toLowerCase();
      if (ty === 'radio' || ty === 'checkbox') { if (!t.hasAttribute('data-dcb-checked')) t.checked = f.checked; }
      else if (!t.hasAttribute('data-dcb-value')) t.value = f.value;  // 入力中の文字は消さない
    } else if (tag === 'TEXTAREA') {
      if (!t.hasAttribute('data-dcb-value')) t.value = f.value;
    } else if (tag === 'DETAILS') {
      if (!t.hasAttribute('data-dcb-open')) t.open = f.open;
    } else if (tag === 'SELECT') {
      var keep = f.value;
      syncAttrs(f, t);
      if (f.innerHTML !== t.innerHTML) f.innerHTML = t.innerHTML;
      if (t.hasAttribute('data-dcb-value')) f.value = t.getAttribute('data-dcb-value') || '';
      else {
        for (var i = 0; i < f.options.length; i++) if (f.options[i].value === keep) { f.value = keep; break; }
      }
      return false;
    }
    if (f.isEqualNode(t)) return false;
    return true;
  }

  function render() {
    queued = false;
    fns = [];
    var vals = comp && comp.renderVals ? comp.renderVals() : {};
    var html = expand(BODY, [vals || {}]);
    var t = document.createElement('body');
    t.innerHTML = html;
    var withClass = t.querySelectorAll('[class]');
    for (var i = 0; i < withClass.length; i++) withClass[i].setAttribute('data-dcc', withClass[i].getAttribute('class'));
    window.morphdom(document.body, t, { childrenOnly: true, onBeforeElUpdated: beforeUpdate });
    var cbs = afterRender; afterRender = [];
    cbs.forEach(function (cb) { try { cb(); } catch (e) { console.error(e); } });
  }

  function schedule(cb) {
    if (cb) afterRender.push(cb);
    if (queued) return;
    queued = true;
    Promise.resolve().then(render);
  }

  function DCLogic() {
    this.props = PROPS;
    this.state = {};
  }
  DCLogic.prototype.setState = function (o, cb) {
    var v = typeof o === 'function' ? o(this.state, this.props) : o;
    this.state = Object.assign({}, this.state, v || {});
    schedule(cb && cb.bind(this));
  };
  DCLogic.prototype.forceUpdate = function (cb) { schedule(cb && cb.bind(this)); };

  // 押す・選ぶ・送るを、ページ全体で1つずつ受けて、印（data-on-…）の付いた要素の関数を、内側から順に呼ぶ
  function dispatch(type, e) {
    var stopped = false;
    var ev = {
      type: type, target: e.target, nativeEvent: e, key: e.key, keyCode: e.keyCode, isComposing: e.isComposing,
      shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, button: e.button,
      preventDefault: function () { e.preventDefault(); },
      stopPropagation: function () { stopped = true; e.stopPropagation(); },
      currentTarget: null
    };
    Object.defineProperty(ev, 'defaultPrevented', { get: function () { return e.defaultPrevented; } });
    for (var el = e.target; el && el !== document; el = el.parentNode) {
      if (el.nodeType !== 1) continue;
      var id = el.getAttribute('data-on-' + type);
      if (id !== null && fns[id]) {
        ev.currentTarget = el;
        try { fns[id](ev); } catch (err) { console.error(err); }
        if (stopped) break;
      }
    }
  }
  function textLike(el) {
    if (!el) return false;
    if (el.nodeName === 'TEXTAREA') return true;
    if (el.nodeName !== 'INPUT') return false;
    var ty = (el.getAttribute('type') || 'text').toLowerCase();
    return ty !== 'radio' && ty !== 'checkbox' && ty !== 'file';
  }

  // 12-12：台本の値（data-dcb-…）と画面がずれている欄だけ、選び直したのと同じ合図を送る（上から順に。都道府県→市区町村の順になる）
  function resync() {
    var L = document.querySelectorAll('select[data-dcb-value],input[data-dcb-value],textarea[data-dcb-value],input[data-dcb-checked]'), todo = [], i, el, ty, b;
    for (i = 0; i < L.length; i++) {
      el = L[i]; ty = (el.getAttribute('type') || '').toLowerCase();
      if (ty === 'radio') { if (el.checked && !el.hasAttribute('checked')) todo.push(el); }
      else if (ty === 'checkbox') { if (el.checked !== el.hasAttribute('checked')) todo.push(el); }
      else {
        b = el.getAttribute('data-dcb-value') || '';
        if (el.value === b) continue;
        // 台本の値が選択肢に無い欄（市区町村がまだ無い等）は、ずれではないので触らない
        if (el.nodeName === 'SELECT' && !Array.prototype.some.call(el.options, function (o) { return o.value === b; })) continue;
        todo.push(el);
      }
    }
    todo.forEach(function (x) {
      if (!x.hasAttribute('data-on-change') && x.hasAttribute('data-on-click')) x.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      else x.dispatchEvent(new Event(textLike(x) ? 'input' : 'change', { bubbles: true }));
    });
  }

  var BODY, PROPS;
  function start() {
    BODY = json('dc-body') || '';
    PROPS = json('dc-props') || {};
    var src = json('dc-script');
    window.DCLogic = DCLogic;
    if (src) {
      try {
        var Comp = new Function('DCLogic', src + '\n;return typeof Component === "undefined" ? null : Component;')(DCLogic);
        if (Comp) comp = new Comp();
      } catch (e) { console.error(e); }
    }
    document.addEventListener('click', function (e) { dispatch('click', e); });
    document.addEventListener('submit', function (e) { dispatch('submit', e); });
    document.addEventListener('input', function (e) { if (textLike(e.target)) dispatch('change', e); });
    document.addEventListener('change', function (e) { if (!textLike(e.target)) dispatch('change', e); });
    render();
    if (comp && comp.componentDidMount) { try { comp.componentDidMount(); } catch (e) { console.error(e); } }
    // 12-12（公開後のレビュー）：戻る・再読み込みのとき、ブラウザが選択（都道府県・車種など）だけを元に戻し、台本の値は空のまま
    // ＝「都道府県は残っているのに市区町村が選べない」状態になる。ブラウザが戻した値を、台本へ伝え直す
    var nv = (window.performance && performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || {};
    if (nv.type === 'back_forward' || nv.type === 'reload') {
      setTimeout(resync, 0);
      window.addEventListener('pageshow', function () { setTimeout(resync, 0); }, { once: true });
    }
    // 別のページから #見出し の付いたリンクで来たときは、中身を組み立てたあとでそこへ移る
    var h = decodeURIComponent((location.hash || '').slice(1));
    if (h && /^[\w-]+$/.test(h)) {
      var target = document.getElementById(h);
      if (target) setTimeout(function () { target.scrollIntoView(); }, 0);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
