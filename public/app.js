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


  /* ---- Drawing ---- */

  var SVGNS = 'http://www.w3.org/2000/svg';
  /* Inline icons (stroke paths on a 24px grid). The verdict never relies on colour or icon alone: text is always next to it. */
  var ICONS = {
    indian: { p: ['m5 12.5 4.5 4.5L19 7.5'], w: 2.8 },
    foreign: { p: ['M3.5 12h17', 'M12 3.5c2.6 2.4 3.8 5.3 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.3-3.8-8.5S9.4 5.9 12 3.5Z'], c: [12, 12, 8.5], w: 2 },
    widely_held: { p: ['M12 4a8 8 0 0 1 0 16Z'], c: [12, 12, 8], w: 2.2, fill: 1 },
    unknown: { p: ['M9.2 9.2a2.9 2.9 0 1 1 4 2.7c-.8.4-1.2 1-1.2 1.9v.6', 'M12 17.6h.01'], w: 2.6 },
    factory: { p: ['M3 20V10l5 3V10l5 3V6l8 4v10Z', 'M3 20h18'], w: 1.8 },
    clock: { p: ['M12 7.5V12l3 2'], c: [12, 12, 8.5], w: 2 },
    link: { p: ['M14 4h6v6', 'M20 4 11 13', 'M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5'], w: 2 },
    search: { p: ['M16.5 16.5 21 21'], c: [11, 11, 7], w: 1.6 }
  };

  function icon(name, size) {
    var d = ICONS[name];
    var s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('width', size || 18);
    s.setAttribute('height', size || 18);
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('focusable', 'false');
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', d.w);
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    if (d.c) {
      var c = document.createElementNS(SVGNS, 'circle');
      c.setAttribute('cx', d.c[0]); c.setAttribute('cy', d.c[1]); c.setAttribute('r', d.c[2]);
      s.appendChild(c);
    }
    d.p.forEach(function (path) {
      var p = document.createElementNS(SVGNS, 'path');
      p.setAttribute('d', path);
      if (d.fill) { p.setAttribute('fill', 'currentColor'); p.setAttribute('stroke', 'none'); }
      s.appendChild(p);
    });
    return s;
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

  function sourceItems(ul, tag, urls) {
    urls.forEach(function (url) {
      if (!/^https:\/\//.test(url)) { return; }
      var li = el('li');
      li.appendChild(el('span', 'tag', tag));
      var a = el('a', '', sourceLabel(url));
      a.href = url;
      a.rel = 'noopener noreferrer external';
      a.appendChild(icon('link', 14));
      li.appendChild(a);
      ul.appendChild(li);
    });
  }

  function verdict(r) {
    var v = el('div', 'verdict');
    var disc = el('span', 'vicon');
    disc.appendChild(icon(r.ownership, 20));
    v.appendChild(disc);
    var t = el('div');
    t.appendChild(el('strong', '', OWN_LABEL[r.ownership]));
    t.appendChild(el('span', 'vsub', 'Owned by ' + r.c.name));
    v.appendChild(t);
    return v;
  }

  function card(r, top) {
    var li = el('li', 'card v-' + r.ownership + (top ? ' top' : ''));
    if (top) { li.appendChild(el('p', 'best', 'Best match')); }
    var head = el('div', 'card-head');
    head.appendChild(el('h2', '', r.name));
    head.appendChild(el('span', 'cat', catName[r.category] || r.category));
    li.appendChild(head);
    li.appendChild(verdict(r));

    var pills = el('div', 'pills');
    /* the made-in-India note appears only where a source says so */
    if (MII_SHOWN[r.made_in_india]) {
      var m = el('span', 'pill mii-' + r.made_in_india);
      m.appendChild(icon('factory', 16));
      m.appendChild(document.createTextNode(MII_LABEL[r.made_in_india]));
      pills.appendChild(m);
    }
    if (r.due) {
      var due = el('span', 'pill due');
      due.appendChild(icon('clock', 16));
      due.appendChild(document.createTextNode('Due for recheck'));
      due.title = 'Not checked for more than ' + RECHECK_DAYS + ' days. Follow the source before you rely on it.';
      pills.appendChild(due);
    }
    li.appendChild(pills);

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

    var src = el('div', 'sources');
    src.appendChild(el('h3', '', 'Sources'));
    var ul = el('ul');
    sourceItems(ul, 'Brand', r.sources);
    sourceItems(ul, 'Owner', r.c.sources);
    src.appendChild(ul);
    li.appendChild(src);
    return li;
  }

  function emptyState() {
    var e = el('li', 'empty');
    var art = el('span', 'art');
    art.appendChild(icon('search', 48));
    e.appendChild(art);
    var filtered = state.cat || state.own || state.mii;
    e.appendChild(el('h2', '', state.q ? 'No brand matches “' + state.q + '”' : 'No brand matches these filters'));
    e.appendChild(el('p', '', 'Check the spelling or try the company name. ' +
      (filtered ? 'Filters are on, so some brands are hidden. ' : '') +
      'If the brand is missing, tell us so it can be added with a source.'));
    var actions = el('div', 'actions');
    if (filtered) {
      var b1 = el('button', 'btn primary', 'Clear filters');
      b1.type = 'button';
      b1.addEventListener('click', resetAll.bind(null, true));
      actions.appendChild(b1);
    }
    if (state.q) {
      var b2 = el('button', 'btn' + (filtered ? '' : ' primary'), 'Clear search');
      b2.type = 'button';
      b2.addEventListener('click', function () { setQuery(''); elQ.focus(); });
      actions.appendChild(b2);
    }
    var a = el('a', 'btn', 'Tell us it is missing');
    a.href = '#say';
    actions.appendChild(a);
    e.appendChild(actions);
    return e;
  }

  function render() {
    var n = matches.length;
    var show = Math.min(n, state.shown);
    var frag = document.createDocumentFragment(), i;
    /* an exact name or alias match is drawn wide, as the answer */
    var top = !!state.q && n > 0 && matches[0].s >= 900;
    for (i = 0; i < show; i++) { frag.appendChild(card(matches[i].r, top && i === 0)); }
    if (!n) { frag.appendChild(emptyState()); }
    elResults.replaceChildren(frag);
    elMore.hidden = show >= n;
    if (!elMore.hidden) { elMore.textContent = 'Show more (' + (n - show) + ' left)'; }
    var indian = 0;
    for (i = 0; i < n; i++) { if (matches[i].r.ownership === 'indian') { indian++; } }
    elCount.replaceChildren();
    elCount.appendChild(document.createTextNode(n === 1 ? '1 brand' : n + ' brands'));
    if (n) { elCount.appendChild(el('span', 'muted', ' · ' + indian + ' Indian-owned')); }
    elClear.hidden = !elQ.value;
    document.body.classList.toggle('searching', !!state.q);
    var on = (state.own ? 1 : 0) + (state.mii ? 1 : 0) + (state.cat ? 1 : 0);
    $('filter-count').textContent = on ? '(' + on + ' on)' : '';
    if (on) { $('filters-panel').open = true; }
    syncChips();
  }

  function syncChips() {
    var chips = elChips.querySelectorAll('.chip');
    for (var i = 0; i < chips.length; i++) {
      chips[i].setAttribute('aria-pressed', chips[i].getAttribute('data-cat') === state.cat ? 'true' : 'false');
    }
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

  function stats(n, own, cats) {
    var items = [[n, 'brands'], [own.indian || 0, 'Indian-owned'], [own.foreign || 0, 'foreign-owned'], [cats, 'categories']];
    var frag = document.createDocumentFragment();
    items.forEach(function (it) {
      var li = el('li');
      li.appendChild(el('b', '', String(it[0])));
      li.appendChild(el('span', '', it[1]));
      frag.appendChild(li);
    });
    $('stats').replaceChildren(frag);
  }

  function prepare(brands, companies, categories) {
    var byId = {}, groups = {}, order = [];
    companies.forEach(function (c) { byId[c.id] = c; });
    categories.forEach(function (c) {
      catName[c.id] = c.name;
      if (!groups[c.group]) { groups[c.group] = []; order.push(c.group); }
      groups[c.group].push(c);
    });
    var counts = {}, used = 0;
    brands.forEach(function (b) { counts[b.category] = (counts[b.category] || 0) + 1; });
    var chipFrag = document.createDocumentFragment();
    order.forEach(function (g) {
      var og = document.createElement('optgroup');
      og.label = g;
      var box = el('div', 'group');
      box.appendChild(el('h3', '', g));
      var ul = el('ul', 'chips');
      groups[g].forEach(function (c) {
        if (!counts[c.id]) { return; }
        used++;
        var o = document.createElement('option');
        o.value = c.id;
        o.textContent = c.name + ' (' + counts[c.id] + ')';
        og.appendChild(o);
        var li = el('li');
        var b = el('button', 'chip', c.name);
        b.type = 'button';
        b.setAttribute('data-cat', c.id);
        b.setAttribute('aria-pressed', 'false');
        b.appendChild(el('span', 'n', String(counts[c.id])));
        li.appendChild(b);
        ul.appendChild(li);
      });
      if (og.children.length) {
        elCat.appendChild(og);
        box.appendChild(ul);
        chipFrag.appendChild(box);
      }
    });
    elChips.replaceChildren(chipFrag);
    $('cat-total').textContent = '(' + used + ')';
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
    var own = {};
    rows.forEach(function (r) { own[r.ownership] = (own[r.ownership] || 0) + 1; });
    stats(rows.length, own, used);
    dayChips(brands, byId);
  }

  /* "A day of everyday brands": each chip names a brand id. Fill in the brand's name and search term, and
     colour its dot by the owner type. A chip whose brand is missing from the data is removed. */
  function dayChips(brands, byId) {
    var bById = {};
    brands.forEach(function (b) { bById[b.id] = b; });
    Array.prototype.forEach.call(document.querySelectorAll('#day button[data-id]'), function (btn) {
      var b = bById[btn.getAttribute('data-id')];
      var c = b && byId[b.company];
      if (!c) { btn.parentNode.remove(); return; }
      var dot = btn.querySelector('.dot');
      btn.replaceChildren(dot, document.createTextNode(b.name.replace(/ \(.*\)$/, '')));
      btn.setAttribute('data-q', b.name);
      dot.className = 'dot ' + c.ownership;
      btn.setAttribute('aria-label', b.name + ': ' + (OWN_LABEL[c.ownership] || c.ownership));
    });
  }

  function getJson(path) {
    return fetch(path, { credentials: 'omit' }).then(function (r) {
      if (!r.ok) { throw new Error(path + ' ' + r.status); }
      return r.json();
    });
  }

  /* ---- Events ---- */

  var elClear = $('clear'), elChips = $('cat-chips');

  function setQuery(v) {
    elQ.value = v;
    state.q = v.trim().slice(0, 80);
    state.shown = PAGE;
    apply();
  }

  function resetAll(keepQuery) {
    var q = keepQuery === true ? state.q : '';
    state = { q: q, cat: '', own: '', mii: '', shown: PAGE };
    elQ.value = q; elCat.value = ''; elMii.value = ''; setOwn('');
    apply();
    elQ.focus();
  }

  var timer = null;
  elQ.addEventListener('input', function () {
    elClear.hidden = !elQ.value;
    clearTimeout(timer);
    timer = setTimeout(function () { state.q = elQ.value.trim().slice(0, 80); state.shown = PAGE; apply(); }, 90);
  });
  elQ.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && elQ.value) { e.preventDefault(); setQuery(''); }
  });
  $('search-form').addEventListener('submit', function (e) {
    e.preventDefault();
    state.q = elQ.value.trim().slice(0, 80); state.shown = PAGE; apply();
    elResults.focus();
  });
  elClear.addEventListener('click', function () { setQuery(''); elQ.focus(); });
  function trySearch(e) {
    var b = e.target.closest ? e.target.closest('button[data-q]') : null;
    if (!b) { return; }
    state.cat = ''; state.own = ''; state.mii = '';
    elCat.value = ''; elMii.value = ''; setOwn('');
    setQuery(b.getAttribute('data-q'));
    elResults.focus();
  }
  $('try').addEventListener('click', trySearch);
  $('day').addEventListener('click', trySearch);
  elChips.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('.chip') : null;
    if (!b) { return; }
    var id = b.getAttribute('data-cat');
    state.cat = state.cat === id ? '' : id;
    elCat.value = state.cat;
    state.shown = PAGE;
    apply();
  });
  /* "/" jumps to the search box, as on many sites, unless the visitor is typing somewhere */
  document.addEventListener('keydown', function (e) {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) { return; }
    var t = e.target, tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) { return; }
    e.preventDefault();
    elQ.focus();
    elQ.select();
  });
  /* links to the comment box open it */
  document.addEventListener('click', function (e) {
    var a = e.target.closest ? e.target.closest('a[href="#say"]') : null;
    if (!a) { return; }
    var d = document.querySelector('#say details');
    if (d) { d.open = true; }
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
  elReset.addEventListener('click', resetAll);

  /* open the category list by default on wide screens, where it fits without pushing results down far */
  if (window.matchMedia && window.matchMedia('(min-width: 900px)').matches) {
    /* on a fresh visit (no search in the link) categories and filters are the starting point;
       with a search, the answer comes first */
    if (!new URLSearchParams(location.search).get('q')) { $('browse').open = true; $('filters-panel').open = true; }
  }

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
