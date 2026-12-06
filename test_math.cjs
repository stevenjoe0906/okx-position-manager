const assert = require("node:assert/strict");
const {positive:d, calculate, rules} = require("node:vm").runInThisContext(
  require("node:fs").readFileSync("extension/math.js","utf8") + "\nsizing"
);
const p = {base:"SOXS",entry:d("47.39"),stop:d("46.89"),balance:d("10,000"),
  leverage:d("3"),step:d("1"),min:0n,max:null};
const info = {instId:"SOXS-USDT-SWAP",instType:"SWAP",ctType:"linear",settleCcy:"USDT",
  state:"live",ctValCcy:"SOXS",ctMult:"1",ctVal:"1",lotSz:"1",minSz:"1"};
const run = (params={},meta={},risk=50) =>
  calculate({...p,...params},rules({...info,...meta},"SOXS"),risk);
assert.deepEqual(run().rows,["Long","1.06% · 0.50","50.00 USDT","100 SOXS",
  "4,739.00 USDT","1,579.67 USDT","15.80%","0.47x","-0.95","-2.37","-50.00 USDT"]);
assert.equal(run({stop:d("47.89")}).rows[0],"Short");
assert.equal(run({stop:d("47.34")}).invalid,true);
assert.equal(run({entry:d("300"),stop:d("299.5")}).invalid,false);
assert.equal(run({step:d("0.01")},{ctVal:"0.03"}).amount,"99.99");
assert.equal(run({stop:d("46.889999999999999999")}).amount,"99");
assert.equal(run({stop:d("46.88")}).rows[10], "-49.98 USDT");
for (const r of [25,50,100,200]) assert.equal(run({}, {}, r).amount,String(2*r));
for (const bad of ["","0","-1","1,00","Infinity","1e2","20 USD"]) assert.throws(()=>d(bad));
for (const meta of [{minSz:"101"},{lotSz:""},{ctType:"inverse"},{ctValCcy:"BTC"}])
  assert.throws(()=>run({},meta));
console.log("Sizing checks passed");

const gap = {balance:d("8000"), entry:d("400"), stop:d("385")};
const coarse = run(gap, {ctVal:"0.01"});
assert.equal(coarse.rows[2], "40.00 USDT");
assert.equal(coarse.rows[10], "-30.00 USDT");
assert.match(coarse.rounding, /exchange 0\.01, form 1.*45\.00 USDT/);
assert.equal(run({...gap, step:null}, {ctVal:"0.01"}).rows[10], "-39.90 USDT");
assert.equal(run(gap).amount, "2");
assert.equal(run().rounding, "");

const eth = {...p, base:"ETH", balance:d("4134.2"), entry:d("2000"), stop:d("1988.29")};
const ethRules = {lot:d("0.001"), minimum:d("0.001")};
assert.match(calculate(eth, ethRules, 50).rounding, /56.65%/);
const fractional = calculate({...eth,step:null}, ethRules, 50);
assert.equal(fractional.amount, "1.765");
assert.equal(fractional.rows[10], "-20.67 USDT");
