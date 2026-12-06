// Fixed-point integers. Reject unsupported precision instead of truncating.
const sizing = (() => {
  const scale = 10n ** 18n;

  function decimal(raw) {
    if (typeof raw !== "string" || raw.length > 64 ||
        !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,18})?$/.test(raw.trim())) {
      throw Error("Invalid decimal");
    }
    const [whole, fraction = ""] = raw.trim().replaceAll(",", "").split(".");
    return BigInt(whole + fraction.padEnd(18, "0"));
  }

  function positive(raw) {
    const n = decimal(raw);
    if (!n) throw Error("Expected positive number");
    return n;
  }

  function exact(n, places = 0) {
    const fraction = (n % scale).toString().padStart(18, "0")
      .replace(/0+$/, "").padEnd(places, "0");
    return String(n / scale) + (fraction ? "." + fraction : "");
  }

  function display(n, d) {
    const cents = (200n * n + d) / (2n * d);
    if (!cents && n) return "<0.01";
    return (cents / 100n).toLocaleString("en-US") + "." +
      String(cents % 100n).padStart(2, "0");
  }

  function rules(info, base) {
    if (info.instId !== base + "-USDT-SWAP" || info.instType !== "SWAP" ||
        info.ctType !== "linear" || info.settleCcy !== "USDT" ||
        info.ctValCcy !== base || info.state !== "live" ||
        positive(info.ctMult) !== scale) throw Error("Unsupported instrument");
    const contract = positive(info.ctVal);
    function convert(raw) {
      const product = positive(raw) * contract;
      if (product % scale) throw Error("Unsupported precision");
      return product / scale;
    }
    return {lot: convert(info.lotSz), minimum: convert(info.minSz)};
  }

  function calculate(p, {lot, minimum}, bps) {
    const {entry, stop, balance, leverage, base, step, min, max} = p;
    const long = entry > stop;
    const distance = long ? entry - stop : stop - entry;
    // Intersect the exchange and native quantity grids.
    function gcd(a, b) { return b ? gcd(b, a % b) : a; }
    if (step && min % step) throw Error("Unsupported quantity offset");
    const grid = step ? lot / gcd(lot, step) * step : lot;
    const budget = balance * BigInt(bps);
    const quantity = budget * scale / (10000n * distance * grid) * grid;
    if (quantity < minimum || quantity < min) throw Error("Below minimum quantity");
    const value = quantity * entry;
    const limit = balance * leverage;
    const invalid = value > limit;
    if (!invalid && max !== null && quantity > max) throw Error("Above maximum quantity");
    const amount = exact(quantity);
    const money = (n, d) => display(n, d) + " USDT";
    // Surface material rounding gaps without changing the sizing constraints.
    const target = budget * scale;
    const used = quantity * distance * 10000n;
    const rounding = used * 100n <= target * 95n ?
      "Risk used " + display(used * 100n, target) + "%. Quantity step " + exact(grid) +
      " " + base + " (exchange " + exact(lot) + ", form " + (step ? exact(step) : "none") +
      "). Next size " + exact(quantity + grid) + " would risk " +
      money((quantity + grid) * distance, scale * scale) + "." : "";
    return {invalid, long, amount, rounding, rows: [
      long ? "Long" : "Short",
      display(distance * 100n, entry) + "% · " + exact(distance, 2),
      money(budget, scale * 10000n),
      amount + " " + base,
      money(value, scale * scale),
      money(value, scale * leverage),
      display(value * 100n, limit) + "%",
      display(value, balance * scale) + "x",
      "-" + display(value * 2n, scale * scale * 10000n),
      "-" + display(value * 5n, scale * scale * 10000n),
      "-" + money(quantity * distance, scale * scale)
    ]};
  }
  return {decimal, positive, rules, calculate};
})();
