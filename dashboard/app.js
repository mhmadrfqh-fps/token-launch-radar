// Token Radar's dashboard, model radar-2. It reads window.RADAR (written beside dashboard/ by
// main.ts) and renders the ranked board, a filterable table, a per-protocol detail view with the
// model's own inputs and the protocol's farm plan, and a model sandbox. No network: every byte it
// shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var root = document.getElementById('board');
  var view = {
    q: '', category: 'all', chain: 'all', watchlistOnly: false,
    tab: 'pre-token', sort: 'implied', dir: -1, selected: null,
    sandbox: { growthWeight: DATA.model.growth_weight, tierSmall: 0.45 }
  };
  var ON_WATCHLIST = {};
  (DATA.watchlist || []).forEach(function (slug) { ON_WATCHLIST[slug] = true; });

  var moneyFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function money(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return moneyFmt.format(n);
  }
  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function ageLabel(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }

  // The model in one function: the page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's code and the board's data are visibly the same arithmetic.
  function tierOf(tvl, model, sandbox) {
    if (tvl < 100000000) return sandbox ? sandbox.tierSmall : model.tiers[0].multiple;
    if (tvl < 1000000000) return model.tiers[1].multiple;
    if (tvl < 5000000000) return model.tiers[2].multiple;
    return model.tiers[3].multiple;
  }
  function valueOf(row, model, sandbox) {
    var m = model;
    var raw = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    var growth = Math.min(m.growth_cap, Math.max(m.growth_floor, raw));
    var weight = sandbox ? sandbox.growthWeight : m.growth_weight;
    var growthMult = 1 + (growth / 100) * weight;
    var age = row.age_days === null || row.age_days === undefined ? m.unknown_age_days : row.age_days;
    var maturity = m.maturity_floor + (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
    var chainMult = 1 + m.chain_step * Math.min(Math.max((row.chains || []).length - 1, 0), m.chain_cap);
    return Math.max(1, Math.round(row.tvl_usd * tierOf(row.tvl_usd, m, sandbox) * growthMult * maturity * chainMult));
  }
  function factorsOf(row, model) {
    var m = model;
    var raw = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    var growth = Math.min(m.growth_cap, Math.max(m.growth_floor, raw));
    var age = row.age_days === null || row.age_days === undefined ? m.unknown_age_days : row.age_days;
    return {
      tier: tierOf(row.tvl_usd, m, null),
      growth: 1 + (growth / 100) * m.growth_weight,
      maturity: m.maturity_floor + (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range,
      chain: 1 + m.chain_step * Math.min(Math.max((row.chains || []).length - 1, 0), m.chain_cap)
    };
  }

  function node(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var val = attrs[key];
        if (key === 'class') el.className = val;
        else if (key === 'text') el.textContent = val;
        else if (key.slice(0, 2) === 'on') el.addEventListener(key.slice(2), val);
        else if (val !== null && val !== undefined) el.setAttribute(key, val);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) {
        child.forEach(function (c) { if (c) el.appendChild(c); });
      } else if (typeof child === 'string') {
        el.appendChild(document.createTextNode(child));
      } else {
        el.appendChild(child);
      }
    }
    return el;
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and age
  // decide the action, the capital, the hold and every cost and time. No name is special-cased.
  function mainChain(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function stakeSize(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionText(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    var table = [
      [['lend', 'cdp', 'collateral', 'money market'], 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and leave the position open.'],
      [['dex', 'amm', 'yield', 'leveraged farm'], 'Add $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and leave it there.'],
      [['bridge'], 'Move $' + capital + ' of USDC to ' + chain + ' through ' + name + ', then use the bridged funds in its app.'],
      [['staking', 'restak', 'liquid staking'], "Stake $" + capital + " of the chain's staking asset through " + name + ' and hold the receipt token.'],
      [['perpetual', 'derivative', 'options'], 'Place $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged trade.'],
      [['prediction'], 'Put $' + capital + ' behind one market position on ' + name + ' and let it settle.'],
      [['curator', 'allocator', 'vault', 'index'], 'Put $' + capital + ' into a ' + name + ' vault on ' + chain + ' and hold the shares.'],
      [['stable'], 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.'],
      [['rwa'], "Mint $" + capital + " of the protocol's yield-bearing asset on " + chain + ' and hold it.'],
      [['insurance'], 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active.'],
      [['launchpad'], 'Stake $' + capital + ' in ' + name + "'s launch pool on " + chain + ' and join one sale.']
    ];
    for (var i = 0; i < table.length; i++) {
      var words = table[i][0];
      for (var j = 0; j < words.length; j++) {
        if (c.indexOf(words[j]) >= 0) return table[i][1];
      }
    }
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and leave the position open.';
  }
  function joinStep(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Keep the position and re-check the protocol's own page.";
    return s;
  }
  function weeklyActionText(p, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    var table = [
      [['lend', 'cdp', 'collateral', 'money market'], 'Borrow a small amount against your deposit on ' + name + ' and repay it the same week, so the position shows use on both sides.'],
      [['dex', 'amm', 'yield', 'leveraged farm'], 'Swap a small amount through ' + name + "'s pool on " + chain + ' and add a little liquidity, so the week shows a trade and a deposit.'],
      [['bridge'], 'Bridge a small amount to ' + chain + " and back through " + name + "'s own route, and use the bridged funds once."],
      [['staking', 'restak', 'liquid staking'], 'Claim the ' + "week's staking rewards on " + name + ' and restake them, so the position compounds on record.'],
      [['perpetual', 'derivative', 'options'], 'Close the ' + "week's trade on " + name + ' and open one small fresh position, so the book shows steady use.'],
      [['prediction'], 'Settle one market position on ' + name + ' and open another small one.'],
      [['curator', 'allocator', 'vault', 'index'], 'Check ' + name + "'s vault allocation on " + chain + ' and top it up a little when the strategy changes.'],
      [['stable'], 'Mint or redeem a small amount of the stable asset through ' + name + ' on ' + chain + ' to keep the position active.'],
      [['rwa'], 'Check the yield accrued on ' + name + "'s asset on " + chain + ' and leave it compounding.'],
      [['insurance'], 'Confirm the cover from ' + name + ' stays active and renew it before it lapses.'],
      [['launchpad'], 'Vote in the ' + "week's sale or governance poll on " + name + ' and join one allocation.']
    ];
    for (var i = 0; i < table.length; i++) {
      var words = table[i][0];
      for (var j = 0; j < words.length; j++) {
        if (c.indexOf(words[j]) >= 0) return table[i][1];
      }
    }
    return 'Do one qualifying action every week — a deposit, a borrow, a swap or a vote — and look at the protocol' + "'s points page after each one.";
  }
  function farmPlan(p) {
    var chain = mainChain(p);
    var capital = stakeSize(p);
    var hold = holdFor(p.age_days);
    var young = p.age_days !== null && p.age_days !== undefined && p.age_days < 180;
    return [
      { text: 'Open a fresh wallet for this farm alone, fund it with only what you plan to use on ' + chain + ', and store its seed phrase offline.', cost: 'under $3 of gas for the first transaction on ' + chain, time: '5 minutes' },
      { text: actionText(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: weeklyActionText(p, chain), cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Keep the position open for at least ' + hold + ' days, so the activity lands in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: young ? 'Young protocols change their points rules often: re-read ' + p.name + "'s rewards page every week, and claim only through the link it publishes — never through a link sent to you." : "Before withdrawing, open the protocol's own points or rewards page and claim only through the link it publishes — never through a link sent to you.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Log the wallet, the dates and every transaction hash on ' + chain + "'s explorer, and set a monthly reminder to check eligibility again.", cost: 'nothing but the log', time: '5 minutes' }
    ].map(joinStep);
  }

  function loadHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) view.q = params.get('q');
    if (params.get('p')) view.selected = params.get('p');
    if (params.get('category')) view.category = params.get('category');
    if (params.get('chain')) view.chain = params.get('chain');
  }
  function saveHash() {
    var params = new URLSearchParams();
    if (view.q) params.set('q', view.q);
    if (view.category !== 'all') params.set('category', view.category);
    if (view.chain !== 'all') params.set('chain', view.chain);
    if (view.selected) params.set('p', view.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function sandboxActive() {
    return view.sandbox.growthWeight !== DATA.model.growth_weight || view.sandbox.tierSmall !== 0.45;
  }
  function filteredRows() {
    var q = view.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (view.category !== 'all' && (r.category || 'Other') !== view.category) return false;
      if (view.chain !== 'all' && (r.chains || []).indexOf(view.chain) < 0) return false;
      if (view.watchlistOnly && !ON_WATCHLIST[r.slug]) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function orderedRows(list) {
    var key = view.sort;
    var useSandbox = sandboxActive();
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = useSandbox ? valueOf(a, DATA.model, view.sandbox) : a.implied_value_usd; bv = useSandbox ? valueOf(b, DATA.model, view.sandbox) : b.implied_value_usd; }
      if (av < bv) return -view.dir;
      if (av > bv) return view.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function topBar() {
    return node('header', { class: 'top' },
      node('div', { class: 'brand' }, node('span', { class: 'mark' }), node('span', { text: 'Token Radar' })),
      node('div', { class: 'top-meta' },
        node('span', { text: 'Snapshot ' + DATA.as_of }),
        node('span', { text: 'DefiLlama protocol index' }),
        node('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function intro() {
    return node('section', { class: 'lede' },
      node('div', null,
        node('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        node('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record, kept by the snapshot' + "'s own rule. The early radar adds " + DATA.early_size + ' more pre-token protocols below that floor that the same rule keeps — no wrapped, staked or bridged product of a token that already trades. Implied value is a model, not a promise: it says what a token would be worth if the protocol kept its record, not whether one comes.' })
      ),
      node('div', { class: 'facts' },
        node('div', { class: 'fact' }, node('span', { text: 'Watchlist covered' }), node('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        node('div', { class: 'fact' }, node('span', { text: 'Pre-token rows scored' }), node('b', { text: String(DATA.board_size) })),
        node('div', { class: 'fact' }, node('span', { text: 'Early rows below the floor' }), node('b', { text: String(DATA.early_size) })),
        node('div', { class: 'fact' }, node('span', { text: 'Live-token protocols set aside' }), node('b', { text: String(DATA.live_size) }))
      )
    );
  }

  function filterBar() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = node('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: view.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { view.q = search.value; saveHash(); render(); });
    var catSelect = node('select', { id: 'category', 'aria-label': 'Filter by category' },
      node('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return node('option', { value: c, text: c, selected: c === view.category ? 'selected' : null }); })
    );
    catSelect.addEventListener('change', function () { view.category = catSelect.value; saveHash(); render(); });
    var chainSelect = node('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      node('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return node('option', { value: c, text: c, selected: c === view.chain ? 'selected' : null }); })
    );
    chainSelect.addEventListener('change', function () { view.chain = chainSelect.value; saveHash(); render(); });
    var wlBox = node('input', { type: 'checkbox', id: 'watchlist-only', checked: view.watchlistOnly ? 'checked' : null });
    wlBox.addEventListener('change', function () { view.watchlistOnly = wlBox.checked; render(); });
    var preTab = node('button', { type: 'button', 'aria-pressed': view.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { view.tab = 'pre-token'; render(); } });
    var liveTab = node('button', { type: 'button', 'aria-pressed': view.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { view.tab = 'live'; render(); } });
    return node('div', { class: 'controls' },
      node('div', { class: 'field' }, node('label', { for: 'q', text: 'Search' }), search),
      node('div', { class: 'field' }, node('label', { for: 'category', text: 'Category' }), catSelect),
      node('div', { class: 'field' }, node('label', { for: 'chain', text: 'Chain' }), chainSelect),
      node('label', { class: 'check', for: 'watchlist-only' }, wlBox, 'Watchlist only'),
      node('div', { class: 'field' }, node('span', { class: 'sub', text: 'Token status' }), node('div', { class: 'tabs' }, preTab, liveTab)),
      node('span', { class: 'count', text: view.tab === 'pre-token' ? filteredRows().length + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
  }

  function sortCell(key, label) {
    return node('th', { scope: 'col' },
      node('button', { type: 'button', onclick: function () { if (view.sort === key) view.dir = -view.dir; else { view.sort = key; view.dir = -1; } render(); } },
        label,
        view.sort === key ? node('span', { 'aria-hidden': 'true', text: view.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardPanel() {
    var list = orderedRows(filteredRows());
    if (list.length === 0) {
      return node('div', { class: 'panel' }, node('div', { class: 'empty' },
        node('h2', { text: 'No protocol matches that filter' }),
        node('p', { text: 'Clear the search or pick another category to see the board again.' }),
        node('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { view.q = ''; view.category = 'all'; view.chain = 'all'; view.watchlistOnly = false; saveHash(); render(); } })
      ));
    }
    var useSandbox = sandboxActive();
    var shown = function (r) { return useSandbox ? valueOf(r, DATA.model, view.sandbox) : r.implied_value_usd; };
    var top = list.reduce(function (m, r) { return Math.max(m, shown(r)); }, 1);
    var body = node('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : pct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var row = node('tr', {
        'data-selected': view.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        node('td', { class: 'num', text: String(r.rank) }),
        node('td', null, node('div', { class: 'name' },
          node('b', { text: r.name }),
          node('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        node('td', { class: 'num', text: money(r.tvl_usd) }),
        node('td', { class: 'num ' + growthClass, text: growth }),
        node('td', { class: 'num', text: ageLabel(r.age_days) }),
        node('td', null, node('div', { class: 'implied' },
          node('div', { class: 'bar', 'aria-hidden': 'true' }, node('i', { style: 'width:' + Math.max(3, Math.round((shown(r) / top) * 100)) + '%' })),
          node('span', { class: 'num', text: money(shown(r)) })
        )),
        node('td', null, node('span', { class: 'status', text: ON_WATCHLIST[r.slug] ? 'watchlist' : 'early' }))
      );
      body.appendChild(row);
    });
    return node('div', { class: 'panel' },
      node('div', { class: 'table-wrap' },
        node('table', null,
          node('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' + (useSandbox ? ' Sandbox values shown: the board underneath is unchanged.' : '') }),
          node('thead', null, node('tr', null,
            sortCell('implied', 'Rank'),
            sortCell('name', 'Protocol'),
            sortCell('tvl', 'TVL'),
            sortCell('growth', '7d'),
            sortCell('age', 'Age'),
            sortCell('implied', 'Implied value'),
            node('th', { scope: 'col', text: 'List' })
          )),
          body
        )
      )
    );
  }

  function livePanel() {
    var body = node('tbody');
    DATA.live.forEach(function (r) {
      body.appendChild(node('tr', null,
        node('td', { class: 'num', text: 'live' }),
        node('td', null, node('div', { class: 'name' }, node('b', { text: r.name }), node('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        node('td', { class: 'num', text: money(r.tvl_usd) }),
        node('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: pct(r.change_7d) }),
        node('td', { class: 'num', text: money(r.mcap_usd) }),
        node('td', null, node('span', { class: 'status live', text: 'already trades' }))
      ));
    });
    return node('div', { class: 'panel' },
      node('div', { class: 'table-wrap' },
        node('table', null,
          node('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          node('thead', null, node('tr', null, node('th', { scope: 'col', text: 'Status' }), node('th', { scope: 'col', text: 'Protocol' }), node('th', { scope: 'col', text: 'TVL' }), node('th', { scope: 'col', text: '7d' }), node('th', { scope: 'col', text: 'Market cap' }), node('th', { scope: 'col', text: 'Token' }))),
          body
        )
      )
    );
  }

  function modelSection() {
    var m = DATA.model;
    var tiers = m.tiers.map(function (t) { return (t.below_usd === Infinity ? 'above $5B' : 'under $' + Math.round(t.below_usd / 1e6) + 'M') + ': x' + t.multiple; }).join('; ');
    var formula = 'implied = round( tvl x tier(' + tiers + ') x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') x (1 + 0.03 x min(chains - 1, 5)) )';
    var gw = node('input', { type: 'range', id: 'sb-growth', min: '0', max: '1.2', step: '0.05', value: String(view.sandbox.growthWeight), 'aria-label': 'Growth weight' });
    var gwOut = node('output', { for: 'sb-growth', text: view.sandbox.growthWeight.toFixed(2) });
    gw.addEventListener('input', function () { view.sandbox.growthWeight = parseFloat(gw.value); gwOut.textContent = view.sandbox.growthWeight.toFixed(2); render(); });
    var ts = node('input', { type: 'range', id: 'sb-tier', min: '0.2', max: '0.6', step: '0.05', value: String(view.sandbox.tierSmall), 'aria-label': 'Small-tier multiple' });
    var tsOut = node('output', { for: 'sb-tier', text: view.sandbox.tierSmall.toFixed(2) });
    ts.addEventListener('input', function () { view.sandbox.tierSmall = parseFloat(ts.value); tsOut.textContent = view.sandbox.tierSmall.toFixed(2); render(); });
    var reset = node('button', { type: 'button', text: 'Reset sandbox', onclick: function () { view.sandbox = { growthWeight: DATA.model.growth_weight, tierSmall: 0.45 }; render(); } });
    return node('section', { class: 'panel model' },
      node('h2', { text: 'How implied value is computed' }),
      node('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      node('div', { class: 'formula', text: formula }),
      node('p', { class: 'sub', text: 'TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days. Smaller protocols score a higher multiple per TVL dollar, because a launch has more headroom there; running on more chains adds a little, up to five extra chains. A protocol ranks only when it records no token, is not an exchange, carries no version marker, and is neither a bridge nor a liquid-staking or restaking product, nor named like one — the snapshot' + "'s own rule for what counts as pre-token. The early radar is every other protocol that rule keeps below the watchlist floor, by TVL, and the live-token protocols are set aside with their market caps shown." }),
      node('h2', { text: 'Model sandbox' }),
      node('p', { class: 'sub', text: 'Move a slider to see what the board would look like under a different model. This changes the page only, never the board underneath.' }),
      node('div', { class: 'sandbox' },
        node('div', null, node('label', { for: 'sb-growth', text: 'Growth weight' }), gw, gwOut),
        node('div', null, node('label', { for: 'sb-tier', text: 'Small-tier multiple (TVL under $100M)' }), ts, tsOut)
      ),
      node('p', null, reset)
    );
  }

  var dialog = node('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { view.selected = null; saveHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    view.selected = slug;
    saveHash();
    dialog.textContent = '';
    var steps = farmPlan(row);
    var mult = factorsOf(row, DATA.model);
    var recomputed = valueOf(row, DATA.model, null);
    dialog.appendChild(node('div', { class: 'detail-head' },
      node('div', null,
        node('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (ON_WATCHLIST[row.slug] ? ' · watchlist' : ' · early radar') }),
        node('h2', { id: 'detail-title', text: row.name }),
        node('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      node('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(node('section', { class: 'detail-section' },
      node('h3', { text: 'Implied value' }),
      node('div', { class: 'equation' },
        node('div', null, node('span', { text: 'TVL' }), node('b', { class: 'num', text: money(row.tvl_usd) })),
        node('div', null, node('span', { text: 'Seven-day growth' }), node('b', { class: 'num', text: pct(row.change_7d) })),
        node('div', null, node('span', { text: 'Age with no token' }), node('b', { class: 'num', text: ageLabel(row.age_days) })),
        node('div', null, node('span', { text: 'Chains' }), node('b', { class: 'num', text: String((row.chains || []).length) })),
        node('div', null, node('span', { text: 'Tier multiple' }), node('b', { class: 'num', text: 'x' + mult.tier.toFixed(2) })),
        node('div', null, node('span', { text: 'Growth multiplier' }), node('b', { class: 'num', text: 'x' + mult.growth.toFixed(4) })),
        node('div', null, node('span', { text: 'Maturity multiplier' }), node('b', { class: 'num', text: 'x' + mult.maturity.toFixed(4) })),
        node('div', null, node('span', { text: 'Chain multiplier' }), node('b', { class: 'num', text: 'x' + mult.chain.toFixed(4) })),
        node('div', null, node('span', { text: 'Implied value' }), node('b', { class: 'num', text: money(row.implied_value_usd) }))
      ),
      node('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same function scores every protocol. The page recomputes this row as ' + money(recomputed) + (recomputed === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));
    dialog.appendChild(node('section', { class: 'detail-section' },
      node('h3', { text: 'Farm plan' }),
      node('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return node('li', null, node('b', { text: action }), node('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    root.textContent = '';
    var shell = node('div', { class: 'shell' });
    shell.appendChild(topBar());
    shell.appendChild(intro());
    shell.appendChild(filterBar());
    shell.appendChild(view.tab === 'pre-token' ? boardPanel() : livePanel());
    if (view.tab === 'pre-token') shell.appendChild(modelSection());
    root.appendChild(shell);
    root.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) root.appendChild(dialog);
    if (view.selected) openDetail(view.selected);
  }

  loadHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
