/* Indian Brands: client-side search over the JSON data. No dependencies. */
(function () {
  'use strict';

  var PAGE = 40;
  var OWN_LABEL = {
    indian: 'Indian-owned',
    foreign: 'Foreign-owned',
    widely_held: 'Indian, widely held',
    unknown: 'Owner: don\'t know'
  };
  var OWN_MARK = { indian: '✓', foreign: '✕', widely_held: '◐', unknown: '?' };
  var MII_LABEL = {
    '100': '100% made in India',
    '51': '51% or more made in India',
    partial: 'Made in India, share not given',
    no: 'Not made in India',
    unknown: 'Made in India: don\'t know',
    na: 'Service (not a made product)'
  };

  var MII_SHOWN = { '100': true, '51': true, partial: true, no: true };

  /* Rows are rechecked every 6 months; a row not checked for more than 180 days is flagged. */
  var RECHECK_DAYS = 180;
  var DAY_MS = 86400000;
  var HOSTS = {
    'bseindia.com': 'BSE filing', 'nseindia.com': 'NSE filing', 'sebi.gov.in': 'SEBI',
    'sec.gov': 'US SEC filing', 'rbi.org.in': 'RBI'
  };

  function daysSince(text) {
    var t = Date.parse(String(text || '') + 'T00:00:00Z');
    return isNaN(t) ? 0 : Math.floor((Date.now() - t) / DAY_MS);
  }

  var state = { q: '', cat: '', own: '', mii: '', shown: PAGE };
  var rows = [];
  var catName = {};
  var matches = [];

  var $ = function (id) { return document.getElementById(id); };
  var elQ = $('q'), elCat = $('cat'), elMii = $('mii'), elCount = $('count');
  var elResults = $('results'), elMore = $('more'), elReset = $('reset');

  function fold(s) {
    return String(s || '')
      .normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  }

  /* Edit distance with an early exit once it passes `max`. */
  function within(a, b, max) {
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > max) { return false; }
    var prev = [], prevPrev = [], cur = [], i, j;
    for (j = 0; j <= lb; j++) { prev[j] = j; }
    for (i = 1; i <= la; i++) {
      cur = [i];
      var best = cur[0];
      for (j = 1; j <= lb; j++) {
        var cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        var v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (i > 1 && j > 1 && a.charCodeAt(i - 1) === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) {
          v = Math.min(v, prevPrev[j - 2] + 1);
        }
        cur[j] = v;
        if (v < best) { best = v; }
      }
      if (best > max) { return false; }
      prevPrev = prev;
      prev = cur;
    }
    return prev[lb] <= max;
  }

  function tokenScore(tok, row) {
    var best = 0, i, w;
    if (row.fName === tok) { return 100; }
    if (row.fName.indexOf(tok) === 0) { best = 80; }
    for (i = 0; i < row.fAliases.length; i++) {
      if (row.fAliases[i] === tok) { best = Math.max(best, 90); }
      else if (row.fAliases[i].indexOf(tok) === 0) { best = Math.max(best, 70); }
    }
    if (best >= 70) { return best; }
    for (i = 0; i < row.words.length; i++) {
      w = row.words[i];
      if (w === tok) { best = Math.max(best, 65); }
      else if (w.indexOf(tok) === 0) { best = Math.max(best, 55); }
    }
    if (best) { return best; }
    if (row.fName.replace(/ /g, '').indexOf(tok) >= 0) { best = 45; }
    if (!best && row.hay.indexOf(tok) >= 0) { best = tok.length >= 3 ? 30 : 0; }
    if (best) { return best; }
    var max = tok.length >= 8 ? 2 : (tok.length >= 4 ? 1 : 0);
    if (max) {
      for (i = 0; i < row.nameWords.length; i++) {
        w = row.nameWords[i];
        if (within(tok, w, max)) { return 20; }
        /* a misspelt start of a longer word, e.g. "colgat" or "samsng" */
        if (tok.length >= 5 && w.length > tok.length && within(tok, w.slice(0, tok.length), 1)) { return 15; }
      }
    }
    return 0;
  }

  function score(row, toks, joined) {
    if (!toks.length) { return 1; }
    var total = 0, i, s;
    if (row.fName === joined) { return 1000; }
    for (i = 0; i < row.fAliases.length; i++) { if (row.fAliases[i] === joined) { return 900; } }
    if (row.fName.indexOf(joined) === 0) { total += 200; }
    else if (row.fName.replace(/ /g, '') === joined.replace(/ /g, '')) { total += 500; }
    for (i = 0; i < toks.length; i++) {
      s = tokenScore(toks[i], row);
      if (!s) { return 0; }
      total += s;
    }
    return total;
  }

  function apply() {
    var joined = fold(state.q);
    var toks = joined ? joined.split(' ') : [];
    var out = [], i, r, s;
    for (i = 0; i < rows.length; i++) {
      r = rows[i];
      if (state.cat && r.category !== state.cat) { continue; }
      if (state.own && r.ownership !== state.own) { continue; }
      if (state.mii && r.made_in_india !== state.mii) { continue; }
      s = score(r, toks, joined);
      if (s) { out.push({ r: r, s: s }); }
    }
    out.sort(function (a, b) { return b.s - a.s || (a.r.fName < b.r.fName ? -1 : a.r.fName > b.r.fName ? 1 : 0); });
    matches = out;
    render();
    syncUrl();
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) { n.className = cls; }
    if (text !== undefined && text !== null) { n.textContent = text; }
    return n;
  }

  function fact(dl, label, value) {
    if (!value) { return; }
    var d = el('div');
    d.appendChild(el('dt', '', label));
    d.appendChild(el('dd', '', value));
    dl.appendChild(d);
  }

  function sourceLabel(url) {
    try {
      var u = new URL(url);
      var host = u.hostname.replace(/^www\./, '');
      if (/wikipedia\.org$/.test(host)) {
        return 'Wikipedia: ' + decodeURIComponent(u.pathname.replace(/^\/wiki\//, '')).replace(/_/g, ' ');
      }
      var base = host.split('.').slice(-2).join('.');
      return HOSTS[host] || HOSTS[base] || host;
    } catch (e) { return url; }
  }

  function sourceList(title, urls) {
    var p = el('div', 'sources');
    p.appendChild(el('span', '', title));
    var ul = el('ul');
    urls.forEach(function (url) {
      if (!/^https:\/\//.test(url)) { return; }
      var li = el('li');
      var a = el('a', '', sourceLabel(url));
      a.href = url;
      a.rel = 'noopener noreferrer external';
      li.appendChild(a);
      ul.appendChild(li);
    });
    p.appendChild(ul);
    return p;
  }

  function card(r) {
    var li = el('li', 'card own-' + r.ownership);
    var head = el('div', 'card-head');
    head.appendChild(el('h2', '', r.name));
    head.appendChild(el('span', 'cat', catName[r.category] || r.category));
    li.appendChild(head);

    var badges = el('div', 'badges');
    var b1 = el('span', 'badge own-' + r.ownership);
    var mark = el('span', '', OWN_MARK[r.ownership]);
    mark.setAttribute('aria-hidden', 'true');
    b1.appendChild(mark);
    b1.appendChild(el('span', '', OWN_LABEL[r.ownership]));
    badges.appendChild(b1);
    /* the made-in-India note appears only where a source says so */
    if (MII_SHOWN[r.made_in_india]) {
      badges.appendChild(el('span', 'badge mii-' + r.made_in_india, MII_LABEL[r.made_in_india]));
    }
    if (r.due) {
      var due = el('span', 'badge due', 'Due for recheck');
      due.title = 'Not checked for more than ' + RECHECK_DAYS + ' days. Follow the source before you rely on it.';
      badges.appendChild(due);
    }
    li.appendChild(badges);

    var dl = el('dl', 'facts');
    fact(dl, 'Company', r.c.name);
    fact(dl, 'Controlled by', r.c.controlled_by);
    fact(dl, 'Head office', r.c.hq);
    fact(dl, 'Brand origin', r.origin);
    fact(dl, 'Ownership as of', r.c.as_of);
    fact(dl, 'Last checked', r.checked);
    li.appendChild(dl);

    if (r.note) { li.appendChild(el('p', 'note', r.note)); }
    if (r.c.note) { li.appendChild(el('p', 'note', r.c.note)); }

    li.appendChild(sourceList('Brand source:', r.sources));
    li.appendChild(sourceList('Ownership source:', r.c.sources));
    return li;
  }

  function render() {
    var n = matches.length;
    var show = Math.min(n, state.shown);
    var frag = document.createDocumentFragment(), i;
    for (i = 0; i < show; i++) { frag.appendChild(card(matches[i].r)); }
    if (!n) {
      var e = el('li', 'empty');
      e.appendChild(el('p', '', 'No brand matches that search.'));
      e.appendChild(el('p', '', 'Check the spelling, clear the filters, or tell us which brand is missing so it can be added with a source.'));
      frag.appendChild(e);
    }
    elResults.replaceChildren(frag);
    elMore.hidden = show >= n;
    if (!elMore.hidden) { elMore.textContent = 'Show more (' + (n - show) + ' left)'; }
    var indian = 0;
    for (i = 0; i < n; i++) { if (matches[i].r.ownership === 'indian') { indian++; } }
    elCount.textContent = n === 1 ? '1 brand' + (indian ? ', Indian-owned' : '')
      : n + ' brands' + (n ? ' · ' + indian + ' Indian-owned' : '');
  }

  function syncUrl() {
    var p = new URLSearchParams();
    if (state.q) { p.set('q', state.q); }
    if (state.cat) { p.set('cat', state.cat); }
    if (state.own) { p.set('own', state.own); }
    if (state.mii) { p.set('mii', state.mii); }
    var qs = p.toString();
    try { history.replaceState(null, '', qs ? '?' + qs : location.pathname); } catch (e) { /* file:// */ }
  }

  function setOwn(v) {
    var radios = document.querySelectorAll('input[name="own"]');
    for (var i = 0; i < radios.length; i++) { radios[i].checked = radios[i].value === v; }
  }

  function readUrl() {
    var p = new URLSearchParams(location.search);
    state.q = (p.get('q') || '').slice(0, 80);
    state.cat = catName[p.get('cat')] ? p.get('cat') : '';
    state.own = OWN_LABEL[p.get('own')] ? p.get('own') : '';
    state.mii = MII_SHOWN[p.get('mii')] ? p.get('mii') : '';
    elQ.value = state.q;
    elCat.value = state.cat;
    elMii.value = state.mii;
    setOwn(state.own);
  }

  function prepare(brands, companies, categories) {
    var byId = {}, groups = {}, order = [];
    companies.forEach(function (c) { byId[c.id] = c; });
    categories.forEach(function (c) {
      catName[c.id] = c.name;
      if (!groups[c.group]) { groups[c.group] = []; order.push(c.group); }
      groups[c.group].push(c);
    });
    var counts = {};
    brands.forEach(function (b) { counts[b.category] = (counts[b.category] || 0) + 1; });
    order.forEach(function (g) {
      var og = document.createElement('optgroup');
      og.label = g;
      groups[g].forEach(function (c) {
        if (!counts[c.id]) { return; }
        var o = document.createElement('option');
        o.value = c.id;
        o.textContent = c.name + ' (' + counts[c.id] + ')';
        og.appendChild(o);
      });
      if (og.children.length) { elCat.appendChild(og); }
    });
    rows = brands.filter(function (b) { return byId[b.company]; }).map(function (b) {
      var c = byId[b.company];
      var fName = fold(b.name);
      var fAliases = (b.aliases || []).map(fold);
      var nameWords = fName.split(' ');
      fAliases.forEach(function (a) { nameWords = nameWords.concat(a.split(' ')); });
      var fCompany = fold(c.name);
      var words = nameWords.concat(fCompany.split(' '));
      return {
        name: b.name, category: b.category, made_in_india: b.made_in_india, origin: b.origin || '',
        note: b.note || '', sources: b.sources || [], c: c,
        /* the older of the brand and owner dates, so a card never looks fresher than its oldest part */
        checked: b.last_checked < c.last_checked ? b.last_checked : c.last_checked,
        due: daysSince(b.last_checked) > RECHECK_DAYS || daysSince(c.last_checked) > RECHECK_DAYS,
        ownership: c.ownership, fName: fName, fAliases: fAliases, nameWords: nameWords, words: words,
        hay: [fName, fAliases.join(' '), fCompany, fold(c.controlled_by), fold(catName[b.category])].join(' ')
      };
    });
  }

  function getJson(path) {
    return fetch(path, { credentials: 'omit' }).then(function (r) {
      if (!r.ok) { throw new Error(path + ' ' + r.status); }
      return r.json();
    });
  }

  var timer = null;
  elQ.addEventListener('input', function () {
    clearTimeout(timer);
    timer = setTimeout(function () { state.q = elQ.value.trim().slice(0, 80); state.shown = PAGE; apply(); }, 90);
  });
  $('search-form').addEventListener('submit', function (e) {
    e.preventDefault();
    state.q = elQ.value.trim().slice(0, 80); state.shown = PAGE; apply();
    elResults.focus();
  });
  elCat.addEventListener('change', function () { state.cat = elCat.value; state.shown = PAGE; apply(); });
  elMii.addEventListener('change', function () { state.mii = elMii.value; state.shown = PAGE; apply(); });
  $('own-filter').addEventListener('change', function (e) {
    if (e.target && e.target.name === 'own') { state.own = e.target.value; state.shown = PAGE; apply(); }
  });
  elMore.addEventListener('click', function () {
    var first = state.shown;
    state.shown += PAGE;
    render();
    var next = elResults.children[first];
    if (next) { next.setAttribute('tabindex', '-1'); next.focus(); }
  });
  elReset.addEventListener('click', function () {
    state = { q: '', cat: '', own: '', mii: '', shown: PAGE };
    elQ.value = ''; elCat.value = ''; elMii.value = ''; setOwn('');
    apply();
    elQ.focus();
  });

  Promise.all([getJson('data/brands.json'), getJson('data/companies.json'), getJson('data/categories.json')])
    .then(function (d) {
      prepare(d[0], d[1], d[2]);
      readUrl();
      apply();
    })
    .catch(function () {
      elCount.textContent = 'Could not load the brand data. Reload the page to try again.';
    });
})();
