"""Run with Python Playwright. All browser requests are intercepted."""
import os
from playwright.sync_api import sync_playwright, expect

html = """
<body style="font:12px Arial;margin:12px;width:289px">
<form class="place-order-inner-common">
<div class="order-settings-box"><button>3x</button></div>
Trigger price(USDT)<input aria-label="triggerPrice" value="47.39">
<br>TP price (USDT)<input type="text" inputmode="decimal" aria-label="Take profit" step="0.01">
<br>SL price (USDT)<input aria-label="Stop loss" value="46.89">
<div data-testid="max-asset">Available <span class="index_value__abc">10,000 USDT</span></div>
<div class="size-input"><label><div role="combobox"><span>Amount (SOXS)</span></div></label>
<label for="qty"> Amount</label>
<input type="hidden" readonly>
<input id="qty" type="text" inputmode="decimal" name="size" step="1" min="0" max="Infinity"></div>
</form>
<script>
window.events = [];
for (const type of ['input','change','submit']) document.addEventListener(type,e=>{
  if (e.target.name === 'size' || type==='submit') events.push(type);
  if (type==='submit') e.preventDefault();
});
</script>
"""
info = dict(instId="SOXS-USDT-SWAP", instType="SWAP", ctType="linear",
            settleCcy="USDT", state="live", ctValCcy="SOXS", ctMult="1",
            ctVal="1", lotSz="1", minSz="1")

