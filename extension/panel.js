(() => {
  "use strict";
  const id = "position-manager-area";
  const names = ["Direction", "Stop Loss Distance", null /* internal risk budget */, "Position Amount",
    "Position Value", "Margin Required", "Margin Usage", "Real Leverage (available balance)", "Maker fee (USDT)",
    "Taker fee (USDT)", "Estimated stop loss"];
  let selected = 50;
  let root, panel, buttons, values, high, invalid, message, current, cached;
  let copiedStop, clipboardBusy = false;
  const edits = new WeakMap();

  function visible(node) {
    return node.getClientRects().length && !node.closest('[hidden],[inert],[aria-hidden="true"]') &&
      node.checkVisibility({opacityProperty: true, visibilityProperty: true});
  }

  function only(nodes) {
    if (nodes.length !== 1) throw Error("Missing or ambiguous field");
    return nodes[0];
  }

  function instrument() {
    return location.pathname.match(/\/trade-swap\/([a-z0-9]+)-usdt-swap\/?$/i)?.[1].toUpperCase();
  }

  function active() {
    if (!instrument()) return;
    const forms = Array.from(document.querySelectorAll(".place-order-inner-common")).filter(visible);
    if (forms.length === 1) return forms[0];
  }

  function read() {
    if (active() !== root || panel.parentElement !== root) throw Error("Inactive form");
    const all = selector => Array.from(root.querySelectorAll(selector)).filter(visible);
    const trigger = only(all('input[aria-label="triggerPrice"]'));
    const copied = copiedStop?.url === location.href && copiedStop.form === root ? copiedStop : null;
    const loss = copied ? null : only(all('input[aria-label="Stop loss"]'));
    const size = only(all('.size-input input[name="size"]'));
    for (const el of [trigger, loss, size].filter(Boolean)) {
      if (el.matches(":disabled") || el.readOnly || el.closest('[aria-disabled="true"]'))
        throw Error("Inactive input");
    }
    const base = instrument();
    const formText = root.innerText;
    only([...formText.matchAll(/\bTrigger\s+price\s*\(USDT\)/gi)]);
    if (loss) only([...formText.matchAll(/\bSL\s+price\s*\(USDT\)/gi)]);
    const labels = [...size.closest(".size-input").innerText.matchAll(/\bAmount\s*\(\s*([^()]+?)\s*\)/gi)];
    if (only(labels)[1] !== base) throw Error("Unsupported amount unit");
    const row = only(all('[data-testid="max-asset"]'));
    const spans = all('[data-testid="max-asset"] span[class*="index_value__"]');
    const text = spans.length ? only(spans).innerText.trim() :
      row.innerText.trim().replace(/^Available\s*/, "");
    const raw = text.match(/^([\d,.]+)\s+USDT$/)?.[1];
    const lev = only(all(".order-settings-box button")
      .filter(el => /^\d+(?:\.\d+)?x$/i.test(el.innerText.trim())));
    const {positive, decimal} = sizing;
    const entry = positive(trigger.value), stop = copied?.price ?? positive(loss.value);
    if (copied && (stop > entry ? stop - entry : entry - stop) * 20n > entry) throw Error("Stop outside range");
    if (entry === stop) throw Error("Equal prices");
    return {base, url: location.href, trigger, loss, size, row, lev, entry, stop,
      balance: positive(raw), leverage: positive(lev.innerText.trim().slice(0,-1)),
      // HTML step does not constrain text inputs, even with inputmode="decimal".
      step: size.type === "text" ? null : size.step && size.step !== "any" ? positive(size.step) :
        (size.type === "number" && !size.step ? positive("1") : null),
      min: size.min ? decimal(size.min) : 0n,
      // OKX uses the literal Infinity for an unbounded text input.
      max: !size.max || (size.type === "text" && size.max === "Infinity")
        ? null : positive(size.max),
      amount: size.value};
  }

  function add(parent, tag, cls, text = "") {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = text;
    parent.append(el);
    return el;
  }

  function reset(note = "") {
    current = null;
    values.forEach(el => { el.textContent = "--"; el.className = ""; });
    invalid.hidden = true;
    message.textContent = note;
  }

  function select(bps) {
    selected = bps;
    buttons.forEach((button, risk) => button.setAttribute("aria-pressed", risk === bps));
    high.hidden = bps !== 200;
  }

  function mount() {
    panel = add(root, "section", "");
    panel.id = id;
    panel.setAttribute("aria-label", "Position Manager");
    high = add(add(panel, "div", "heading", "Risk Per Trade"), "span", "warn", "High Risk");
    const group = add(panel, "div", "options");
    buttons = new Map();
    for (const bps of [25,50,100,200]) {
      const button = add(group, "button", "", bps / 100 + "%");
      button.type = "button";
      buttons.set(bps, button);
      button.addEventListener("click", event => {
        event.stopPropagation();
        if (event.isTrusted) apply(bps);
      });
    }
    const details = add(panel, "div", "");
    details.setAttribute("aria-live", "polite");
    invalid = add(add(details, "div", "heading", "Order Details"), "span", "warn", "Invalid Order");
    details.className = "summary";
    values = [];
    function metric(parent, i) {
      const el = add(parent, "span", "");
      el.dataset.metric = String(i);
      el.setAttribute("aria-label", names[i]);
      values[i] = el;
    }
    const position = add(details, "div", "position");
    add(position, "span", "", "Position");
    metric(position, 3);
    const cards = add(details, "div", "cards");
    function card(title, cls) {
      const el = add(cards, "div", "card " + cls);
      add(el, "div", "caption", title);
      return el;
    }
    const stop = card("Stop Loss", "stop");
    metric(stop, 10);
    metric(stop, 1);
    const margin = card("Margin Required", "margin");
    metric(margin, 5);
    const usage = add(margin, "div", "usage");
    metric(usage, 6);
    add(usage, "span", "", " · ");
    metric(usage, 7);
    const fee = card("Estimated Fee · USDT", "fee");
    add(fee.firstElementChild, "span", "badge", "M / T");
    const pair = add(fee, "div", "pair");
    metric(pair, 8);
    add(pair, "span", "", " / ");
    metric(pair, 9);
    add(fee, "div", "muted", "Entry · Maker 0.02% / Taker 0.05%");
    const line = add(details, "div", "detail");
    add(line, "span", "label", names[4]);
    metric(line, 4);
    add(details, "div", "basis", "Margin % and real leverage × use available USDT.");
    message = add(details, "div", "note");
    reset();
    select(selected);
  }

  function unchanged(snapshot) {
    if (current !== snapshot) return false;
    try {
      const latest = read();
      if (Object.keys(latest).every(key => latest[key] === snapshot[key])) return true;
    } catch {}
    reset();
    return false;
  }

  async function fetchRules(p) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const url = location.origin + "/api/v5/public/instruments?instType=SWAP&instId=" +
        p.base + "-USDT-SWAP";
      const response = await fetch(url, {credentials:"omit", redirect:"error",
        cache:"no-store", referrerPolicy:"no-referrer", signal:controller.signal});
      const body = await response.json();
      if (!response.ok || body.code !== "0" || !Array.isArray(body.data)) throw Error();
      return sizing.rules(only(body.data), p.base);
    } finally {
      clearTimeout(timer);
    }
  }

  // Share an in-flight lookup across keystrokes. Explicit clicks refresh rules.
  function getRules(p, refresh) {
    if (!cached || cached.url !== p.url || refresh || performance.now() >= cached.expires) {
      const lookup = {url:p.url, expires:performance.now() + 60000};
      cached = lookup;
      lookup.promise = fetchRules(p).catch(error => {
        if (cached === lookup) cached = null;
        throw error;
      });
    }
    return cached.promise;
  }

  async function apply(bps, refresh = true) {
    watched = priceSnapshot();
    select(bps);
    reset();
    let p;
    try { current = p = read(); } catch { return; }
    let result;
    message.textContent = "Checking quantity limits…";
    try {
      const rules = await getRules(p, refresh);
      if (!unchanged(p)) return;
      try { result = sizing.calculate(p, rules, bps); }
      catch { message.textContent = "Quantity outside supported limits"; return; }
    } catch {
      if (unchanged(p)) message.textContent = "Unable to verify quantity limits";
      return;
    }

    if (!result.invalid) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(p.size, result.amount);
      p.amount = result.amount;
      for (const type of ["input","change"]) {
        p.size.dispatchEvent(new Event(type, {bubbles:true}));
        try {
          if (!p.size.validity.valid || sizing.decimal(p.size.value) !== sizing.decimal(result.amount)) throw Error();
          p.amount = p.size.value;
        } catch { reset("Check the OKX amount"); return; }
        if (!unchanged(p)) return;
      }
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (!unchanged(p)) return;
    }
    values.forEach((el,i) => { el.textContent = (i === 5 || i === 10) ? result.rows[i].replace(" USDT", "") : result.rows[i]; });
    values[3].className = result.long ? "long" : "short";
    invalid.hidden = !result.invalid;
    message.textContent = [result.invalid ? "Insufficient available balance." : "", result.rounding].filter(Boolean).join(" ");
    if (result.invalid) values[5].className = values[6].className = values[7].className = "warn";
  }

  // Chart drags can change .value without an event or DOM mutation.
  let watched;
  function priceSnapshot() {
    if (!root) return;
    const triggers = [...root.querySelectorAll('input[aria-label="triggerPrice"]')].filter(visible);
    const losses = [...root.querySelectorAll('input[aria-label="Stop loss"]')].filter(visible);
    if (triggers.length !== 1) return;
    const trigger = triggers[0], loss = losses.length === 1 ? losses[0] : null;
    return {url:location.href, trigger, loss, entry:trigger.value, stop:loss?.value};
  }

  function samePrice(a, b) {
    if (a === b) return true;
    try { return sizing.decimal(a) === sizing.decimal(b); }
    catch { return false; }
  }

  function checkPrices() {
    const old = watched;
    watched = priceSnapshot();
    if (!old || !watched || old.url !== watched.url ||
        old.trigger !== watched.trigger || old.loss !== watched.loss) return;
    if (!samePrice(old.entry, watched.entry) || !samePrice(old.stop, watched.stop)) {
      edits.set(watched.trigger, watched.entry);
      if (watched.loss) edits.set(watched.loss, watched.stop);
      apply(selected, false);
    }
  }

  function sync() {
    const next = active();
    if (root !== next || (panel && panel.parentElement !== next)) {
      if (panel) { reset(); panel.remove(); }
      copiedStop = null;
      cached = null;
      watched = null;
      panel = null;
      root = next;
      if (root) mount();
    }
    document.querySelectorAll("#" + id).forEach(el => { if (el !== panel) el.remove(); });
    if (panel && root.lastElementChild !== panel) root.append(panel);
    checkPrices();
    if (current) unchanged(current);
  }

  for (const type of ["input","change"]) {
    document.addEventListener(type, event => {
      const field = event.target;
      if (!root?.contains(field)) return;
      // TP is independent of sizing. Leave price tracking and pending calculations intact.
      if (field.matches('input[aria-label="Take profit" i]')) return;
      if (event.isTrusted && visible(field) &&
          field.matches('input[aria-label="triggerPrice"],input[aria-label="Stop loss"]')) {
        // A blur change often repeats the last input. Don't overwrite a manual amount.
        const last = edits.get(field);
        if (type === "change" && last === field.value) return;
        edits.set(field, field.value);
        if (event.isComposing) { watched = priceSnapshot(); reset(); return; }
        apply(selected, false);
      } else if (event.isTrusted) {
        watched = priceSnapshot();
        if (current) reset();
      } else if (current && field !== current.size) unchanged(current);
    }, true);
  }
  // Coalesce DOM churn. Poll for silent property changes and SPA navigation.
  let scheduled = false;
  new MutationObserver(records => {
    if (scheduled || !instrument() || !records.some(r =>
      !panel?.contains(r.target) && (!root?.isConnected || root.contains(r.target)))) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; sync(); });
  }).observe(document.body, {childList:true, subtree:true, characterData:true});
  // Cheap fast path: only read two input properties until a value changes.
  setInterval(() => {
    if (watched && !document.hidden &&
        (watched.entry !== watched.trigger.value || watched.stop !== watched.loss?.value)) sync();
  }, 50);
  async function pollClipboard() {
    if (clipboardBusy || !root || document.hidden || !document.hasFocus() || active() !== root) return;
    const before = priceSnapshot();
    if (!before || before.trigger.disabled || before.trigger.readOnly) return;
    let entry;
    try { entry = sizing.positive(before.entry); } catch { return; }
    const form = root;
    function stillActive() {
      const now = priceSnapshot();
      return form === root && active() === form && before.url === location.href &&
        now?.trigger === before.trigger && now.entry === before.entry && !document.hidden && document.hasFocus();
    }
    clipboardBusy = true;
    try {
      const raw = await navigator.clipboard.readText();
      if (!stillActive()) return;
      let price;
      try { price = sizing.positive(raw); } catch { return; }
      const distance = price > entry ? price - entry : entry - price;
      if (distance * 20n > entry || (copiedStop?.price === price && copiedStop.url === before.url)) return;
      copiedStop = {form, url:before.url, price};
      apply(selected, false);
    } catch {
      if (stillActive()) {
        copiedStop = null;
        if (!before.loss?.value) reset("Clipboard unavailable. Check Firefox permissions.");
      }
    } finally { clipboardBusy = false; }
  }
  setInterval(pollClipboard, 500);
  setInterval(() => { if (instrument() || panel) sync(); }, 400);
  sync();
})();
