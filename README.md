# OKX Position Manager

Firefox add-on for English OKX Trigger forms on linear USDT perpetual pages
(`/trade-swap/BASE-usdt-swap` on www.okx.com or okx.com, with optional locale prefix).
See [V1 requirements](REQUIREMENTS.md).

## Try it in demo trading

1. Download and unpack this branch. Open `about:debugging#/runtime/this-firefox` in Firefox, choose **Load Temporary Add-on**, and select `extension/manifest.json`. Reload OKX and allow site access if prompted. Temporary installs end when Firefox restarts.
2. For a manual test, select Off under Stop Loss from Clipboard. Choose Trigger, enable TP/SL and use absolute USDT prices and base-asset Amount. Enter the trigger and stop prices.
3. Changing either price by typing or dragging a chart line automatically resizes at the selected risk (initially 0.5%). Click any percentage to recalculate and refresh quantity limits. Verify direction, quantity and OKX's own order value. The extension never clicks a trading button.
4. Change the pair or leverage and check that the details clear. **The old amount may still be in OKX.** Recalculate and review before submitting. Also check an empty stop and a stop close enough to exceed available margin.

## Limits and privacy

Sizing uses available USDT and assumes execution at the trigger and stop prices. The selected risk percentage determines the budget. Quantity rounds down. Fees and slippage are excluded. Actual loss can exceed the budget and margin is only an estimate.

Any programmatic price change in the same active fields can also trigger resizing. Price edits reuse verified rules for up to 60 seconds. A cache miss or valid click requests [public instrument metadata](https://www.okx.com/docs-v5/en/#public-data-rest-api-get-instruments) from the current OKX origin without credentials. Only the instrument ID and type are sent. No keys, storage or private endpoints. The extension supports live-listed linear swaps with base-denominated contract value and multiplier 1. It checks minimum and lot size against native constraints. Demo-specific rules may differ.

Dashes mean there is no current result. Check the English field labels, unit, balance, prices and leverage. Missing or ambiguous controls, unavailable metadata and unsupported units prevent sizing. DOM selectors and native event handling need verification on the actual site. Reading back the input cannot prove OKX accepted the quantity internally.

## Development

No build step. Run `node test_math.cjs`. For the simulated form, install Python Playwright and run `python -m playwright install firefox`, then `ENGINE=firefox python test_panel.py`. The fixture intercepts all requests. Package unsigned source with `(cd extension && zip ../okx-position-manager.xpi *)`.

## Stop Loss from Clipboard (1.2)

Firefox requires clipboardRead permission at installation. Each page load starts in Auto, which reads the existing clipboard once the trigger is valid and infers Long below entry or Short above entry. Equal prices are ignored. Long and Short restrict the accepted side. Off pauses monitoring until you select another mode or reload. Changing the URL within the page turns monitoring off. This filter does not select the OKX order side. With a valid trigger in a focused tab, the extension reads the current clipboard and polls every half second. It accepts a single positive price within 5% of entry, including US thousands separators. It enables TP/SL, fills an empty absolute SL field or updates its own previous value, and requests resizing. It never submits. The same accepted price is skipped until another is applied or you reselect the mode.

Manual stop edits turn monitoring off. Select Off before copying unrelated numbers or changing trades. Monitoring pauses when unfocused and can use the current clipboard on return. A nearby number can be stale, private or unrelated. Accepted prices become visible to OKX. The extension does not log clipboard contents or save clipboard history. Verify side, stop and amount before submitting.

## Order details (1.3)

Stop Loss shows the projected loss at the stop using rounded quantity, before fees and slippage. The budget is used internally. Real leverage equals entry notional divided by available USDT, which may differ from total equity. Estimated Fee shows alternative entry-only costs using fixed maker (0.02%) and taker (0.05%) assumptions. Actual rates may differ. Fees do not affect sizing.

Text Amount fields use the exchange quantity increment. HTML step applies to number fields. Verify the fractional amount remains in OKX after leaving the field.
