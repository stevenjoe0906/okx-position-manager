(() => {
  "use strict";
  const id = "position-manager-area";
  const names = ["Direction", "Stop Loss Distance", null /* internal risk budget */, "Position Amount",
    "Position Value", "Margin Required", "Margin Usage", "Real Leverage (available balance)", "Maker fee (USDT)",
    "Taker fee (USDT)", "Estimated stop loss"];
  let selected = 50;
  let root, panel, buttons, values, high, invalid, message, current, cached;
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
    const loss = only(all('input[aria-label="Stop loss"]'));
    const size = only(all('.size-input input[name="size"]'));
    for (const el of [trigger, loss, size]) {
      if (el.matches(":disabled") || el.readOnly || el.closest('[aria-disabled="true"]'))
        throw Error("Inactive input");
    }
    const base = instrument();
    const formText = root.innerText;
    for (const pattern of [/\bTrigger\s+price\s*\(USDT\)/gi, /\bSL\s+price\s*\(USDT\)/gi]) {
      only([...formText.matchAll(pattern)]);
    }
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
    const entry = positive(trigger.value), stop = positive(loss.value);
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

  let clipboardMode = "Auto", clipboardURL;
  function clipboardControl(form, host) {
    add(host, "div", "heading", "Stop Loss from Clipboard");
    const controls = add(host, "div", "options");
    const note = add(host, "div", "clipboard-status");
    const say = text => { if (note.textContent !== text) note.textContent = text; };
    let session, owned, timer;
    function choose(side) {
      clearTimeout(timer);
      clipboardMode = side;
      clipboardURL = location.href;
      session = side === "Off" ? null : {side, url: location.href};
      for (const button of controls.children)
        button.setAttribute("aria-pressed", String(button.textContent === side));
      say(session ? "Watching clipboard for " + side : "Off · clipboard monitoring paused.");
      if (session) poll(session);
    }
    for (const side of ["Off", "Auto", "Long", "Short"]) {
      const button = add(controls, "button", "", side);
      button.type = "button";
      button.dataset.mode = side;
      button.onclick = event => {
        event.stopPropagation();
        if (event.isTrusted) choose(side);
      };
    }
    choose(clipboardURL && clipboardURL !== location.href ? "Off" : clipboardMode);
    function manual(event) {
      if (panel !== host) {
        form.removeEventListener("input", manual, true);
        form.removeEventListener("click", manual, true);
        return;
      }
      if (!event.isTrusted) return;
      if ((event.type === "input" && event.target.matches('input[aria-label="Stop loss"]')) ||
          (event.type === "click" && event.target.matches('input[type="checkbox"]') &&
           !event.target.checked && event.target === session?.box)) {
        owned = null;
        choose("Off");
      }
    }
    form.addEventListener("input", manual, true);
    form.addEventListener("click", manual, true);

    const enabled = el => el && !el.matches(":disabled") && !el.readOnly &&
      !el.closest('[aria-disabled="true"]');
    function findOne(selector, name, filter = visible) {
      const nodes = [...form.querySelectorAll(selector)].filter(filter);
      if (nodes.length === 1) return nodes[0];
      say(name + " · visible matches: " + nodes.length + " (expected 1).");
    }
    function context(s) {
      if (session !== s || panel !== host || location.href !== s.url) return;
      if (document.hidden || !document.hasFocus()) return say("Paused · focus the OKX tab.");
      if (active() !== form || !visible(host)) return say("Paused · inactive order form.");
      const trigger = findOne('input[aria-label="triggerPrice"]', "Trigger input");
      if (!trigger) return;
      if (!enabled(trigger)) return say("Trigger input disabled or read-only.");
      if (!/\bTrigger\s+price\s*\(USDT\)/i.test(form.innerText))
        return say("Trigger price (USDT) label missing.");
      let entry;
      try { entry = sizing.positive(trigger.value); }
      catch { return say("Enter a positive trigger price."); }
      const label = findOne("label", "TP/SL label", el =>
        visible(el) && /^TP\s*\/\s*SL$/i.test(el.innerText.trim()));
      if (!label) return;
      const box = label.control;
      if (!box || box.type !== "checkbox" || !form.contains(box))
        return say("TP/SL label has no linked checkbox in this form.");
      if (!enabled(box)) return say("TP/SL checkbox disabled.");
      s.box = box;
      return {trigger, box, entry};
    }

    async function poll(s) {
      if (session !== s || panel !== host) return;
      if (location.href !== s.url) { owned = null; choose("Off"); return; }
      try {
        const before = context(s);
        if (!before) return;
        if (!navigator.clipboard?.readText) {
          choose("Off");
          return say("Off · clipboard API unavailable.");
        }
        let raw;
        try { raw = await navigator.clipboard.readText(); }
        catch (error) {
          if (session === s && document.hasFocus()) {
            choose("Off");
            say(error.name === "NotAllowedError" ? "Off · clipboard access denied." : "Off · clipboard read failed.");
          }
          return;
        }
        const now = context(s);
        if (!now || now.trigger !== before.trigger || now.box !== before.box ||
            now.entry !== before.entry) return;
        let price;
        try { price = sizing.positive(raw); }
        catch { say("Clipboard read · expected one positive number."); return; }
        const direction = s.side === "Auto" ? (price < now.entry ? "Long" : "Short") : s.side;
        const distance = direction === "Long" ? now.entry - price : price - now.entry;
        if (distance <= 0n || distance * 20n > now.entry) {
          say("Ignored · " + (distance === 0n ? "equal to entry." : distance < 0n ? "wrong side." : "over 5% away."));
          return;
        }
        if (s.used === price) {
          let retained = false;
          try {
            retained = now.box.checked && owned?.price === price && visible(owned.field) &&
              form.contains(owned.field) && sizing.positive(owned.field.value) === price;
          } catch { /* Cleared or reformatted by OKX. */ }
          say(retained ? "" :
            "SL not retained · check OKX, then reselect mode.");
          return;
        }
        if (!now.box.checked) {
          if (s.opening !== price) {
            s.opening = price;
            now.box.click();
            say("Opening TP/SL…");
          } else say("TP/SL stayed unchecked · try checking it manually.");
          return; // Re-read after OKX mounts the fields.
        }
        s.opening = null;
        const loss = findOne('input[aria-label="Stop loss"]', "SL input");
        if (!loss) return;
        if (!enabled(loss)) return say("SL input disabled or read-only.");
        if (document.activeElement === loss) return say("Paused · click outside the SL field.");
        if (!/\bSL\s+price\s*\(USDT\)/i.test(form.innerText))
          return say("SL price (USDT) label missing · check units.");
        if (loss.value && (owned?.field !== loss || owned.url !== s.url ||
            sizing.positive(loss.value) !== owned.price)) {
          say("Existing SL protected.");
          return;
        }
        s.used = price;
        const value = raw.trim().replaceAll(",", "");
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(loss, value);
        loss.dispatchEvent(new Event("input", {bubbles:true}));
        loss.dispatchEvent(new Event("change", {bubbles:true}));
        if (sizing.positive(loss.value) !== price) throw Error();
        owned = {field:loss, price, url:s.url};
        say("");
        apply(selected, false);
      } catch {
        if (session === s) say("Check Trigger and SL price fields.");
      } finally {
        if (session === s && panel === host) timer = setTimeout(() => poll(s), 500);
      }
    }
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
    clipboardControl(root, panel);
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
    const fields = ["triggerPrice", "Stop loss"].map(label =>
      Array.from(root.querySelectorAll('input[aria-label="' + label + '"]')).filter(visible));
    if (fields.some(list => list.length !== 1)) return;
    const [[trigger], [loss]] = fields;
    return {url:location.href, trigger, loss, entry:trigger.value, stop:loss.value};
  }

  function samePrice(a, b) {
    if (a === b) return true;
    try { return sizing.decimal(a) === sizing.decimal(b); }
    catch { return false; }
  }

  function checkPrices() {
    const old = watched;
    watched = priceSnapshot();
    if (panel) {
      let direction = "";
      try {
        if (watched && !watched.trigger.disabled && !watched.loss.disabled) {
          const entry = sizing.positive(watched.entry), stop = sizing.positive(watched.stop);
          direction = entry > stop ? "Long" : entry < stop ? "Short" : "";
        }
      } catch { /* Missing or incomplete price. */ }
      if (panel.dataset.direction !== direction) {
        panel.dataset.direction = direction;
        panel.querySelector('[data-mode="Auto"]').setAttribute("aria-description", direction);
      }
    }
    if (!old || !watched || old.url !== watched.url ||
        old.trigger !== watched.trigger || old.loss !== watched.loss) return;
    if (!samePrice(old.entry, watched.entry) || !samePrice(old.stop, watched.stop)) {
      edits.set(watched.trigger, watched.entry);
      edits.set(watched.loss, watched.stop);
      apply(selected, false);
    }
  }

  function sync() {
    const next = active();
    if (root !== next || (panel && panel.parentElement !== next)) {
      if (panel) { reset(); panel.remove(); }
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
        (watched.entry !== watched.trigger.value || watched.stop !== watched.loss.value)) sync();
  }, 50);
  setInterval(() => { if (instrument() || panel) sync(); }, 400);
  sync();
})();
