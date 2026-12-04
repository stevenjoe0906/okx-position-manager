# OKX Position Manager — V1 Requirements

## 1. Objective

Build a Firefox extension that calculates risk-based position size and fills the native OKX order amount input. Use the existing [TradingView Position Manager](https://github.com/stevenjoe0906/position-manager) as a reference, but keep V1 focused on position sizing.

## 2. UI integration

- Inject HTML directly into the OKX trading page using a content script; no external floating window.
- Append the Position Manager Area (PMA), with ID `position-manager-area`, as the last child of the active `.place-order-inner-common` container.
- Match the native OKX interface and preserve existing functionality.
- Restore the PMA after dynamic page rendering or instrument changes, without creating duplicates. A MutationObserver is the proposed implementation.
- Display only **Risk Per Trade** and **Order Details**. Do not separately display equity, available balance, leverage, entry price, or stop loss price.
- Order Details is always visible; no collapse control.

### Risk Per Trade

Options: **0.25%, 0.5%, 1%, 2%**. Proposed default: 0.5%. Highlight the selected option and show High Risk in warning color `#db5c66` when 2% is selected.

Clicking any risk option (including the currently selected option) reads the latest native parameters, validates them, calculates position size, and fills the amount input only if valid.

### Order Details

| Field | Example |
| --- | --- |
| Direction | Long |
| Stop Loss Distance | 0.50 (1.06%) |
| Risk Amount | 50.00 USDT |
| Position Amount | 100 SOXS |
| Position Value | 4,739.00 USDT |
| Margin Required | 1,579.67 USDT |
| Margin Usage | 15.80% |

Illustrative values assume 10,000 USDT available balance, 0.5% risk, 47.39 entry, 46.89 stop, 3x leverage and a quantity step of 1.

## 3. Native DOM data

| Data | Candidate selector or identification |
| --- | --- |
| Entry (trigger price) | `input[aria-label="triggerPrice"]` |
| Stop loss price | `input[aria-label="Stop loss"]` |
| Leverage | `.order-settings-box button`, filter trimmed text with `/^(\\d+(?:\\.\\d+)?)x$/i` |
| Available balance | `[data-testid="max-asset"] span[class*="index_value__"]` |
| Amount input | `.size-input input[name="size"]` |
| PMA parent | `.place-order-inner-common` |

Read current input values, not the initial HTML value attribute. Parse formatted numeric values such as 1,000.25 USDT. Verify balance currency and amount unit. Ignore hidden or inactive forms; scope reads and writes to the same active trading form and instrument. If a target is ambiguous, do not guess.

Avoid generated IDs (e.g. _r_6b_) and hashed CSS suffixes. The balance class prefix is a fallback candidate, not a guaranteed stable API. The selectors are based on supplied HTML, not live-tested.

The native amount input example has name="size", step="1", and the adjacent label Amount (SOXS). The unit must be verified before filling the field; V1 supports base-asset quantity for linear USDT-margined products only. Do not apply the formula to contract counts, quote-currency amounts, or other unsupported units.

## 4. Calculation

Definitions:
- B = available balance in USDT (not necessarily total account equity)
- E = entry trigger price
- S = stop loss price
- L = leverage multiplier
- r = selected risk percentage divided by 100
- qStep = verified permitted base-asset quantity increment

Direction: S > E means Short; S < E means Long; equality is invalid. No separate direction selector.

Formulas:
- Stop loss distance D = abs(E - S)
- Stop loss distance percentage = D / E * 100
- Risk amount R = B * r
- Raw position amount Qraw = R / D
- Position amount Q = floor(Qraw / qStep) * qStep
- Position value V = Q * E
- Required margin M = V / L
- Margin usage = M / B * 100

Use reliable decimal arithmetic and round quantity down, never up. Calculate position value and margin using the rounded quantity. Verify actual lot-size/minimum rules; the input step is only a candidate. A quantity below the permitted minimum must not be filled.

Leverage affects required margin, not risk-based position quantity. The risk amount is the target risk budget; the estimated price-only loss at the rounded quantity is Q * D and may be smaller.

V1 excludes fees, slippage and differences between trigger and execution price. Required margin is an estimate, not a guarantee of OKX order acceptance. Actual losses may exceed the risk budget. Available balance is the provisional sizing base and margin limit because the supplied DOM exposes Available rather than total equity.

## 5. Validation and states

### Incomplete or invalid parameters

If an entry or stop loss element is missing, either price is empty, nonnumeric, nonfinite, zero or negative, or the two prices are equal:
- Do not calculate position size.
- Do not fill or change the native amount.
- Display `--` for every Order Details value.
- Keep the selected risk percentage unchanged.
- Do not display Invalid Order merely because the form is incomplete.

Apply the same fail-closed behavior if balance or leverage cannot be retrieved or is invalid (nonfinite or nonpositive), if the required amount input is missing or ambiguous, or if quantity unit/precision cannot be safely determined.

### Insufficient margin

If calculated required margin exceeds available balance:
- Display **Invalid Order** at the upper right of Order Details.
- Use warning color `#db5c66` for the label, Margin Required and Margin Usage.
- Display the calculated details and an Insufficient available balance warning.
- Do not fill or change the native amount input.
- Do not automatically reduce the calculated quantity.

A margin estimate at or below available balance passes this particular check; OKX may still reject an order due to fees, instrument limits, liquidation constraints or other rules.

### Valid order

Display the calculated details and populate the native amount input when the user edits either price or clicks a risk option. Verify that OKX accepts the value through its native input state and event handling. The proposed approach is the native HTMLInputElement value setter followed by bubbling input/change events.

The extension must never submit, confirm, amend or cancel an order, change leverage or margin mode, or override the entry/stop loss values. The user remains responsible for reviewing and submitting orders.

### Stale data

Initial details are `--`. When any calculation input or instrument changes, invalidate stale results and show `--` until the next calculation. Changes to either price, including chart-driven updates, immediately trigger another calculation at the selected risk. Other parameter changes only invalidate results. Reuse instrument rules for up to 60 seconds on edits and refresh them on clicks. An existing native amount may remain after an invalid calculation; the user must review it before submitting.

## 6. Acceptance tests

- PMA mounts as the last child, matches the native UI, and remains unique after re-render or pair switch.
- All four risk options calculate and fill on click, including repeated clicks on the selected option.
- With B=10000, E=47.39, S=46.89, L=3, r=0.005 and qStep=1, Q=100, V=4739, M≈1579.67, margin usage≈15.80%.
- With S=47.89 instead, the direction is Short and quantity is unchanged.
- With S=47.34 and other example parameters unchanged, Q=1000 and M≈15796.67; show Invalid Order and leave the amount unchanged.
- Missing, empty, zero, negative, malformed and equal prices produce only `--` details and no amount write.
- Missing/invalid leverage, balance, amount element, ambiguous form, unsupported unit or unknown precision prevents unsafe writes.
- Formatted balance values parse correctly; unexpected currency/text is rejected.
- Quantity is rounded down to verified lot size and rejected if below minimum.
- User price edits refresh sizing. Other changes invalidate stale details. Neither submits or modifies orders.
- Native OKX state reflects the filled amount; original order functionality remains intact.
- No API key, automatic submission or unnecessary permissions.

## 7. Scope exclusions

ATR stop loss, daily profit tracking, maximum drawdown tracking, floating windows, settings page, OKX private API integration and automatic order submission are out of scope.

## 8. Implementation decisions and verification

The 0.5% default, High Risk styling, exact Order Details field set, available-balance sizing, fee exclusion, base-asset-only support, quantity rounding and automatic calculation on price edits are the proposed V1 defaults from the requirements discussion. Stale-data invalidation and rejecting ambiguous or unsupported forms are safety implementation defaults. Verify them in development alongside live DOM selectors, input event handling, instrument constraints and OKX rendering behavior. Test in demo trading before relying on live order sizing.