with sync_playwright() as pw:
    engine = getattr(pw, os.getenv("ENGINE", "chromium"))
    browser = engine.launch(executable_path=os.getenv("BROWSER"))
    page = browser.new_page()
    page.route("**/*", lambda r: r.fulfill(body=html, content_type="text/html"))
    page.route("**/api/**", lambda r: r.fulfill(json={"code":"0","data":[info]}))
    page.goto("https://www.okx.com/trade-swap/soxs-usdt-swap")
    page.add_style_tag(path="extension/panel.css")
    for name in ["math","panel"]:
        page.add_script_tag(path=f"extension/{name}.js")
    panel = page.locator("#position-manager-area")
    rows = panel.locator("[data-metric]")
    size = page.locator("[name=size]")
    stop = page.get_by_label("Stop loss", exact=True)

    def click(risk="0.5%"):
        panel.get_by_role("button", name=risk, exact=True).click()

    def blank():
        expect(rows).to_have_text(["--"] * 9)

    blank()
    held = []
    def hold(route):
        held.append(route)
    page.route("**/api/**", hold)
    entry = page.get_by_label("triggerPrice")
    with page.expect_request("**/api/**"):
        entry.fill("47.89")
    entry.fill("48.89")
    expect(size).to_have_value("")
    assert len(held) == 1
    held[0].fulfill(json={"code":"0","data":[info]})
    expect(rows.first).to_have_text("25 SOXS")
    assert page.evaluate("events") == ["input","change"]
    page.unroute("**/api/**", hold)
    entry.fill("47.39")
    expect(size).to_have_value("100")
    # Chart updates may set only the property or emit an untrusted event.
    entry.evaluate("el=>{el.value='48.89';el.value='47.89'}")
    expect(size).to_have_value("50")
    stop.evaluate("el=>{el.value='45.89';el.dispatchEvent(new Event('input',{bubbles:true}))}")
    expect(size).to_have_value("25")
    size.fill("17")
    size.blur()
    entry.evaluate("el=>el.value='47.890'")
    page.wait_for_timeout(500)
    expect(size).to_have_value("17")
    blank()
    stop.evaluate("el=>el.value=''")
    page.wait_for_timeout(100)
    expect(size).to_have_value("17")
    page.evaluate("""() => {
      document.querySelector('[aria-label="triggerPrice"]').value='47.39';
      document.querySelector('[aria-label="Stop loss"]').value='46.89';
    }""")
    expect(rows.first).to_have_text("100 SOXS")
    page.evaluate("events.length=0")
    for risk, qty in [("0.25%","50"),("1%","200"),("2%","400"),("0.5%","100"),("0.5%","100")]:
        click(risk)
        expect(rows.first).to_have_text(qty+" SOXS")
        expect(size).to_have_value(qty)
        assert panel.get_by_text("High Risk").is_visible() == (risk=="2%")
    expect(rows).to_have_text(["100 SOXS","-50.00","1.06% · 0.50",
                               "1,579.67","15.80%","0.47x","-0.95","-2.37",
                               "4,739.00 USDT"])
    details = rows.all_text_contents()
    tp = page.get_by_label("Take profit", exact=True)
    tp.press_sequentially("48.25")
    expect(rows).to_have_text(details)
    tp.press("Tab")
    expect(rows).to_have_text(details)
    for price in ("49.18", ""):
        tp.fill(price)
        tp.press("Tab")
        expect(rows).to_have_text(details)
        expect(size).to_have_value("100")
    assert page.evaluate("events") == ["input","change"] * 5
    expect(panel.get_by_text("Stop Loss from Clipboard", exact=True)).to_have_count(0)
    expect(panel.locator(".position")).not_to_contain_text("Long")
    expect(panel.get_by_text("Risk Amount")).to_have_count(0)
    assert panel.evaluate("p => [...p.querySelectorAll('.card')].every(c => c.scrollWidth <= c.clientWidth)")
    for container in (panel, panel.locator(".summary")):
        expect(container).to_have_css("padding", "0px")
        expect(container).to_have_css("background-color", "rgb(255, 255, 255)")
        expect(container).to_have_css("border-radius", "0px")
    if os.getenv("SCREENSHOT"):
        panel.screenshot(path=os.environ["SCREENSHOT"])
    stop.fill("47.89")
    expect(rows.first).to_have_class("short")
    stop.fill("47.34")
    expect(panel.get_by_text("Invalid Order")).to_be_visible()
    expect(rows.nth(3)).to_have_text("15,796.67")
    for raw in ["","47.39","0","-2","1,23","Infinity"]:
        stop.fill(raw)
        blank()
    stop.fill("46.89")
    expect(rows.first).to_have_class("long")
    for selector,bad in [("[role=combobox] span","Amount (USDT)"),(".index_value__abc","100 BTC"),
                          (".order-settings-box button","0x")]:
        el = page.locator(selector)
        old = el.inner_text()
        el.evaluate("(el,t)=>el.textContent=t",bad)
        click()
        blank()
        el.evaluate("(el,t)=>el.textContent=t",old)
    size.evaluate("el=>el.max='99'")
    click()
    expect(panel.locator(".note")).to_contain_text("outside")
    blank()
    size.evaluate("el=>el.max='NaN'")
    click()
    blank()
    size.evaluate("el=>el.max='Infinity'")
    info["minSz"]="101"
    click()
    expect(panel.locator(".note")).to_contain_text("outside")
    blank()
    info.update(minSz="1",lotSz="0")
    click()
    expect(panel.locator(".note")).to_contain_text("Unable")
    expect(size).to_have_value("100")
    assert page.evaluate("events.length") == 14
    info.update(ctVal="0.03",lotSz="1")
    size.evaluate("el=>{el.type='number';el.removeAttribute('max')}")
    click()
    expect(rows.first).to_have_text("99 SOXS")
    size.evaluate("el=>el.type='text'")
    click()
    expect(rows.first).to_have_text("99.99 SOXS")
    page.evaluate("history.pushState({}, '', '/trade-swap/btc-usdt-swap')")
    blank()
    click()
    blank()
    page.evaluate("document.body.append(document.forms[0].cloneNode(true))")
    expect(panel).to_have_count(0)
    page.evaluate("document.forms[0].hidden=true")
    expect(panel).to_have_count(1)
    assert panel.evaluate("el=>el===document.forms[1].lastElementChild")
    assert "submit" not in page.evaluate("events")
    page.goto("https://www.okx.com/trade-swap/soxs-usdt-swap")
    info.update(ctVal="1")
    page.evaluate("""() => {
      document.querySelector('[aria-label="Stop loss"]').remove();
      document.forms[0].insertAdjacentHTML('beforeend','<label><input id="tpsl" type="checkbox">TP/SL</label>');
      window.copied = '46.89';
      Object.defineProperty(navigator, 'clipboard', {value:{readText:async()=>window.copied}});
    }""")
    for name in ["math","panel"]:
        page.add_script_tag(path=f"extension/{name}.js")
    expect(size).to_have_value("100")
    page.evaluate("window.copied='48.39'")
    expect(size).to_have_value("50")
    expect(rows.first).to_have_class("short")
    page.evaluate("window.copied='42.39'")
    expect(size).to_have_value("10")
    expect(rows.first).to_have_class("long")
    page.evaluate("window.copied='57.39'")
    expect(size).to_have_value("5")
    expect(rows.first).to_have_class("short")
    expect(page.locator("#tpsl")).not_to_be_checked()
    expect(stop).to_have_count(0)
    browser.close()
print("Panel checks passed")
