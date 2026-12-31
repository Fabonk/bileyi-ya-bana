/* Bileyi ya Bana, version HTML statique : what runs in the browser on every page.
   Theme, text size, "go to §", favourites, paragraphs highlighted by the reader, resume reading, highlighting of the
   searched words, list filters, quotation of the day. No server: everything is kept in this browser (localStorage). */
(function () {
  'use strict';
  var d = document, html = d.documentElement;
  var ROOT = html.getAttribute('data-root') || '';
  var KIND = html.getAttribute('data-kind') || 'page';
  var BYB = window.BYB = window.BYB || {};

  // ------------------------------------------------------------ small tools
  function get(k, def) {
    try { var v = localStorage.getItem('byb.' + k); return v == null ? def : JSON.parse(v); } catch (e) { return def; }
  }
  function set(k, v) { try { localStorage.setItem('byb.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  function setRaw(k, v) { try { if (v == null) localStorage.removeItem('byb.' + k); else localStorage.setItem('byb.' + k, v); } catch (e) { /* idem */ } }
  function getRaw(k) { try { return localStorage.getItem('byb.' + k); } catch (e) { return null; } }
  function norm(s) {
    return String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae');
  }
  function words(s) { return norm(s).match(/[a-z0-9]+/g) || []; }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }
  function $(sel, el) { return (el || d).querySelector(sel); }
  function $$(sel, el) { return Array.prototype.slice.call((el || d).querySelectorAll(sel)); }
  /** Path of the current page from the site root: "sermons/1963/63-0318.html". */
  function here() {
    var base = new URL(ROOT || './', location.href).href;
    var u = location.href.split('#')[0].split('?')[0];
    return u.indexOf(base) === 0 ? u.slice(base.length) || 'index.html' : u;
  }
  function toast(msg) {
    var t = d.createElement('div');
    t.className = 'toast';
    t.setAttribute('role', 'status');
    t.textContent = msg;
    d.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 1800);
  }
  function copy(text, msg) {
    function fallback() {
      var t = d.createElement('textarea');
      t.value = text;
      t.style.position = 'fixed';
      t.style.opacity = '0';
      d.body.appendChild(t);
      t.select();
      try { d.execCommand('copy'); } catch (e) { /* nothing more to try */ }
      t.remove();
    }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).catch(fallback);
    else fallback();
    toast(msg || 'Copié');
  }
  BYB.norm = norm;
  BYB.words = words;
  BYB.esc = esc;
  BYB.store = { get: get, set: set };
  BYB.toast = toast;
  BYB.copy = copy;
  // the gift numbers of the footer are copied when touched (to paste them in M-Pesa or Orange Money)
  d.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-copy]');
    if (b) copy(b.getAttribute('data-copy'), 'Numéro copié : ' + b.getAttribute('data-copy'));
  });
  // the footer button now says "Faire un don" (2026-11-04). Pages built before still say "Faites un don" in their
  // HTML until the next full build: changed here, so that the apps only download this file (not ~4250 pages)
  Array.prototype.forEach.call(d.querySelectorAll('.don-btn'), function (a) {
    var t = a.lastChild;
    if (t && t.nodeType === 3 && t.nodeValue.indexOf('Faites un don') >= 0) t.nodeValue = t.nodeValue.replace('Faites un don', 'Faire un don');
  });

  // ------------------------------------------------------------ accent-insensitive patterns (search and highlighting)
  var CLS = { a: '[aàâäáãå]', e: '[eéèêë]', i: '[iîïíì]', o: '[oôöóòõ]', u: '[uùûüú]', c: '[cç]', n: '[nñ]', y: '[yÿ]' };
  function wordPattern(w, prefix) {
    var s = '';
    for (var i = 0; i < w.length; i++) {
      var ch = w[i];
      if ((ch === 'o' || ch === 'a') && w[i + 1] === 'e') {
        s += ch === 'o' ? '(?:[oôö][eéèêë]|œ)' : '(?:[aàâä][eéèêë]|æ)';
        i++;
        continue;
      }
      s += CLS[ch] || ch;
    }
    return s + (prefix ? '[\\p{L}\\p{N}]*' : '(?![\\p{L}\\p{N}])');
  }
  /** Parses a query: "exact phrase", word, prefix* -> [{words:[...], prefix:bool}] */
  function parseQuery(q) {
    var out = [], m, re = /"([^"]+)"|«\s*([^»]+?)\s*»|(\S+)/g;
    while ((m = re.exec(q))) {
      var phrase = m[1] || m[2];
      if (phrase) {
        var ws = words(phrase);
        if (ws.length) out.push({ words: ws, phrase: true, prefix: false });
      } else {
        var raw = m[3], prefix = /\*$/.test(raw);
        words(raw).forEach(function (w, i, all) {
          out.push({ words: [w], phrase: false, prefix: prefix && i === all.length - 1 });
        });
      }
    }
    return out;
  }
  /** One regular expression that finds every part of the query in a text (with accents or not). */
  function queryRegex(parts, all) {
    var alts = parts.filter(function (p) { return all || p.phrase || p.prefix || p.words[0].length > 2; }).map(function (p) {
      return p.words.map(function (w, i) { return wordPattern(w, p.prefix && i === p.words.length - 1); }).join('[^\\p{L}\\p{N}]+');
    });
    if (!alts.length) return null;
    return new RegExp('(^|[^\\p{L}\\p{N}])(' + alts.join('|') + ')', 'giu');
  }
  /** Plain text -> HTML with the matches in <mark>. */
  function markText(text, re) {
    if (!re) return esc(text);
    var out = '', last = 0, m;
    re.lastIndex = 0;
    while ((m = re.exec(text))) {
      var start = m.index + m[1].length;
      out += esc(text.slice(last, start)) + '<mark>' + esc(m[2]) + '</mark>';
      last = start + m[2].length;
      if (m[0].length === 0) re.lastIndex++;
    }
    return out + esc(text.slice(last));
  }
  BYB.parseQuery = parseQuery;
  BYB.queryRegex = queryRegex;
  BYB.markText = markText;

  // ------------------------------------------------------------ theme
  var themeBtn = $('.theme');
  function prefersDark() { return window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches; }
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var now = html.getAttribute('data-theme') || (prefersDark() ? 'dark' : 'light');
      var next = now === 'dark' ? 'light' : 'dark';
      html.setAttribute('data-theme', next);
      setRaw('theme', next === (prefersDark() ? 'dark' : 'light') ? null : next);
    });
  }

  // ------------------------------------------------------------ the header: a "back" button on every page, Bible and
  // Favoris in the menu. Pages built before 2026-11-08 do not have them in their HTML: added here, so that the apps
  // only download this file and byb.css (not ~4250 pages).
  var ICON_NAV = {
    bible: '<path d="M6.5 3H19v18H6.5A1.5 1.5 0 0 1 5 19.5v-15A1.5 1.5 0 0 1 6.5 3z"/><path d="M12 7v8M9.2 9.8h5.6"/>',
    favoris: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
    retour: '<path d="M15 5.5 8.5 12l6.5 6.5"/>'
  };
  function svgNav(k) { return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + ICON_NAV[k] + '</svg>'; }
  var navBox = $('nav.main');
  if (navBox && !navBox.querySelector('[data-nav]')) {
    var navLink = function (href, label, ic, on) {
      var a = d.createElement('a');
      a.href = ROOT + href;
      a.setAttribute('data-nav', ic);
      if (on) a.setAttribute('aria-current', 'page');
      a.innerHTML = svgNav(ic) + '<span>' + label + '</span>';
      return a;
    };
    var hymnsLink = $$('a', navBox).filter(function (a) { return a.textContent.trim() === 'Cantiques'; })[0];
    var bibleLink = navLink('bible/index.html', 'Bible', 'bible', KIND === 'bible' || here().indexOf('bible/') === 0);
    if (hymnsLink) hymnsLink.insertAdjacentElement('afterend', bibleLink);
    else navBox.appendChild(bibleLink);
    navBox.appendChild(navLink('favoris.html', 'Favoris', 'favoris', KIND === 'favoris'));
  }
  // the section of the page in sight, when the menu is wider than the screen
  var navOn = navBox && $('a[aria-current]', navBox);
  if (navOn && navBox.scrollWidth > navBox.clientWidth + 2) navBox.scrollLeft = navOn.offsetLeft - (navBox.clientWidth - navOn.offsetWidth) / 2;

  // back: to the page seen before (or to the § before, or out of the Chat IA panel); with nothing before it in the
  // app, or coming from another site, to the page above this one (its breadcrumb, else the home page)
  var headBar = $('header.top .bar');
  var cameFromOut = false;
  try { cameFromOut = !!d.referrer && new URL(d.referrer).origin !== location.origin; } catch (e) { /* no referrer */ }
  var canBack = history.length > 1 && !cameFromOut;
  function pageAbove() {
    var up = $$('.crumbs a');
    return up.length ? up[up.length - 1].href : ROOT + 'index.html';
  }
  function goBack() {
    var panel = history.state && history.state.byb;  // the Chat IA panel open (assistant.js): closed
    if (!panel && !(history.length > 1 && !cameFromOut)) { location.href = pageAbove(); return; }
    var gone = false, mark = function () { gone = true; };
    window.addEventListener('pagehide', mark);
    window.addEventListener('popstate', mark);
    window.addEventListener('hashchange', mark);
    history.back();
    // nothing happened (the first page of the app, opened again): the page above
    setTimeout(function () {
      window.removeEventListener('popstate', mark);
      window.removeEventListener('hashchange', mark);
      if (!gone) location.href = pageAbove();
    }, 700);
  }
  BYB.retour = goBack;
  if (headBar && !$('.retour', headBar) && (KIND !== 'accueil' || canBack)) {
    var backBtn = d.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'retour';
    backBtn.title = 'Retour';
    backBtn.setAttribute('aria-label', 'Retour');
    backBtn.innerHTML = svgNav('retour');
    headBar.insertBefore(backBtn, headBar.firstChild);
    backBtn.addEventListener('click', goBack);
  }

  // ------------------------------------------------------------ favourites
  function favs() { return get('favs', []); }
  function saveFavs(list) { set('favs', list); }
  function favIndex(u, a) {
    var list = favs();
    for (var i = 0; i < list.length; i++) if (list[i].u === u && (list[i].a || '') === (a || '')) return i;
    return -1;
  }
  function toggleFav(item) {
    var list = favs(), i = favIndex(item.u, item.a);
    if (i >= 0) list.splice(i, 1);
    else list.unshift(Object.assign({ at: Date.now() }, item));
    saveFavs(list);
    return i < 0;
  }

  // ------------------------------------------------------------ highlights: passages coloured by the reader
  // byb.hl = [{u: page, a: id of the (first) paragraph, c: colour 1-4, t: reference, x: start of the text, at: date}]
  // A whole paragraph (§ menu, "🖍 Surligner" mode) has no r. A passage selected by hand has an id and
  // r: [[id of a paragraph, first character, end], …] (characters of the paragraph's text, its number included).
  // Both are shown on the lines of the text: their colour, and a line of the same colour under them.
  var HL = ['Jaune', 'Vert', 'Bleu', 'Rose'];
  function hls() { return get('hl', []); }
  function hlIndex(list, u, a) {  // the highlight of a whole paragraph
    for (var i = 0; i < list.length; i++) if (list[i].u === u && list[i].a === a && !list[i].r) return i;
    return -1;
  }
  function hlKey(h) { return h.r ? h.id : 'p:' + h.a; }
  function swatches(attr, current, noErase) {
    return HL.map(function (name, i) {
      return '<button type="button" class="sw hl-' + (i + 1) + (current === i + 1 ? ' on' : '') + '" ' + attr + '="' + (i + 1)
        + '" aria-label="' + name + '" title="' + name + '"></button>';
    }).join('') + (noErase ? '' : '<button type="button" class="sw sw-0' + (current === 0 ? ' on' : '') + '" ' + attr + '="0" aria-label="Effacer" title="Effacer">✕</button>');
  }

  // ------------------------------------------------------------ reading pages
  var doc = $('article.doc'), texte = doc && $('.texte', doc);
  var LABEL = doc ? doc.getAttribute('data-label') : d.title;

  function numberOf(p) {
    // § number of a paragraph (verse number in the Bible): its own, or the one of the paragraph that carries it
    for (var el = p, k = 0; el && k < 80; el = el.previousElementSibling, k++) {
      var n = el.querySelector && el.querySelector('.n');
      if (n) return (KIND === 'bible' ? 'v. ' : '§ ') + n.textContent;
      if (el.classList && el.classList.contains('pg')) return el.textContent;
    }
    return '';
  }
  /** "63-0318 § 12 — Title", "Jean 3:16", "Title, p. 63": the reference of a paragraph (to p2: "§ 12-14"). */
  function refOf(p, p2) {
    var n = numberOf(p), n2 = p2 && p2 !== p ? numberOf(p2) : '';
    if (n && n2 && n2 !== n) n += '-' + n2.replace(/^(§|v\.|p\.) /, '');
    if (!n) return LABEL;
    if (KIND === 'bible') return LABEL + ':' + n.slice(3);
    return LABEL.indexOf(' — ') > 0 ? LABEL.replace(' — ', ' ' + n + ' — ') : LABEL + ', ' + n;
  }
  function textOf(p) {
    var t = p.textContent, n = p.querySelector('.n, .sn, .lbl');
    if (n && t.indexOf(n.textContent) === 0) t = t.slice(n.textContent.length);
    return t.replace(/\s+/g, ' ').trim();
  }
  // the reference written after a copied quotation: author, title, date (data-cite of the page) and paragraphs
  var CITE = doc && doc.getAttribute('data-cite');
  function citeOf(p1, p2) {
    var a = p1 && numberOf(p1), b = p2 && numberOf(p2);
    var num = a && b && b !== a ? a + '-' + b.replace(/^(§|v\.) /, '') : a || b || '';
    if (KIND === 'bible') return (num ? LABEL + ':' + num.slice(3) : LABEL) + ' (Louis Segond 1910)';
    if (CITE) return CITE + (num ? ', ' + num : '');
    return 'William Branham, ' + (p1 ? refOf(p1) : LABEL);
  }
  // a passage selected and copied by hand also carries its reference
  d.addEventListener('copy', function (e) {
    var sel = window.getSelection && window.getSelection();
    if (!doc || !sel || sel.isCollapsed || !sel.rangeCount || !e.clipboardData) return;
    var range = sel.getRangeAt(0), texte = doc.querySelector('.texte');
    if (!texte || !texte.contains(range.commonAncestorContainer)) return;
    var para = function (node) {
      var el = node.nodeType === 1 ? node : node.parentNode;
      return el && el.closest && el.closest('.texte > p[id], .texte > h2[id], .texte > h3[id]');
    };
    var box = d.createElement('div');
    box.appendChild(range.cloneContents());
    Array.prototype.forEach.call(box.querySelectorAll('.n, .sn, .lbl, button'), function (x) { x.remove(); });
    var parts = Array.prototype.map.call(box.querySelectorAll('p, h2, h3, li'), function (x) {
      return x.textContent.replace(/\s+/g, ' ').trim();
    }).filter(Boolean);
    var text = parts.length ? parts.join('\n\n') : box.textContent.replace(/\s+/g, ' ').trim();
    if (!text) return;
    e.clipboardData.setData('text/plain', '« ' + text + ' »\n— ' + citeOf(para(range.startContainer), para(range.endContainer)));
    e.preventDefault();
  });
  function flash(el) {
    el.classList.add('flash');
    setTimeout(function () { el.classList.remove('flash'); }, 1600);
  }

  // ------------------------------------------------------------ reading aloud, with a French man's voice
  // The voices of the browser read in the page (iPhone and iPad: Thomas; Windows: Paul; Chrome…). The WebView of the
  // Android app has none: from the app 1.3.0 (window.BYB_APP.voix), the page sends its sentences to the app (App.js),
  // which reads them with the phone's own voice. BYB.voix.lire(items, from): items = [{el, text}], one per sentence.
  var MEN = /thomas|nicolas|\bpaul\b|henri|r[ée]my|antoine|j[ée]r[ée]me|alain|fabrice|claude|guillaume|gilles|daniel|mathieu|yves|jacques|\bmale|homme|x-fr[bd]\b/i;
  var WOMEN = /am[ée]lie|audrey|aur[ée]lie|hortense|julie|denise|[ée]lo[ïi]se|virginie|marie|c[ée]line|brigitte|coralie|jacqueline|jos[ée]phine|charline|ariane|vivienne|sylvie|female|femme|google fran[çc]ais|x-fr[ac]\b|x-vlf/i;
  var SPEEDS = [0.8, 1, 1.25, 1.5];
  var ICON_V = {
    prec: '<path d="M6.5 5v14M18 6.2v11.6L9.2 12z"/>', suiv: '<path d="M17.5 5v14M6 6.2v11.6l8.8-5.8z"/>',
    lire: '<path d="M8 5.5v13l10.5-6.5z"/>', pause: '<path d="M7 5.5h3.6v13H7zM13.4 5.5H17v13h-3.6z"/>'
  };
  function svgV(k) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON_V[k] + '</svg>'; }
  /** The sentences of a text, in pieces short enough for every voice (some stop after about 15 seconds). */
  function sentences(text) {
    var out = [], cur = '';
    (String(text).match(/[^.!?…;:]+[.!?…;:]*[»”"')\]]*\s*|[.!?…;:]+\s*/g) || []).forEach(function (part) {
      if (cur && (cur + part).length > 240) { out.push(cur.trim()); cur = ''; }
      cur += part;
      while (cur.length > 300) {
        var cut = cur.lastIndexOf(' ', 280);
        if (cut < 80) cut = 280;
        out.push(cur.slice(0, cut).trim());
        cur = cur.slice(cut);
      }
    });
    if (cur.trim()) out.push(cur.trim());
    return out.filter(function (s) { return /[\wÀ-ÿ]/.test(s); });
  }
  // a voice to read with: the browser's, or the Android app's (before 1.3.0 it has none: the button then says so)
  var CAN_SPEAK = !!(window.speechSynthesis || window.ReactNativeWebView);
  var voix = BYB.voix = (function () {
    var synth = window.speechSynthesis, items = [], at = 0, end = 0, playing = false, token = null, bar = null, lit = null;
    var rate = get('vitesse', 1);
    function app() { return !!(window.BYB_APP && window.BYB_APP.voix && window.ReactNativeWebView); }
    function tell(msg) { try { window.ReactNativeWebView.postMessage(JSON.stringify(msg)); } catch (e) { /* not in the app */ } }
    // the voices of the browser come a moment after the page (Chrome): waited for, a second and a half at most
    function voices() {
      return new Promise(function (ok) {
        if (!synth || synth.getVoices().length) return ok(synth ? synth.getVoices() : []);
        var done = false;
        function fin() { if (!done) { done = true; ok(synth.getVoices()); } }
        if (synth.addEventListener) synth.addEventListener('voiceschanged', fin);
        setTimeout(fin, 1500);
      });
    }
    function best(list) {
      var fr = list.filter(function (v) { return /^fr/i.test(v.lang); });
      function score(v) {
        return (/^fr[-_]fr/i.test(v.lang) ? 2 : 0) + (MEN.test(v.name) ? 10 : 0) - (WOMEN.test(v.name) ? 10 : 0) + (v.localService ? 1 : 0);
      }
      fr.sort(function (a, b) { return score(b) - score(a); });
      return fr[0] || null;
    }
    function makeBar() {
      bar = d.createElement('div');
      bar.className = 'voix-bar';
      bar.setAttribute('role', 'region');
      bar.setAttribute('aria-label', 'Lecture à voix haute');
      bar.innerHTML = '<button type="button" data-v="prec" title="Paragraphe précédent" aria-label="Paragraphe précédent">' + svgV('prec') + '</button>'
        + '<button type="button" data-v="pause" class="voix-main" title="Pause" aria-label="Pause">' + svgV('pause') + '</button>'
        + '<button type="button" data-v="suiv" title="Paragraphe suivant" aria-label="Paragraphe suivant">' + svgV('suiv') + '</button>'
        + '<button type="button" data-v="vitesse" title="Vitesse de lecture"></button>'
        + '<span class="voix-ou" aria-live="polite"></span>'
        + '<button type="button" data-v="stop" title="Arrêter la lecture" aria-label="Arrêter la lecture">✕</button>';
      d.body.appendChild(bar);
      bar.addEventListener('click', function (e) {
        var b = e.target.closest('[data-v]');
        if (!b) return;
        var v = b.getAttribute('data-v');
        if (v === 'pause') { if (playing) halt(); else go(); }
        if (v === 'stop') stop();
        if (v === 'prec' || v === 'suiv') jump(v === 'suiv' ? 1 : -1);
        if (v === 'vitesse') {
          rate = SPEEDS[(SPEEDS.indexOf(rate) + 1) % SPEEDS.length] || 1;
          set('vitesse', rate);
          if (playing) { halt(); go(); } else look();
        }
      });
    }
    function look() {
      if (!bar) return;
      var main = $('.voix-main', bar);
      main.innerHTML = svgV(playing ? 'pause' : 'lire');
      main.title = playing ? 'Pause' : 'Reprendre';
      main.setAttribute('aria-label', main.title);
      $('[data-v=vitesse]', bar).textContent = String(rate).replace('.', ',') + '×';
      var it = items[at], where = it && it.el && it.el.closest && it.el.closest('.texte') ? numberOf(it.el) : '';
      $('.voix-ou', bar).textContent = where || (it ? 'Lecture' : '');
    }
    function mark(i) {
      at = i;
      var el = items[i] && items[i].el;
      if (el !== lit) {
        if (lit) lit.classList.remove('voix-ici');
        lit = el || null;
        if (lit) {
          lit.classList.add('voix-ici');
          var r = lit.getBoundingClientRect();
          if (r.top < 120 || r.top > window.innerHeight * 0.6) lit.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }
      look();
    }
    function speakWeb(list) {
      if (!playing) return;
      if (at >= items.length) { done(); return; }
      var u = new SpeechSynthesisUtterance(items[at].text), v = best(list), mine = token = {};
      u.lang = v ? v.lang : 'fr-FR';
      if (v) u.voice = v;
      if (v && !MEN.test(v.name) && WOMEN.test(v.name)) u.pitch = 0.8;  // only a woman's voice here: a little lower
      u.rate = rate;
      u.onstart = function () { if (token === mine) mark(at); };
      u.onend = function () { if (token !== mine || !playing) return; at++; speakWeb(list); };
      u.onerror = function (e) {
        if (token !== mine || !playing || e.error === 'interrupted' || e.error === 'canceled') return;
        at++;
        speakWeb(list);
      };
      synth.speak(u);
    }
    function go() {
      if (!items.length) return;
      if (at >= items.length) at = 0;
      playing = true;
      d.documentElement.classList.add('voix-on');
      bar.hidden = false;
      mark(at);
      if (app()) {
        end = Math.min(items.length, at + 400);  // the rest is sent when these are read
        tell({ voix: 'parler', textes: items.slice(at, end).map(function (it) { return it.text; }), depuis: at, vitesse: rate });
        return;
      }
      voices().then(function (list) {
        if (!list.length) {  // no voice here (the Android app before 1.3.0)
          stop();
          toast(window.ReactNativeWebView ? 'Lecture à voix haute : installez la dernière version de l’application.'
            : 'Pas de voix de lecture sur cet appareil.');
          return;
        }
        synth.cancel();
        speakWeb(list);
      });
    }
    function halt() {
      playing = false;
      token = null;
      if (app()) tell({ voix: 'stop' });
      else if (synth) synth.cancel();
      look();
    }
    function stop() {
      halt();
      items = [];
      if (lit) lit.classList.remove('voix-ici');
      lit = null;
      if (bar) bar.hidden = true;
      d.documentElement.classList.remove('voix-on');
    }
    function done() { stop(); }
    function jump(dir) {
      var el = items[at] && items[at].el, i = at;
      if (dir > 0) { while (i < items.length && items[i].el === el) i++; }
      else {
        while (i > 0 && items[i - 1].el === el) i--;           // the start of this paragraph…
        if (i === at && i > 0) {                                // …or, already there, of the one before
          var prev = items[i - 1].el;
          i--;
          while (i > 0 && items[i - 1].el === prev) i--;
        }
      }
      if (i >= items.length) { stop(); return; }
      halt();
      at = i;
      go();
    }
    // what the app says (App.js): the sentence being read, the end of what was sent
    window.BYB_VOIX_EVENT = function (ev) {
      if (!playing || !ev) return;
      if (ev.type === 'debut' && ev.i >= 0 && ev.i < items.length) mark(ev.i);
      if (ev.type === 'fin') { if (end < items.length) { at = end; go(); } else done(); }
      if (ev.type === 'erreur') { stop(); toast('La voix du téléphone n’a pas pu lire ce texte.'); }
    };
    window.addEventListener('pagehide', function () { if (playing) halt(); });
    return {
      /** Reads the items from the one at index from (default 0). */
      lire: function (list, from) {
        halt();
        if (!bar) makeBar();
        if (lit) lit.classList.remove('voix-ici');
        lit = null;
        items = list.filter(function (it) { return it && it.text; });
        at = Math.max(0, Math.min(items.length - 1, from || 0));
        go();
      },
      stop: stop,
      actif: function () { return !!items.length; },
      phrases: sentences
    };
  })();

  if (doc) {
    // text size
    var fs = parseInt(getRaw('fs'), 10) || 19;
    $$('[data-act=smaller],[data-act=bigger]', doc).forEach(function (b) {
      b.addEventListener('click', function () {
        fs = Math.max(14, Math.min(30, fs + (b.getAttribute('data-act') === 'bigger' ? 1 : -1)));
        html.style.setProperty('--fs', fs + 'px');
        setRaw('fs', String(fs));
      });
    });
    $$('[data-act=print]', doc).forEach(function (b) { b.addEventListener('click', function () { window.print(); }); });

    // go to § / page
    var goto = $('form[data-act=goto]', doc);
    if (goto) {
      goto.addEventListener('submit', function (e) {
        e.preventDefault();
        var n = parseInt($('input', goto).value, 10), kind = goto.getAttribute('data-goto');
        if (!n) return;
        var el = null;
        for (var k = n; k > 0 && !el; k--) el = d.getElementById((kind === 'page' ? 'page-' : 'p') + k);
        if (!el) { toast('Introuvable'); return; }
        var target = kind === 'page' ? el.nextElementSibling || el : el.closest('p') || el;
        target.scrollIntoView({ block: 'start' });
        history.replaceState(null, '', '#' + el.id);
        flash(target);
      });
    }

    // favourite: the whole page
    var favBtn = $('[data-act=fav]', doc), page = here();
    function showFav() {
      if (!favBtn) return;
      var on = favIndex(page, '') >= 0;
      favBtn.classList.toggle('on', on);
      favBtn.textContent = on ? '★ Favori' : '☆ Favori';
    }
    if (favBtn) {
      showFav();
      favBtn.addEventListener('click', function () {
        var added = toggleFav({ u: page, a: '', t: LABEL, x: '' });
        showFav();
        toast(added ? 'Ajouté aux favoris' : 'Retiré des favoris');
      });
    }
    // favourite paragraphs of this page
    function markFavParas() {
      $$('.fav-mark', texte).forEach(function (p) { p.classList.remove('fav-mark'); });
      favs().forEach(function (f) {
        if (f.u === page && f.a) {
          var p = d.getElementById(f.a);
          if (p) p.classList.add('fav-mark');
        }
      });
    }
    markFavParas();

    // the paragraphs of the text (verses, stanzas, headings): what can be highlighted, read aloud, remembered
    var paras = texte ? $$(':scope > p[id], :scope > h2[id], :scope > h3[id]', texte) : [];
    var BLOCK = '.texte > p[id], .texte > h2[id], .texte > h3[id]';

    // highlights of this page. A passage selected with the finger (or the mouse) gets a small bar of colours;
    // "🖍 Surligner" turns on a mode where touching a paragraph colours all of it.
    function hlOf(p) {
      var i = hlIndex(hls(), page, p.id);
      return i < 0 ? 0 : hls()[i].c;
    }
    function hlFind(list, key) {
      for (var i = 0; i < list.length; i++) if (list[i].u === page && hlKey(list[i]) === key) return i;
      return -1;
    }
    /** The parts of the paragraphs a highlight covers: [[id, start, end], …]. */
    function segsOf(h) {
      if (h.r) return h.r;
      var el = d.getElementById(h.a);
      return el ? [[h.a, 0, el.textContent.length]] : [];
    }
    /** Pieces of a paragraph, the newest highlight over the older ones: [[start, end, colour, key], …] in order. */
    function flatten(list) {
      var cuts = [];
      list.forEach(function (x) { cuts.push(x[0], x[1]); });
      cuts.sort(function (a, b) { return a - b; });
      var out = [];
      for (var i = 0; i + 1 < cuts.length; i++) {
        var a = cuts[i], b = cuts[i + 1], over = null;
        if (a === b) continue;
        list.forEach(function (x) { if (x[0] <= a && x[1] >= b) over = x; });
        if (!over) continue;
        var last = out[out.length - 1];
        if (last && last[1] === a && last[3] === over[3]) last[1] = b;
        else out.push([a, b, over[2], over[3]]);
      }
      return out;
    }
    /** Puts the text of these pieces of a paragraph in <span class="hl-s">, line by line (numbers left out). */
    function wrapHl(el, pieces) {
      var walker = d.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes = [], node, pos = 0;
      while ((node = walker.nextNode())) nodes.push(node);
      nodes.forEach(function (tn) {
        var start = pos, end = pos + tn.nodeValue.length;
        pos = end;
        if (tn.parentNode.closest('.n, .sn, .lbl, .pg')) return;
        var cuts = pieces.filter(function (x) { return x[0] < end && x[1] > start; });
        for (var k = cuts.length - 1; k >= 0; k--) {  // from the end: the start of the text node stays where it was
          var a = Math.max(cuts[k][0], start) - start, b = Math.min(cuts[k][1], end) - start, part = tn;
          if (b < part.nodeValue.length) part.splitText(b);
          if (a > 0) part = part.splitText(a);
          var span = d.createElement('span');
          span.className = 'hl-s hl-' + cuts[k][2];
          span.setAttribute('data-h', cuts[k][3]);
          part.parentNode.insertBefore(span, part);
          span.appendChild(part);
        }
      });
    }
    function paintHl() {
      $$('span.hl-s', texte).forEach(function (s) {
        var parent = s.parentNode;
        while (s.firstChild) parent.insertBefore(s.firstChild, s);
        parent.removeChild(s);
      });
      texte.normalize();
      var by = {};
      hls().slice().reverse().forEach(function (h) {  // the oldest first: the newest is painted over them
        if (h.u !== page) return;
        segsOf(h).forEach(function (s) { (by[s[0]] = by[s[0]] || []).push([s[1], s[2], h.c, hlKey(h)]); });
      });
      Object.keys(by).forEach(function (id) {
        var el = d.getElementById(id);
        if (el && el !== texte && texte.contains(el)) wrapHl(el, flatten(by[id]));
      });
    }
    /** Colour c (1-4) on a whole paragraph, 0 to take it away. */
    function setHl(p, c) {
      var list = hls(), i = hlIndex(list, page, p.id);
      if (i >= 0) list.splice(i, 1);
      if (c) list.unshift({ u: page, a: p.id, c: c, t: refOf(p), x: textOf(p).slice(0, 280), at: Date.now() });
      set('hl', list);
      paintHl();
    }
    /** The text of the parts of paragraphs segs. */
    function segsText(segs) {
      return segs.map(function (s) {
        var el = d.getElementById(s[0]);
        return el ? el.textContent.slice(s[1], s[2]) : '';
      }).join(' ').replace(/\s+/g, ' ').trim();
    }
    function segEnds(segs) { return [d.getElementById(segs[0][0]), d.getElementById(segs[segs.length - 1][0])]; }
    /** The parts of paragraphs a selection covers: [[id, start, end], …], without the spaces and numbers at its ends. */
    function rangeSegs(range) {
      var out = [];
      function at(el, node, off) {
        var r = d.createRange();
        r.setStart(el, 0);
        r.setEnd(node, off);
        return r.toString().length;
      }
      paras.forEach(function (el) {
        if (!range.intersectsNode(el)) return;
        var text = el.textContent, s = 0, e = text.length, num = el.querySelector('.n, .sn, .lbl');
        if (el.contains(range.startContainer)) s = at(el, range.startContainer, range.startOffset);
        if (el.contains(range.endContainer)) e = at(el, range.endContainer, range.endOffset);
        if (num && text.indexOf(num.textContent) === 0) s = Math.max(s, num.textContent.length);
        while (s < e && /\s/.test(text[s])) s++;
        while (e > s && /\s/.test(text[e - 1])) e--;
        if (e > s) out.push([el.id, s, e]);
      });
      return out;
    }
    /** The highlights of this page that touch these parts of paragraphs. */
    function hlsOver(segs) {
      return hls().filter(function (h) {
        return h.u === page && segsOf(h).some(function (a) {
          return segs.some(function (b) { return a[0] === b[0] && a[1] < b[2] && b[1] < a[2]; });
        });
      });
    }
    function addHl(segs, c) {
      var list = hls(), ends = segEnds(segs);
      list.unshift({ u: page, a: segs[0][0], id: 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), r: segs, c: c,
        t: refOf(ends[0], ends[1]), x: segsText(segs).slice(0, 280), at: Date.now() });
      set('hl', list);
      paintHl();
    }
    function dropHls(keys) {
      set('hl', hls().filter(function (h) { return h.u !== page || keys.indexOf(hlKey(h)) < 0; }));
      paintHl();
    }
    if (texte) paintHl();
    var hlBtn = $('[data-act=hl]', doc), hlBar = null, hlColor = get('hlc', 1);
    function hlMode(on) {
      html.classList.toggle('hl-mode', on);
      if (hlBtn) hlBtn.classList.toggle('on', on);
      if (hlBar) { hlBar.remove(); hlBar = null; }
      if (!on) return;
      hlBar = d.createElement('div');
      hlBar.className = 'hl-bar';
      hlBar.setAttribute('role', 'toolbar');
      hlBar.setAttribute('aria-label', 'Surligner');
      hlBar.innerHTML = swatches('data-c', hlColor) + '<button type="button" class="done" data-c="done">Terminé</button>';
      if ($('.hits')) hlBar.classList.add('up');
      d.body.appendChild(hlBar);
      hlBar.addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b) return;
        var c = b.getAttribute('data-c');
        if (c === 'done') { hlMode(false); return; }
        hlColor = Number(c);
        set('hlc', hlColor || 1);
        $$('.sw', hlBar).forEach(function (s) { s.classList.toggle('on', s === b); });
      });
      toast(hlColor ? 'Touchez un paragraphe, ou sélectionnez des mots, pour les surligner' : 'Touchez un passage surligné pour l’effacer');
    }
    if (hlBtn && texte) hlBtn.addEventListener('click', function () { hlMode(!html.classList.contains('hl-mode')); });
    function selecting() {
      var sel = window.getSelection && window.getSelection();
      return !!(sel && !sel.isCollapsed);
    }
    if (texte) texte.addEventListener('click', function (e) {
      if (!html.classList.contains('hl-mode') || selecting()) return;  // a passage being selected: its own bar
      var p = e.target.closest && e.target.closest(BLOCK);
      if (!p) return;
      e.preventDefault();
      e.stopPropagation();  // no § menu, no link while highlighting
      var s = e.target.closest('.hl-s'), list = hls(), i = s ? hlFind(list, s.getAttribute('data-h')) : -1;
      if (i >= 0) {  // a passage already coloured: the same colour (or the eraser) takes it away, another one changes it
        if (!hlColor || list[i].c === hlColor) list.splice(i, 1);
        else list[i].c = hlColor;
        set('hl', list);
        paintHl();
        return;
      }
      setHl(p, !hlColor || hlOf(p) === hlColor ? 0 : hlColor);
    }, true);

    // the bar of colours of a selected passage, at the bottom of the screen (away from the phone's own menu and handles)
    var selBar = null, selSegs = null, selWait = null, selHide = null;
    function hideSelBar() {
      selHide = null;
      if (selBar) selBar.hidden = true;
      html.classList.remove('sel-on');
    }
    function showSelBar() {
      var sel = window.getSelection && window.getSelection(), segs = null;
      if (sel && !sel.isCollapsed && sel.rangeCount) {
        var r = sel.getRangeAt(0);
        if (r.intersectsNode(texte)) segs = rangeSegs(r);
      }
      if (!segs || !segs.length) {
        // kept a moment: on a phone, touching the bar can take the selection away just before the touch arrives
        if (selBar && !selBar.hidden && !selHide) selHide = setTimeout(hideSelBar, 700);
        return;
      }
      clearTimeout(selHide);
      selHide = null;
      selSegs = segs;
      if (!selBar) {
        selBar = d.createElement('div');
        selBar.className = 'sel-bar';
        selBar.setAttribute('role', 'toolbar');
        selBar.setAttribute('aria-label', 'Surligner le passage choisi');
        d.body.appendChild(selBar);
        selBar.addEventListener('mousedown', function (e) { e.preventDefault(); });  // the mouse keeps the selection
        selBar.addEventListener('click', function (e) {
          var b = e.target.closest('button');
          if (!b || !selSegs) return;
          var m = b.getAttribute('data-s'), segs = selSegs, ends = segEnds(segs);
          if (m === 'copy') copy('« ' + segsText(segs) + ' »\n— ' + citeOf(ends[0], ends[1]), 'Citation copiée');
          else if (m === '0') {
            dropHls(hlsOver(segs).map(hlKey));
            toast('Surlignage effacé');
          } else if (/^\d$/.test(m)) {
            addHl(segs, Number(m));
            set('hlc', Number(m));
            hlColor = Number(m);
            toast('Passage surligné');
          }
          selSegs = null;
          try { window.getSelection().removeAllRanges(); } catch (x) { /* nothing selected any more */ }
          hideSelBar();
        });
      }
      var over = hlsOver(segs).length > 0;
      selBar.innerHTML = '<span>Surligner</span>' + swatches('data-s', -1, !over) + '<button type="button" class="sel-copy" data-s="copy">Copier</button>';
      selBar.classList.toggle('x5', over);
      selBar.classList.toggle('up', !!$('.hits') || !!hlBar || html.classList.contains('voix-on'));
      selBar.hidden = false;
      html.classList.add('sel-on');
    }
    if (texte) d.addEventListener('selectionchange', function () {
      clearTimeout(selWait);
      selWait = setTimeout(showSelBar, 180);
    });

    // menus: of a paragraph number (link, quotation, favourite, highlight…) and of a highlighted passage
    var menu = null;
    function closeMenu() { if (menu) { menu.remove(); menu = null; } }
    function showMenu(x, y, inner, act) {
      closeMenu();
      menu = d.createElement('div');
      menu.className = 'pmenu';
      menu.innerHTML = inner;
      menu.style.left = Math.max(8, Math.min(x + window.scrollX, window.scrollX + d.documentElement.clientWidth - 236)) + 'px';
      menu.style.top = (y + window.scrollY + 6) + 'px';
      d.body.appendChild(menu);
      menu.addEventListener('click', function (ev) {
        var b = ev.target.closest('button');
        if (!b) return;
        act(b.getAttribute('data-m'));
        closeMenu();
      });
    }
    d.addEventListener('click', function (e) {
      var n = e.target.closest && e.target.closest('.texte .n');
      var s = !n && e.target.closest && e.target.closest('.texte .hl-s');
      if (s && !selecting()) {
        var list = hls(), i = hlFind(list, s.getAttribute('data-h'));
        if (i < 0) return;
        var h = list[i], segs = segsOf(h), ends = segEnds(segs);
        showMenu(e.clientX - 20, e.clientY + 8, '<div class="pm-hl"><span>Couleur</span>' + swatches('data-m', h.c, true) + '</div>'
          + '<button data-m="copy">Copier le passage</button><button data-m="0">✕ Effacer le surlignage</button>', function (m) {
          if (m === 'copy') copy('« ' + segsText(segs) + ' »\n— ' + citeOf(ends[0], ends[1]), 'Citation copiée');
          else if (m === '0') { dropHls([hlKey(h)]); toast('Surlignage effacé'); }
          else if (/^\d$/.test(m)) {
            var now = hls(), k = hlFind(now, hlKey(h));
            if (k >= 0) { now[k].c = Number(m); set('hl', now); paintHl(); }
          }
        });
        return;
      }
      if (!n) { if (menu && !menu.contains(e.target)) closeMenu(); return; }
      e.preventDefault();
      var p = n.closest('p'), num = n.textContent, ref = refOf(p), bible = KIND === 'bible';
      history.replaceState(null, '', '#' + n.id);
      var text = textOf(p);
      var isFav = favIndex(page, p.id) >= 0;
      var r = n.getBoundingClientRect();
      showMenu(r.left, r.bottom, '<button data-m="link">Copier le lien ' + (bible ? 'du verset ' : 'du § ') + esc(num) + '</button>'
        + '<button data-m="quote">Copier la citation</button>'
        + '<button data-m="fav">' + (isFav ? '★ Retirer des favoris' : '☆ Ajouter aux favoris') + '</button>'
        + '<div class="pm-hl"><span>Surligner</span>' + swatches('data-m', hlOf(p) || -1) + '</div>'
        + (CAN_SPEAK ? '<button data-m="voix">🔊 Écouter à partir d’ici</button>' : '')
        + '<button data-m="ia">✦ Expliquer avec l’IA</button>', function (m) {
        if (m === 'link') copy(location.href.split('#')[0].split('?')[0] + '#' + n.id, 'Lien copié');
        if (m === 'quote') copy('« ' + text + ' »\n— ' + citeOf(p, p), 'Citation copiée');
        if (m === 'fav') {
          var added = toggleFav({ u: page, a: p.id, t: ref, x: text.slice(0, 280) });
          markFavParas();
          toast(added ? 'Ajouté aux favoris' : 'Retiré des favoris');
        }
        if (/^\d$/.test(m)) {
          setHl(p, Number(m));
          toast(Number(m) ? 'Surligné' : 'Surlignage effacé');
        }
        if (m === 'ia') loadAssistant().then(function (ia) { ia.open(p); });
        if (m === 'voix') listenFrom(p);
      });
    });
    d.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      closeMenu();
      if (selBar && !selBar.hidden) hideSelBar();
      if (html.classList.contains('hl-mode')) hlMode(false);
    });

    // resume reading: remember the paragraph at the top of the screen
    var timer = null;
    function topPara(y) {
      var lo = 0, hi = paras.length - 1, best = paras[0];
      while (lo <= hi) {
        var mid = (lo + hi) >> 1;
        if (paras[mid].getBoundingClientRect().bottom > (y || 130)) { best = paras[mid]; hi = mid - 1; } else lo = mid + 1;
      }
      return best;
    }
    function remember() {
      timer = null;
      if (!paras.length) return;
      var p = topPara();
      set('last', { u: page, a: p.id === 's1' ? '' : p.id, t: LABEL, l: p.id === 's1' ? '' : numberOf(p), at: Date.now() });
    }
    if (KIND !== 'cantique') {
      window.addEventListener('scroll', function () { if (!timer) timer = setTimeout(remember, 600); }, { passive: true });
      remember();
    }

    // reading aloud: from the paragraph at the top of the screen ("🔊 Écouter"), or from a § (its menu)
    function readable(el) {
      var c = el.cloneNode(true);
      $$('.n, .note, .sn, .lbl, .pg', c).forEach(function (x) { x.remove(); });  // numbers and editorial notes not read
      return c.textContent.replace(/\s+/g, ' ').trim();
    }
    function listenFrom(p) {
      var list = [], from = 0;
      paras.forEach(function (el) {
        if (el === p) from = list.length;
        sentences(readable(el)).forEach(function (t) { list.push({ el: el, text: t }); });
      });
      if (list.length) voix.lire(list, from);
    }
    var toolbar = $('.tools');
    if (toolbar && paras.length && CAN_SPEAK) {
      var listen = d.createElement('button');
      listen.type = 'button';
      listen.setAttribute('data-act', 'voix');
      listen.title = 'Écouter le texte à voix haute';
      listen.textContent = '🔊 Écouter';
      toolbar.insertBefore(listen, $('[data-act=print]', toolbar));
      listen.addEventListener('click', function () {
        var y = (parseFloat(getComputedStyle(html).scrollPaddingTop) || 130) + 24;
        listenFrom(KIND === 'cantique' || window.scrollY < 200 ? paras[0] : topPara(y));
      });
    }

    // the sermon (chapter, verse, hymn) always in sight: once its title has gone up under the header, a strip under the
    // header gives its code, title, date and place, and the § being read. Also when the page opens at a § (a
    // reference of the Chat IA, of the search, of the favourites).
    var dbHead = $('.doc-head', doc), dbTop = $('header.top'), dbH1 = dbHead && $('h1', dbHead);
    if (dbH1 && dbTop && paras.length) {
      var dbCode = '', dbSub = [], dbMeta = $('.meta', dbHead);
      $$('.kicker .badge', dbHead).forEach(function (b) {
        var gold = b.classList.contains('gold'), t = b.textContent.replace(/\s+/g, ' ').trim();
        if (!dbCode && KIND === 'sermon' && !gold) dbCode = t;
        else if (!dbCode && KIND === 'cantique' && gold) dbCode = t.replace(/^Cantique\s+/, '');
        else if (!(KIND === 'livre' && gold)) dbSub.push(t);
      });
      if (dbMeta) dbSub.unshift(dbMeta.textContent.replace(/\s+/g, ' ').trim());
      var strip = d.createElement('div');
      strip.className = 'doc-bar';
      strip.innerHTML = '<div class="db-in"><p class="db-t">' + (dbCode ? '<span class="badge">' + esc(dbCode) + '</span>' : '')
        + '<b>' + esc(dbH1.textContent.replace(/\s+/g, ' ').trim()) + '</b><span class="db-n"></span></p>'
        + (dbSub.length ? '<p class="db-m">' + esc(dbSub.join(' · ')) + '</p>' : '') + '</div>';
      dbTop.appendChild(strip);
      var dbN = $('.db-n', strip), dbTick = false;
      var dbPlace = function () {
        // a link to a § puts it under the header and this strip (and the toolbar, where it stays at the top)
        var tb = $('.tools', doc), stuck = tb && getComputedStyle(tb).position === 'sticky';
        html.style.setProperty('--top-h', dbTop.offsetHeight + 'px');
        html.style.setProperty('--bar-h', strip.offsetHeight + 'px');
        html.style.scrollPaddingTop = (dbTop.offsetHeight + strip.offsetHeight + (stuck ? tb.offsetHeight + 8 : 0) + 14) + 'px';
      };
      var dbLook = function () {
        dbTick = false;
        var below = dbTop.getBoundingClientRect().bottom, on = dbH1.getBoundingClientRect().bottom < below;
        strip.classList.toggle('on', on);
        if (on) {  // the paragraph at the line where a link puts a § (under the toolbar too, where it stays at the top)
          var p = topPara((parseFloat(html.style.scrollPaddingTop) || below + strip.offsetHeight) + 4);
          dbN.textContent = p ? numberOf(p) : '';
        }
      };
      dbPlace();
      dbLook();
      window.addEventListener('scroll', function () { if (!dbTick) { dbTick = true; requestAnimationFrame(dbLook); } }, { passive: true });
      window.addEventListener('resize', function () { dbPlace(); dbLook(); });
      // opened at a §: put it again under the strip (the browser may have placed it before the strip was there)
      var dbAim = null;
      try { dbAim = location.hash && d.getElementById(decodeURIComponent(location.hash.slice(1))); } catch (e) { /* odd address */ }
      if (dbAim && texte && texte.contains(dbAim)) (dbAim.closest('p') || dbAim).scrollIntoView({ block: 'start' });
    }

    // another version of the sermon: opened at the § being read (the translations follow the numbers of the
    // English text, give or take a few)
    $$('a[data-ver]', doc).forEach(function (a) {
      a.addEventListener('click', function () {
        // the paragraph just under the header, where a link to a § puts it (scroll-padding-top of the page)
        var y = (parseFloat(getComputedStyle(html).scrollPaddingTop) || 130) + 24;
        var p = paras.length ? topPara(y) : null, n = p && p.id !== 's1' ? numberOf(p).replace(/^§ /, '') : '';
        a.href = a.href.split('#')[0] + (/^\d+$/.test(n) ? '#p' + n : '');
      });
    });
    // a § this version does not have (link made in another version): the nearest one before it
    var askedP = /^#p(\d+)$/.exec(location.hash);
    if (askedP && !d.getElementById(location.hash.slice(1))) {
      var near = null;
      for (var k = Number(askedP[1]) - 1; k > 0 && !near; k--) near = d.getElementById('p' + k);
      if (near) {
        near = near.closest('p') || near;
        near.scrollIntoView({ block: 'start' });
        flash(near);
      }
    }

    // words of a search: ?q=... highlighted, with a small bar to go from one to the next
    var q = new URLSearchParams(location.search).get('q');
    if (q && texte) highlight(q);
  }

  function highlight(q) {
    var re = queryRegex(parseQuery(q), false);
    if (!re) return;
    var walker = d.createTreeWalker(texte, NodeFilter.SHOW_TEXT), nodes = [], node;
    while ((node = walker.nextNode())) if (node.nodeValue.trim() && !node.parentNode.closest('.n,.pg')) nodes.push(node);
    nodes.forEach(function (tn) {
      var text = tn.nodeValue;
      re.lastIndex = 0;
      if (!re.test(text)) return;
      var span = d.createElement('span');
      span.innerHTML = markText(text, re);
      var frag = d.createDocumentFragment();
      while (span.firstChild) frag.appendChild(span.firstChild);
      tn.parentNode.replaceChild(frag, tn);
    });
    var marks = $$('mark', texte);
    if (!marks.length) return;
    var cur = 0, target = location.hash && d.getElementById(location.hash.slice(1));
    if (target) {
      for (var i = 0; i < marks.length; i++) {
        if (target.compareDocumentPosition(marks[i]) & (Node.DOCUMENT_POSITION_FOLLOWING | Node.DOCUMENT_POSITION_CONTAINED_BY)) { cur = i; break; }
      }
    }
    var bar = d.createElement('div');
    bar.className = 'hits';
    bar.innerHTML = '<span></span><button type="button" data-h="-1" aria-label="Précédent">‹</button>'
      + '<button type="button" data-h="1" aria-label="Suivant">›</button><button type="button" data-h="0" aria-label="Fermer">✕</button>';
    d.body.appendChild(bar);
    function show(scroll) {
      marks.forEach(function (m) { m.classList.remove('now'); });
      marks[cur].classList.add('now');
      bar.firstChild.textContent = (cur + 1) + ' / ' + marks.length;
      if (scroll) marks[cur].scrollIntoView({ block: 'center' });
    }
    bar.addEventListener('click', function (e) {
      var h = e.target.getAttribute('data-h');
      if (h === '0') {
        marks.forEach(function (m) { m.replaceWith(d.createTextNode(m.textContent)); });
        bar.remove();
        return;
      }
      if (h) { cur = (cur + Number(h) + marks.length) % marks.length; show(true); }
    });
    show(!target);
    if (target) setTimeout(function () { target.scrollIntoView({ block: 'start' }); flash(target); }, 50);
  }

  // ------------------------------------------------------------ AI assistant, loaded only when asked for
  function loadAssistant() {
    if (BYB.ia) return Promise.resolve(BYB.ia);
    var load = function (src) {
      return new Promise(function (ok, ko) {
        var s = d.createElement('script');
        s.src = ROOT + src;
        s.onload = ok;
        s.onerror = ko;
        d.head.appendChild(s);
      });
    };
    return (BYB.engine ? Promise.resolve() : load('assets/moteur.js')).then(function () { return load('assets/assistant.js'); })
      .then(function () { return BYB.ia; });
  }
  $$('[data-ia-open]').forEach(function (b) {
    b.addEventListener('click', function () {
      loadAssistant().then(function (ia) { ia.open(); }).catch(function () { toast('Chat IA introuvable (dossier assets)'); });
    });
  });

  // ------------------------------------------------------------ a link to a closed block (a theme, a book of the Bible) opens it
  function openTarget() {
    var t = location.hash && d.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (t && t.tagName === 'DETAILS' && !t.open) {
      t.open = true;
      t.scrollIntoView({ block: 'start' });
    }
  }
  openTarget();
  window.addEventListener('hashchange', openTarget);

  // ------------------------------------------------------------ search in the titles and the words of the hymns
  /** How well a text answers the words typed, 0 = best, null = not at all. title, body: words joined by one space;
      near (when nothing answers): for each word typed, the words of the hymns written almost like it. */
  function rank(title, body, ws, near) {
    var T = ' ' + title + ' ', B = ' ' + body + ' ', q = ' ' + ws.join(' '), c = ws.join('');
    if (near) {
      var hit = function (text) { return near.every(function (l) { return l.some(function (w) { return text.indexOf(' ' + w + ' ') >= 0; }); }); };
      return hit(T) ? 0 : hit(B) ? 1 : null;
    }
    // each word at the beginning of a word of the text; a word of 1 or 2 letters: the whole word
    var all = function (text) {
      return ws.every(function (w) { return text.indexOf(' ' + w + (w.length < 3 && ws.length > 1 ? ' ' : '')) >= 0; });
    };
    if (T === q + ' ') return 0;
    if (T.indexOf(q + ' ') === 0) return 1;
    if (T.indexOf(q) === 0) return 2;
    if (c.length > 2 && title.replace(/ /g, '').indexOf(c) === 0) return 3;  // "jelaime", "leternel"
    if (T.indexOf(q + ' ') > 0) return 4;
    if (T.indexOf(q) > 0) return 5;
    if (all(T)) return 6;
    if (B.indexOf(q + ' ') >= 0) return 7;
    if (B.indexOf(q) >= 0) return 8;
    if (all(B)) return 9;
    return null;
  }
  BYB.rank = rank;
  /** At most max letters added, left out or changed between two words. */
  function close(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return false;
    var row = [], i, j;
    for (j = 0; j <= b.length; j++) row[j] = j;
    for (i = 1; i <= a.length; i++) {
      var diag = row[0], low = row[0] = i;
      for (j = 1; j <= b.length; j++) {
        var up = row[j];
        row[j] = Math.min(up + 1, row[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
        diag = up;
        if (row[j] < low) low = row[j];
      }
      if (low > max) return false;
    }
    return row[b.length] <= max;
  }
  function hymnSearch(input, box) {
    var items = $$('li[data-k]', box), index = null, vocabulary = null;
    var status = d.createElement('p');
    status.className = 'status';
    status.setAttribute('role', 'status');
    status.hidden = true;
    box.parentNode.insertBefore(status, box);
    function build() {
      index = items.map(function (li, i) {
        return { li: li, i: i, n: li.getAttribute('data-n'), old: li.getAttribute('data-b'), code: $('.code', li),
          title: words($('.t', li).textContent).join(' '), body: words(li.getAttribute('data-k')).slice(1).join(' ') };
      });
    }
    function likeIt(ws) {
      if (!vocabulary) {
        var seen = {};
        index.forEach(function (x) { x.body.split(' ').forEach(function (w) { seen[w] = 1; }); });
        vocabulary = Object.keys(seen);
      }
      return ws.map(function (w) {
        var max = w.length > 6 ? 2 : w.length > 3 ? 1 : 0;
        return vocabulary.filter(function (v) { return max ? close(w, v, max) : v === w; });
      });
    }
    function run() {
      if (!index) build();
      var v = input.value.trim(), ws = words(v), m = /^(?:cantique\s*)?(?:n\s*[°ºo]?\s*)?(\d+)$/i.exec(v), found = [], about = false;
      index.forEach(function (x) { if (x.code.textContent !== x.n) x.code.textContent = x.n; });
      if (m) {
        // the number itself, the hymn that had it in the songbook on paper, then the numbers that begin like it
        var num = String(Number(m[1]));
        index.forEach(function (x) {
          var s = x.n === num ? 0 : x.old === num ? 1 : x.n.indexOf(num) === 0 ? 2 : null;
          if (s === 1) x.code.innerHTML = esc(x.n) + '<br><small>ancien ' + esc(num) + '</small>';
          if (s !== null) found.push([s, x]);
        });
      } else if (ws.length) {
        var look = function (near) {
          index.forEach(function (x) {
            var s = rank(x.title, x.body, ws, near);
            if (s !== null) found.push([s, x]);
          });
        };
        look(null);
        if (!found.length) { look(likeIt(ws)); about = found.length > 0; }
      }
      found.sort(function (a, b) { return a[0] - b[0] || a[1].i - b[1].i; });
      var all = !v, list = d.createDocumentFragment();
      if (!all) items.forEach(function (li) { li.hidden = true; });
      (all ? index : found.map(function (f) { return f[1]; })).forEach(function (x) { x.li.hidden = false; list.appendChild(x.li); });
      box.insertBefore(list, box.firstChild);
      box.hidden = !all && !found.length;
      status.hidden = all;
      status.textContent = all ? '' : !found.length ? 'Aucun cantique trouvé. Essayez avec moins de mots.'
        : (about ? 'Rien d’écrit exactement ainsi. Le plus proche : ' : '') + found.length + (found.length > 1 ? ' cantiques' : ' cantique');
      // the words stay in the address: they are still there when coming back from a hymn
      try { history.replaceState(history.state, '', location.pathname + (v ? '?filtre=' + encodeURIComponent(v) : '')); } catch (e) { /* not allowed here */ }
    }
    input.addEventListener('input', run);
    var q0 = new URLSearchParams(location.search).get('filtre');
    if (q0) { input.value = q0; run(); }
    window.addEventListener('pageshow', function () { if (input.value.trim() && status.hidden) run(); });
  }

  // ------------------------------------------------------------ list filters
  $$('input[data-filter]').forEach(function (input) {
    var box = $(input.getAttribute('data-filter'));
    if (!box) return;
    if (input.hasAttribute('data-number')) { hymnSearch(input, box); return; }
    var items = $$('li[data-k]', box);
    input.addEventListener('input', function () {
      var v = input.value.trim(), ws = words(v);
      items.forEach(function (li) {
        var k = li.getAttribute('data-k');
        li.hidden = !ws.every(function (w) { return k.indexOf(w) >= 0; });
      });
      $$('ul.list, ol.list', box).forEach(function (ul) {
        var empty = !ul.querySelector('li:not([hidden])');
        ul.hidden = empty;
        var h = ul.previousElementSibling;
        if (h && /^H[23]$/.test(h.tagName)) h.hidden = empty;
      });
    });
    var q0 = new URLSearchParams(location.search).get('filtre');
    if (q0) { input.value = q0; input.dispatchEvent(new Event('input')); }
  });

  // ------------------------------------------------------------ home: quotation of the day, resume reading
  // (data/citations.js is loaded after this script: wait for it)
  d.addEventListener('DOMContentLoaded', quoteOfTheDay);
  // one theme a day (BYB.themes, made by build_site.py), and one of its quotations (BYB.tq): ‹ › change the theme,
  // "Autre citation" shows another quotation on the same theme
  function quoteOfTheDay() {
    var qbox = $('[data-quotes]');
    if (!qbox || !BYB.themes || !BYB.tq) return;
    var now = new Date(), day = Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 864e5), off = 0, more = 0;
    var T = BYB.themes.length;
    var mod = function (a, n) { return ((a % n) + n) % n; };
    var showQuote = function () {
      var n = day - 1 + off, t = mod(n, T), list = BYB.tq[t];
      if (!list || !list.length) return;
      var q = list[mod(Math.floor(n / T) + more, list.length)], th = BYB.themes[t];
      $('[data-q-label]', qbox).textContent = off || more ? 'Citation' : 'Citation du jour';
      var name = $('[data-q-theme]', qbox);
      name.textContent = th[0];
      name.href = ROOT + 'themes.html#theme-' + (t + 1);
      $('[data-q-refs]', qbox).textContent = th[2];
      $('blockquote p', qbox).textContent = '« ' + q[2] + ' »';
      var ref = $('.ref a', qbox);
      ref.textContent = q[1];
      ref.href = ROOT + q[0];
      $('[data-q-link]', qbox).href = ROOT + q[0];
    };
    $$('[data-q]', qbox).forEach(function (b) {
      b.addEventListener('click', function () { off += Number(b.getAttribute('data-q')); more = 0; showQuote(); });
    });
    var other = $('[data-q-more]', qbox);
    if (other) other.addEventListener('click', function () { more++; showQuote(); });
    showQuote();
  }
  var resume = $('[data-resume]'), last = get('last', null);
  if (resume && last && last.u) {
    resume.innerHTML = 'Reprendre la lecture : <a href="' + esc(ROOT + last.u + (last.a ? '#' + last.a : '')) + '">'
      + esc(last.t) + '</a>' + (last.l ? ' <small>(' + esc(last.l) + ')</small>' : '');
    resume.hidden = false;
  }

  // ------------------------------------------------------------ favourites page
  var favBox = KIND === 'favoris' && $('#favs');
  // favourites and highlights are shown by section, after the part of the site their page belongs to
  var SECTIONS = [['sermons/', 'Sermons'], ['livres/', 'Livres'], ['cantiques/', 'Cantiques'], ['bible/', 'Bible'], ['', 'Autres']];
  function bySection(list, prefix, item) {
    var groups = SECTIONS.map(function () { return []; });
    list.forEach(function (f, i) {
      for (var k = 0; k < SECTIONS.length; k++) if ((f.u || '').indexOf(SECTIONS[k][0]) === 0) { groups[k].push(item(f, i)); break; }
    });
    var shown = SECTIONS.map(function (s, k) { return [s[1], groups[k]]; }).filter(function (g) { return g[1].length; });
    var nav = shown.length > 1 ? '<p class="chips">' + shown.map(function (g) {
      return '<a href="#' + prefix + '-' + g[0].toLowerCase() + '">' + g[0] + ' (' + g[1].length + ')</a>';
    }).join('') + '</p>' : '';
    return nav + shown.map(function (g) {
      return '<h3 class="fav-sec" id="' + prefix + '-' + g[0].toLowerCase() + '">' + g[0] + ' <small>' + g[1].length + '</small></h3>' + g[1].join('');
    }).join('');
  }
  function renderFavs() {
    var list = favs();
    if (!list.length) {
      favBox.innerHTML = '<p class="status">Aucun favori pour le moment. Dans un sermon, touchez le numéro d\'un paragraphe ou le bouton « ☆ Favori ».</p>';
      return;
    }
    favBox.innerHTML = bySection(list, 'fav', function (f, i) {
      return '<div class="result"><button type="button" class="x" data-i="' + i + '">Retirer</button><h3><a href="'
        + esc(ROOT + f.u + (f.a ? '#' + f.a : '')) + '">' + esc(f.t || f.u) + '</a></h3>'
        + (f.x ? '<p class="hit">' + esc(f.x) + (f.x.length >= 280 ? '…' : '') + '</p>' : '')
        + '<p class="sub">ajouté le ' + new Date(f.at || 0).toLocaleDateString('fr-FR') + '</p></div>';
    });
  }
  // the highlighted passages, under the favourites
  var hlBox = KIND === 'favoris' && $('#hls');
  function renderHls() {
    var list = hls(), title = $('[data-hl-title]');
    if (title) title.hidden = !list.length;
    hlBox.innerHTML = bySection(list, 'hl', function (h, i) {
      return '<div class="result hl-item hl-' + h.c + '"><button type="button" class="x" data-r="' + i + '">Retirer</button><h3><a href="'
        + esc(ROOT + h.u + '#' + h.a) + '">' + esc(h.t || h.u) + '</a></h3>'
        + (h.x ? '<p class="hit"><span class="hl-s hl-' + h.c + '">' + esc(h.x) + '</span>' + (h.x.length >= 280 ? '…' : '') + '</p>' : '')
        + '<p class="sub">surligné le ' + new Date(h.at || 0).toLocaleDateString('fr-FR') + '</p></div>';
    });
  }
  if (favBox) {
    renderFavs();
    renderHls();
    favBox.addEventListener('click', function (e) {
      var i = e.target.getAttribute('data-i');
      if (i == null) return;
      var list = favs();
      list.splice(Number(i), 1);
      saveFavs(list);
      renderFavs();
    });
    hlBox.addEventListener('click', function (e) {
      var i = e.target.getAttribute('data-r');
      if (i == null) return;
      var list = hls();
      list.splice(Number(i), 1);
      set('hl', list);
      renderHls();
    });
    // the copy holds the favourites and the highlights (a copy made before the highlights is a plain list of favourites)
    var ex = $('[data-act=export]');
    if (ex) ex.addEventListener('click', function () {
      var a = d.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify({ favs: favs(), hl: hls() }, null, 1)], { type: 'application/json' }));
      a.download = 'favoris-byb.json';
      d.body.appendChild(a);
      a.click();
      a.remove();
    });
    var im = $('[data-act=import]');
    if (im) im.addEventListener('change', function () {
      var file = im.files[0];
      if (!file) return;
      file.text().then(function (t) {
        var saved = JSON.parse(t), list = favs(), marks = hls();
        (Array.isArray(saved) ? saved : saved.favs || []).forEach(function (f) { if (f && f.u && favIndex(f.u, f.a) < 0) list.push(f); });
        (Array.isArray(saved) ? [] : saved.hl || []).forEach(function (h) {
          if (!h || !h.u || !h.a) return;
          var known = h.r ? marks.some(function (m) { return m.id === h.id; }) : hlIndex(marks, h.u, h.a) >= 0;
          if (!known) marks.push(h);
        });
        saveFavs(list);
        set('hl', marks);
        renderFavs();
        renderHls();
        toast('Favoris repris');
      }).catch(function () { toast('Fichier illisible'); });
    });
  }

  // the search box of the header shows the current search
  var hq = new URLSearchParams(location.search).get('q');
  if (hq) $$('.qs input, .big-search input').forEach(function (i) { i.value = hq; });

  // ------------------------------------------------------------ the web app
  // The site on the internet, put on the home screen of a phone, works as an app: sw.js keeps the pages read, and the
  // home page can fetch all the others. Not in the Android, iPhone and Windows apps: they carry the whole site.
  var inApp = html.hasAttribute('data-app') || !!window.ReactNativeWebView || !!(window.chrome && window.chrome.webview);
  var web = !inApp && 'serviceWorker' in navigator && (location.protocol === 'https:' && location.hostname !== 'bileyiyabana.example'
    || /^(localhost|127\.0\.0\.1)$/.test(location.hostname));
  var installed = navigator.standalone === true || !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  BYB.app = { inApp: inApp, installed: web && installed };  // the Chat IA answers in the apps and in the web app
  if (web) {
    navigator.serviceWorker.register(ROOT + 'sw.js').then(function () {
      // a look for a newer version of the site (sw.js does it at most every 10 minutes)
      if (navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage('verifier');
    }).catch(function () { /* the site works without it */ });
  }
  var tiles = KIND === 'accueil' && $('.tiles');
  var ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (tiles && web && ios && !installed && !get('pwa-vu', false)) {
    var tip = d.createElement('p');
    tip.className = 'pwa-tip';
    tip.innerHTML = '<span><b>Installer sur cet appareil</b>, sans ordinateur : dans Safari, touchez <span class="pwa-share" title="Partager">'
      + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3.5M8 7l4-4 4 4M8.5 10H6v10.5h12V10h-2.5"/></svg></span>'
      + ' (Partager), puis « Sur l’écran d’accueil » et « Ajouter ».</span><button type="button" aria-label="Fermer">×</button>';
    tiles.insertAdjacentElement('beforebegin', tip);
    $('button', tip).addEventListener('click', function () { set('pwa-vu', true); tip.remove(); });
  }
  if (tiles && web && installed && 'caches' in window) offline(tiles);
  // the web app counted once per phone (a random number, nothing else), for the owner's page of the download site
  if (web && installed && !get('inst-ok', false)) {
    var me = get('inst', null) || Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    set('inst', me);
    fetch('https://bileyiyabana.netlify.app/api/installation', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ appareil: ios ? 'iphone' : /Android/.test(navigator.userAgent) ? 'android' : 'autre', id: me }) })
      .then(function (r) { if (r.ok) set('inst-ok', true); }).catch(function () { /* told at the next opening */ });
  }

  /** "Lire sans internet": every file of the site fetched once (sw.js keeps them), with the progress; started again by
      itself after an update of the site, when files changed. */
  function offline(after) {
    var base = new URL(ROOT || './', location.href).href, box = d.createElement('section'), stop = false, auto = true;
    box.className = 'horsligne';
    after.insertAdjacentElement('afterend', box);
    function mo(n) { return Math.max(1, Math.round(n / 1e6)) + ' Mo'; }
    function missing() {
      return Promise.all([fetch(base + 'manifest.txt', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw r; return r.text(); }),
        caches.open('byb-site').then(function (c) { return c.keys(); })]).then(function (a) {
        var have = {}, list = [];
        a[1].forEach(function (k) { have[k.url] = 1; });
        a[0].split('\n').forEach(function (line) {
          var i = line.indexOf(' '), j = line.indexOf(' ', i + 1), p = line.slice(j + 1);
          if (i > 0 && j > i && !/^(version\.json|manifest\.txt|sw\.js)$/.test(p) && !have[base + p]) list.push({ p: p, s: Number(line.slice(i + 1, j)) });
        });
        return list;
      });
    }
    function show() {
      missing().then(function (list) {
        if (!list.length) {
          box.innerHTML = '<p><b>✓ Toute la bibliothèque est sur cet appareil</b> : elle se lit sans internet.</p>';
          return;
        }
        var size = list.reduce(function (s, f) { return s + f.s; }, 0);
        var begun = get('horsligne', false);
        if (begun && auto) return run(list, size);  // begun earlier, or files changed with an update
        box.innerHTML = '<p><b>Lire sans internet</b> : les pages déjà ouvertes restent sur cet appareil. Pour avoir toute '
          + 'la bibliothèque, même sans connexion :</p><p><button type="button" class="button">' + (begun ? 'Reprendre le téléchargement' : 'Tout télécharger')
          + ' (' + mo(size) + ')</button></p>'
          + '<p class="note">Avec le wifi de préférence. Gardez l’application ouverte pendant le téléchargement ; s’il s’arrête, il reprend à la prochaine ouverture.</p>';
        $('button', box).addEventListener('click', function () { run(list, size); });
      }).catch(function () {  // no internet: nothing to offer until it comes back
        box.hidden = true;
        window.addEventListener('online', function back() {
          window.removeEventListener('online', back);
          box.hidden = false;
          show();
        });
      });
    }
    function run(list, size) {
      set('horsligne', true);
      stop = false;
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
      var done = 0, i = 0, failed = 0;
      box.innerHTML = '<p><b>Téléchargement de la bibliothèque</b> <span data-n></span></p><progress max="' + size + '" value="0"></progress>'
        + '<p class="note" data-room hidden></p><p><button type="button" class="button">Arrêter</button></p>';
      var n = $('[data-n]', box), bar = $('progress', box);
      function step() { n.textContent = mo(done) + ' sur ' + mo(size); bar.value = done; }
      step();
      $('button', box).addEventListener('click', function () { stop = true; set('horsligne', false); });
      if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(function (e) {
        if (e.quota && e.quota - e.usage < size * 1.1) {
          var room = $('[data-room]', box);
          room.textContent = 'Il faut environ ' + mo(size) + ' de place libre sur cet appareil.';
          room.hidden = false;
        }
      }).catch(function () {});
      function next() {
        if (stop || i >= list.length) return Promise.resolve();
        var f = list[i++];
        return fetch(base + f.p).then(function (r) { if (!r.ok) throw r; return r.arrayBuffer(); })
          .then(function () { done += f.s; step(); }, function () { failed++; }).then(next);
      }
      Promise.all([next(), next(), next(), next()]).then(function () {
        if (failed && !stop) {
          auto = false;  // not again by itself in this page: the button
          toast(failed + (failed > 1 ? ' fichiers manquent' : ' fichier manque') + ' : connexion coupée ?');
        }
        setTimeout(show, 1500);  // what is still missing (sw.js finishes keeping the last files)
      });
    }
    show();
  }
})();
