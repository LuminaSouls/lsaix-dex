// Builds deploy-futures-v2/index.html: a self-contained owner-only
// signing page that deploys LuminaFutures v2 (partial close, editable
// SL/TP, 150x, StalePrice freshness guard) on Robinhood Chain
// Testnet (chainId 46630) and wires it up in one run:
//   1. deploy LuminaFutures(existing FuturesUSDT, owner)
//   2. FuturesUSDT.setMinter(v2, true)     (faucet/payout minting)
//   3. LuminaPoints.setMinter(v2, true)    (volume points forwarding)
//   4. v2.setPointsContract(LuminaPoints)
//   5. v2.setOracle(keeper, true)          (automatic price sync)
//   6. fund the keeper wallet with 0.03 test ETH for gas (if low)
//   7. initial setPrices(all 20 live)      (seed prices are locked
//      stale by design; trading opens only after this sync)
//   8. verify VERSION=2 / MAX_LEVERAGE=150 / 20 markets / fresh price
// Every step is checked on-chain first and skipped when already done,
// and the deployed address is kept in localStorage (plus a paste-in
// resume field), so re-running after a partial failure only does what
// is left and never deploys twice by accident.
// Same approved pattern as scripts/build-deploy-robinhood.mjs (the
// page that successfully deployed all 22 contracts from OKX): no CDN,
// raw JSON-RPC via the injected wallet, manual ABI encoding, gas /
// gasPrice / nonce preflighted on the official RPC, wallet signs only
// (eth_signTransaction) and the page broadcasts the raw tx itself,
// with fully-specified eth_sendTransaction fallbacks. Plain minimal
// eth_sendTransaction is NOT enough here: for contract creation OKX
// has to estimate/fetch tx data for custom chain 46630 itself and
// dies with "Transaction data is unavailable" (seen live 2026-12-24).
// Equal 54px confirm/reject frame inside the screen, owner wallet
// only, MetaMask fallback link, copy-result JSON, never asks for
// seed/key.
// The manual ABI encoders below mirror the page's encoders and are
// verified against ethers at build time; the build fails on mismatch.
// After the owner runs it: paste the result JSON in chat, switch the
// futures address in web/mobile/shared config + keeper default to
// the new contract, start the keeper (docs/FUTURES-V2-DEPLOY.md),
// then close this page to a redirect like the other deploy pages.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "contracts", "package.json"));
const { ethers } = require("ethers");
const dep = JSON.parse(
  fs.readFileSync(path.join(root, "contracts", "deployments", "robinhoodTestnet.json"), "utf8")
);
const C = dep.contracts;
const OWNER = dep.deployer;
// Dedicated oracle/keeper wallet for automatic price sync. Public
// address only — its key lives outside the repo (keeper machine /
// GitHub Actions secret ORACLE_PRIVATE_KEY), holds only test ETH
// for gas, and the owner can revoke it with setOracle(keeper,false).
const KEEPER = "0x132892101Cb85B327329bA879b2E6c1A0C234Bc6";
const artifact = JSON.parse(fs.readFileSync(path.join(
  root, "contracts", "artifacts", "contracts", "LuminaFutures.sol", "LuminaFutures.json"
), "utf8"));
const BYTECODE = artifact.bytecode;
if (!BYTECODE || BYTECODE.length < 1000) throw new Error("LuminaFutures bytecode missing — compile first");

const SIGS = [
  "VERSION()", "MAX_LEVERAGE()", "marketCount()", "owner()", "usdt()",
  "pointsContract()", "isOracle(address)", "isMinter(address)",
  "setMinter(address,bool)", "setOracle(address,bool)",
  "setPointsContract(address)", "markets(uint256)",
  "priceUpdatedAt(uint256)", "setPrices(uint256[],uint256[])",
];
const selectors = {};
for (const s of SIGS) selectors[s] = ethers.id(s).slice(0, 10);

// ---- manual ABI encoders (mirror of the page) + ethers verification
const pad = (h) => h.padStart(64, "0");
const encVal = (t, v) =>
  t === "address" ? pad(String(v).toLowerCase().replace("0x", ""))
  : t === "bool" ? pad(v ? "1" : "0")
  : pad(BigInt(v).toString(16));
const enc = (types, vals) => types.map((t, i) => encVal(t, vals[i])).join("");
const encSetPrices = (ids, prices) => {
  const head = pad((64).toString(16)) + pad((64 + 32 + 32 * ids.length).toString(16));
  const tailIds = pad(ids.length.toString(16)) + ids.map((x) => pad(BigInt(x).toString(16))).join("");
  const tailPrices = pad(prices.length.toString(16)) + prices.map((x) => pad(BigInt(x).toString(16))).join("");
  return selectors["setPrices(uint256[],uint256[])"] + head + tailIds + tailPrices;
};
{
  const iface = new ethers.Interface([
    "constructor(address usdt_, address owner_)",
    "function setPrices(uint256[] ids, uint256[] prices)",
    "function setMinter(address minter, bool allowed)",
    "function setOracle(address oracle, bool allowed)",
    "function setPointsContract(address points_)",
    "function markets(uint256) view returns (string,uint256,bool)",
  ]);
  const ids = Array.from({ length: 20 }, (_, i) => i);
  const prices = ids.map((i) => BigInt(4711870000000 - i * 123456789));
  const deployData = BYTECODE + enc(["address", "address"], [C.FuturesUSDT, OWNER]);
  const factory = new ethers.ContractFactory(iface, BYTECODE);
  const checks = [
    ["deploy LuminaFutures(fUSDT, owner)", deployData,
      (await factory.getDeployTransaction(C.FuturesUSDT, OWNER)).data],
    ["setPrices", encSetPrices(ids, prices),
      iface.encodeFunctionData("setPrices", [ids, prices])],
    ["setMinter", selectors["setMinter(address,bool)"] +
      enc(["address", "bool"], [KEEPER, true]),
      iface.encodeFunctionData("setMinter", [KEEPER, true])],
    ["setOracle", selectors["setOracle(address,bool)"] +
      enc(["address", "bool"], [KEEPER, true]),
      iface.encodeFunctionData("setOracle", [KEEPER, true])],
    ["setPointsContract", selectors["setPointsContract(address)"] +
      enc(["address"], [C.LuminaPoints]),
      iface.encodeFunctionData("setPointsContract", [C.LuminaPoints])],
    ["markets", selectors["markets(uint256)"] + enc(["uint256"], [2]),
      iface.encodeFunctionData("markets", [2])],
  ];
  for (const [name, mine, theirs] of checks) {
    if (mine.toLowerCase() !== theirs.toLowerCase()) {
      throw new Error(`ABI encoding mismatch for ${name}`);
    }
    console.log(`ABI check ok: ${name}`);
  }
}

const ADDR = {
  FUTURES_USDT: C.FuturesUSDT, POINTS: C.LuminaPoints,
  FUTURES_V1: C.LuminaFutures, KEEPER,
};
// Market order must match the LuminaFutures constructor.
const MARKETS = [
  ["BTC", ["BTCUSDT"], ["BTC-USDT-SWAP"], ["BTC-USDT"]],
  ["ETH", ["ETHUSDT"], ["ETH-USDT-SWAP"], ["ETH-USDT"]],
  ["XAU", ["XAUUSDT", "PAXGUSDT"], ["XAU-USDT-SWAP"], ["XAUT-USDT", "PAXG-USDT"]],
  ["SOL", ["SOLUSDT"], ["SOL-USDT-SWAP"], ["SOL-USDT"]],
  ["XRP", ["XRPUSDT"], ["XRP-USDT-SWAP"], ["XRP-USDT"]],
  ["DOGE", ["DOGEUSDT"], ["DOGE-USDT-SWAP"], ["DOGE-USDT"]],
  ["ADA", ["ADAUSDT"], ["ADA-USDT-SWAP"], ["ADA-USDT"]],
  ["LINK", ["LINKUSDT"], ["LINK-USDT-SWAP"], ["LINK-USDT"]],
  ["AVAX", ["AVAXUSDT"], ["AVAX-USDT-SWAP"], ["AVAX-USDT"]],
  ["DOT", ["DOTUSDT"], ["DOT-USDT-SWAP"], ["DOT-USDT"]],
  ["POL", ["POLUSDT", "MATICUSDT"], ["POL-USDT-SWAP"], ["POL-USDT"]],
  ["LTC", ["LTCUSDT"], ["LTC-USDT-SWAP"], ["LTC-USDT"]],
  ["BCH", ["BCHUSDT"], ["BCH-USDT-SWAP"], ["BCH-USDT"]],
  ["NEAR", ["NEARUSDT"], ["NEAR-USDT-SWAP"], ["NEAR-USDT"]],
  ["UNI", ["UNIUSDT"], ["UNI-USDT-SWAP"], ["UNI-USDT"]],
  ["ATOM", ["ATOMUSDT"], ["ATOM-USDT-SWAP"], ["ATOM-USDT"]],
  ["XLM", ["XLMUSDT"], ["XLM-USDT-SWAP"], ["XLM-USDT"]],
  ["FIL", ["FILUSDT"], ["FIL-USDT-SWAP"], ["FIL-USDT"]],
  ["ARB", ["ARBUSDT"], ["ARB-USDT-SWAP"], ["ARB-USDT"]],
  ["OP", ["OPUSDT"], ["OP-USDT-SWAP"], ["OP-USDT"]],
];

const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>نشر عقد العقود الآجلة v2 — LuminaSouls DEX Robinhood Chain Testnet</title>
<style>*{box-sizing:border-box;min-width:0}html,body{max-width:100vw;overflow-x:hidden}
body{margin:0;font-family:system-ui,sans-serif;background:#150a2e;color:#f5eedd;padding:12px}
main{width:100%;max-width:760px;margin:auto}h1{font-size:clamp(22px,6vw,34px);overflow-wrap:anywhere}
.card{background:#221145;border:1px solid #4a2f7d;border-radius:20px;padding:16px;margin:14px 0;width:100%;overflow:hidden}
.mono{direction:ltr;unicode-bidi:isolate;word-break:break-all;overflow-wrap:anywhere;font-family:ui-monospace,monospace;font-size:13px;white-space:pre-wrap}
button{cursor:pointer;border-radius:14px;border:1px solid rgba(245,196,81,.65);background:#2b1656;color:#f5c451;font-weight:800;font-size:15px;height:54px;min-height:54px;max-height:54px;padding:0 12px;max-width:100%}
button.primary{background:linear-gradient(135deg,#f5c451,#e09a2b);color:#241300;border-color:transparent}
button:disabled{opacity:.45}.wide{width:100%}.muted{color:#c9bce6;line-height:1.7;overflow-wrap:anywhere;word-break:break-word}
#status{word-break:break-all}.err{color:#ff9a9a}.done{color:#7ee2a0}.warn{color:#ffd27e}
#out{max-width:100%;overflow-x:auto}
#copyAll{margin-top:10px}
#jsonBox{display:none;width:100%;max-width:100%;height:200px;margin-top:10px;background:#150a2e;color:#f5eedd;border:1px solid #4a2f7d;border-radius:14px;padding:10px;direction:ltr;text-align:left;font-family:ui-monospace,monospace;font-size:12px}
input{width:100%;height:54px;border-radius:14px;border:1px solid #4a2f7d;background:#150a2e;color:#f5eedd;padding:0 12px;font-family:ui-monospace,monospace;font-size:13px;direction:ltr;text-align:left;margin-top:8px}
.actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:16px;width:100%}
.actions button{width:100%;height:54px;min-height:54px;max-height:54px;border-radius:14px;border-width:1px}
.back{position:fixed;inset:0;width:100dvw;height:100dvh;background:rgba(5,2,15,.75);display:none;align-items:center;justify-content:center;padding:12px;z-index:9;overflow:hidden}
.modal{background:#221145;border:1px solid #4a2f7d;border-radius:20px;padding:18px;width:min(460px,calc(100vw - 24px));max-width:calc(100vw - 24px);max-height:calc(100dvh - 24px);overflow-y:auto;margin:auto}
.modal h2{overflow-wrap:anywhere;margin-top:0}
.kv{display:flex;justify-content:space-between;gap:14px;padding:8px 0;border-bottom:1px solid #3a2366;width:100%}
.kv>span:first-child{flex:0 0 auto}.kv>span:last-child{flex:1 1 auto;min-width:0;text-align:left;overflow-wrap:anywhere;word-break:break-all}</style></head>
<body><main><h1>نشر عقد العقود الآجلة v2 والمزامنة التلقائية</h1>
<div class="card">
<p class="muted">صفحة توقيع واحدة من محفظة المالك
<span class="mono">${OWNER}</span> حصرًا، على شبكة اختبار Robinhood Chain (Chain ID 46630).
زرار واحد بينشر عقد <b>LuminaFutures v2</b> الجديد (إغلاق جزئي ربع/نصف، تعديل وقف الخسارة
وجني الأرباح، رافعة لحد 150x، ورفض التنفيذ بسعر قديم) وبيوصّله كله:
صلاحية سك USDT للصنبور والأرباح، نقاط حجم التداول، محفظة المزامنة التلقائية (keeper)
كأوراكل + تمويلها بـ0.03 ETH تجريبي للغاز، وأول مزامنة أسعار حية للـ20 سوق.
بعدها الأسعار بتتزامن <b>تلقائيًا</b> بالكيبر — محدش هيحتاج رابط مزامنة قبل ما يفتح صفقة.
كل خطوة بتتفحص على السلسلة الأول وبتتخطى لو اتعملت، فإعادة التشغيل آمنة وبتكمل الباقي بس.
التوقيع من محفظتك في المتصفح — الصفحة ما بتطلبش كلمات استرداد ولا مفتاح خاص أبدًا.
في الآخر دوس «انسخ النتيجة» والصقها في الشات عشان نبدّل عنوان العقد في المنصة.</p>
<p class="warn"><b>مهم:</b> العقد الجديد حساباته جديدة: أرصدة ومراكز العقد القديم v1
(<span class="mono">${C.LuminaFutures}</span>) بتفضل عليه زي ما هي — اقفل صفقتك واسحب رصيدك
منه قبل التبديل، أو سيبهم هناك. على العقد الجديد كل محفظة تبدأ من الصفر وتطالب
بصنبور 1,000 USDT من جديد.</p>
<button class="primary wide" id="connect">توصيل المحفظة</button>
<a href="https://metamask.app.link/dapp/dex.luminasouls.xyz/deploy-futures-v2/" style="display:block;text-align:center;margin-top:10px;color:#f5c451;font-weight:800">لو OKX رفضت المعاملة: افتح الصفحة دي جوه MetaMask</a>
<p id="status" class="muted"></p>
<label class="muted">لو نشرت العقد قبل كده وعايز تكمل التوصيل بس، الصق عنوانه هنا (اختياري):
<input id="resumeAddr" placeholder="0x… عنوان عقد v2 المنشور" autocomplete="off" spellcheck="false"></label>
<button class="primary wide" id="runAll" disabled style="margin-top:12px">انشر عقد الفيوتشر v2 ووصّله كله</button>
<button class="wide" id="copyAll" disabled>انسخ النتيجة</button>
<textarea id="jsonBox" readonly aria-label="النتيجة"></textarea>
<pre id="out" class="mono"></pre></div>
</main>
<div class="back" id="back"><div class="modal"><h2 id="mTitle"></h2>
<p class="muted" id="mDetail"></p>
<div class="kv"><span>من</span><span class="mono" id="mFrom"></span></div>
<div class="kv"><span>الشبكة</span><span>Robinhood Chain Testnet (46630)</span></div>
<div class="actions"><button id="mReject">رفض</button><button class="primary" id="mConfirm">تأكيد</button></div>
</div></div>
<script>'use strict';
var OWNER='${OWNER}';
var CHAIN_HEX='0xb626';
var RPC_URL='https://rpc.testnet.chain.robinhood.com';
var RPC_FALLBACK='https://robinhood-testnet.drpc.org';
var BYTECODE='${BYTECODE}';
var provider=(window.okxwallet&&window.okxwallet.ethereum)||window.okxwallet||
  (window.ethereum&&window.ethereum.providers&&window.ethereum.providers.find(function(p){return p.isOkxWallet}))||
  window.ethereum;
var SEL=${JSON.stringify(selectors)};
var A=${JSON.stringify(ADDR)};
var MARKETS=${JSON.stringify(MARKETS)};
var ZERO='0x0000000000000000000000000000000000000000';
var account=null, results={}, summary={}, v2=null;
var $=function(id){return document.getElementById(id)};
function log(t,cls){var o=$('out');o.textContent+=t+'\\n';if(cls)o.className='mono '+cls}
function status(t,cls){var s=$('status');s.textContent=t;s.className='muted '+(cls||'');
  try{s.scrollIntoView({block:'center'})}catch(e){}}
function pad(h){return h.padStart(64,'0')}
function encVal(t,v){
  if(t==='address')return pad(v.toLowerCase().replace('0x',''));
  if(t==='bool')return pad(v?'1':'0');
  if(t.indexOf('uint')===0)return pad(BigInt(v).toString(16));
  throw new Error('type '+t);
}
function enc(types,vals){var out='';for(var i=0;i<types.length;i++)out+=encVal(types[i],vals[i]);return out}
function callData(sig,types,vals){return SEL[sig]+enc(types,vals)}
function encSetPrices(ids,prices){
  var head=pad((64).toString(16))+pad((64+32+32*ids.length).toString(16));
  var tailIds=pad(ids.length.toString(16))+ids.map(function(x){return pad(BigInt(x).toString(16))}).join('');
  var tailPrices=pad(prices.length.toString(16))+prices.map(function(x){return pad(BigInt(x).toString(16))}).join('');
  return SEL['setPrices(uint256[],uint256[])']+head+tailIds+tailPrices;
}
async function rpc(method,params){return provider.request({method:method,params:params})}
async function directRpc(method,params){
  var urls=[RPC_URL,RPC_FALLBACK],lastErr=null;
  for(var i=0;i<urls.length;i++){
    try{
      var r=await fetch(urls[i],{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({jsonrpc:'2.0',id:1,method:method,params:params})});
      var j=await r.json();
      if(j.error)throw new Error(j.error.message||('RPC '+method));
      return j.result;
    }catch(e){lastErr=e}
  }
  throw lastErr||new Error('RPC '+method);
}
async function readRpc(method,params){
  try{return await directRpc(method,params)}catch(e){return rpc(method,params)}
}
async function ethCall(to,sig,types,vals){
  return readRpc('eth_call',[{to:to,data:callData(sig,types,vals)},'latest']);
}
async function uintCall(to,sig,types,vals){return BigInt(await ethCall(to,sig,types,vals))}
async function addrCall(to,sig,types,vals){
  var hex=await ethCall(to,sig,types,vals);return '0x'+hex.slice(-40);
}
function wordAt(hex,i){return hex.slice(2+i*64,2+(i+1)*64)}
async function waitReceipt(hash){
  for(var i=0;i<120;i++){
    var r=await readRpc('eth_getTransactionReceipt',[hash]);
    if(r){if(r.status==='0x0')throw new Error('tx reverted '+hash);return r}
    await new Promise(function(res){setTimeout(res,2000)});
  }
  throw new Error('timeout '+hash);
}
function isUserReject(e){
  return e&&(e.code===4001||/user (rejected|denied|cancel)/i.test(String(e.message||e)));
}
function isRetryable(e){
  var msg=String((e&&e.message)||e);
  return !isUserReject(e)&&
    (/unavailable|network|internal|not supported|unsupported|method|does not exist|not available|not implemented|unrecognized|timeout|32601|32602|32603|503/i.test(msg)||
     (e&&(e.code===-32603||e.code===-32601||e.code===-32602||e.code===4200)));
}
function confirmStep(title,detail){
  return new Promise(function(resolve){
    $('mTitle').textContent=title;$('mDetail').textContent=detail||'';
    $('mFrom').textContent=account;$('back').style.display='flex';
    $('mConfirm').onclick=function(){$('back').style.display='none';resolve(true)};
    $('mReject').onclick=function(){$('back').style.display='none';resolve(false)};
  });
}
async function send(title,to,data,valueWei,detail){
  if(!(await confirmStep(title,detail)))throw new Error('رفض المستخدم: '+title);
  status('جاري تجهيز المعاملة… أكدها في المحفظة لما تظهر: '+title);
  log('… '+title);
  // NOTE: no chainId field in eth_sendTransaction params (EIP-1193) —
  // strict wallets reject the whole request when it is present.
  // chainId belongs only in the eth_signTransaction params below.
  var base={from:account,data:data,value:'0x'+BigInt(valueWei||0).toString(16)};
  if(to)base.to=to;
  // Preflight on the official RPC (wallet provider as fallback, in
  // case fetch is blocked inside the wallet browser): explicit gas +
  // gasPrice + nonce so OKX never has to estimate/simulate/fetch tx
  // data for chain 46630 itself — that is exactly what produced
  // "Transaction data is unavailable" on the plain-send version,
  // above all for the contract-creation tx. A revert also surfaces
  // here, before the wallet opens.
  var est=null,gp=null,nonce=null;
  try{est=BigInt(await readRpc('eth_estimateGas',[base]))}
  catch(e){
    if(/revert/i.test(String((e&&e.message)||e)))
      throw new Error('المعاملة هتفشل على الشبكة: '+String((e&&e.message)||e));
    log('تقدير الغاز من الشبكة مش متاح ('+String((e&&e.message)||e)+') — هنبعت للمحفظة على طول','warn');
  }
  if(est!==null){
    try{
      gp=BigInt(await readRpc('eth_gasPrice',[]));
      nonce=await readRpc('eth_getTransactionCount',[account,'pending']);
    }catch(e){log('سعر الغاز/النونس مش متاحين ('+String((e&&e.message)||e)+')','warn')}
  }
  var hash=null,lastErr=null;
  if(est!==null&&gp!==null&&nonce!==null){
    var gas='0x'+(est*130n/100n+21000n).toString(16);
    if(gp<10000000n)gp=10000000n; // 0.01 gwei floor, testnet flat price
    var gasPrice='0x'+(gp*120n/100n).toString(16);
    // Route 1 (proven on the Robinhood deploy page): the wallet only
    // SIGNS the fully-specified tx, the page broadcasts the signed
    // raw tx through the official RPC. OKX never fetches tx data,
    // estimates, simulates or broadcasts on chain 46630. A 25s
    // timeout guards against a sign prompt that never appears (seen
    // in the OKX in-app browser): a late-confirmed signature is
    // harmless because signing alone broadcasts nothing, and route 2
    // reuses the same nonce so nothing can execute twice.
    try{
      var signed=await Promise.race([
        rpc('eth_signTransaction',[Object.assign({},base,
          {gas:gas,gasPrice:gasPrice,nonce:nonce,chainId:CHAIN_HEX})]),
        new Promise(function(_,reject){setTimeout(function(){
          reject(new Error('timeout: المحفظة ما ردتش على طلب التوقيع'));
        },25000)})
      ]);
      if(typeof signed!=='string'||!/^0x[0-9a-fA-F]+$/.test(signed))
        throw new Error('wallet returned no signed tx');
      hash=await readRpc('eth_sendRawTransaction',[signed]);
      log('اتوقعت في المحفظة واتذاعت من الصفحة عبر RPC الرسمي');
    }catch(e){
      lastErr=e;
      if(isUserReject(e))throw new Error('رفضت المعاملة في المحفظة: '+title);
      if(!isRetryable(e))throw e;
      log('التوقيع المباشر مش متاح في المحفظة دي ('+String((e&&e.message)||e)+
        ') — بجرب الإرسال العادي، أكد في المحفظة. لو ظهر طلب توقيع متأخر ارفضه.','warn');
    }
    // Route 2: eth_sendTransaction variants (no chainId field), each
    // fully specified with the same nonce+gas so the wallet fetches
    // nothing itself; plain minimal params last. A fallback only runs
    // when the wallet errored before returning a hash with a
    // data/network/internal error — never after a user rejection.
    if(!hash){
      var attempts=[
        Object.assign({},base,{gas:gas,gasPrice:gasPrice,nonce:nonce}),
        Object.assign({},base,{gas:gas,nonce:nonce,
          maxFeePerGas:'0x'+(gp*240n/100n).toString(16),maxPriorityFeePerGas:'0x0'}),
        Object.assign({},base,{gas:gas,nonce:nonce}),
        base
      ];
      for(var i=0;i<attempts.length;i++){
        try{hash=await rpc('eth_sendTransaction',[attempts[i]]);break}
        catch(e){
          lastErr=e;
          if(isUserReject(e))throw new Error('رفضت المعاملة في المحفظة: '+title);
          if(!isRetryable(e)||i===attempts.length-1)
            throw new Error(String((e&&e.message)||e)+
              ' — لو OKX لسه بترفض: احذف شبكة Robinhood المخصصة من OKX ووصّل تاني، أو افتح الصفحة جوه MetaMask من الرابط اللي فوق');
          log('المحفظة رفضت الصيغة '+(i+1)+' ('+String((e&&e.message)||e)+') — بجرب صيغة تانية، أكد في المحفظة','warn');
        }
      }
    }
  }else{
    // No preflight possible at all: plain minimal send, wallet fills
    // gas/nonce/fees itself (the old behaviour, last resort).
    try{hash=await rpc('eth_sendTransaction',[base])}
    catch(e){
      if(isUserReject(e))throw new Error('رفضت المعاملة في المحفظة: '+title);
      throw new Error(String((e&&e.message)||e)+
        ' — لو OKX لسه بترفض: احذف شبكة Robinhood المخصصة من OKX ووصّل تاني، أو افتح الصفحة جوه MetaMask من الرابط اللي فوق');
    }
  }
  if(!hash)throw lastErr||new Error('المحفظة ما رجعتش رقم معاملة: '+title);
  log(title+' … '+hash);
  var r=await waitReceipt(hash);
  log('✓ '+title,'done');
  results[title]=hash;refreshCopy();
  return r;
}
async function call(title,to,sig,types,vals,valueWei,detail){
  return send(title,to,callData(sig,types,vals),valueWei,detail);
}
function refreshCopy(){
  var has=Object.keys(results).length>0||Object.keys(summary).length>0;
  $('copyAll').disabled=!has;
  if(has){$('jsonBox').style.display='block';
    $('jsonBox').value=JSON.stringify({network:'robinhoodTestnet',chainId:46630,owner:OWNER,
      futuresV2:v2,keeper:A.KEEPER,transactions:results,summary:summary},null,2)}
}
$('copyAll').onclick=async function(){
  refreshCopy();var text=$('jsonBox').value;
  try{await navigator.clipboard.writeText(text);$('copyAll').textContent='تم النسخ ✓ الصقه في الشات'}
  catch(e){$('jsonBox').style.display='block';$('jsonBox').focus();$('jsonBox').select();try{document.execCommand('copy');$('copyAll').textContent='تم النسخ ✓ الصقه في الشات'}catch(_){$('copyAll').textContent='حدد النص اللي تحت وانسخه'}}
  setTimeout(function(){$('copyAll').textContent='انسخ النتيجة'},4000);
};
function fmtPrice8(v){
  var n=Number(v)/1e8;
  return n>=100?n.toFixed(2):n>=1?n.toFixed(4):n.toFixed(6);
}
function toPrice8(s){
  s=String(s).trim();
  if(!/^\\d+(\\.\\d+)?$/.test(s))throw new Error('سعر غير صالح: '+s);
  var parts=s.split('.'),whole=parts[0],frac=parts[1]||'';
  var scaled=BigInt(whole)*100000000n+BigInt((frac+'00000000').slice(0,8));
  if(frac.length>8&&frac[8]>='5')scaled+=1n;
  if(scaled<=0n)throw new Error('سعر غير صالح: '+s);
  return scaled;
}
async function fetchJson(url){
  var ctl=('AbortController' in window)?new AbortController():null;
  var timer=ctl?setTimeout(function(){ctl.abort()},12000):null;
  try{
    var r=await fetch(url,ctl?{signal:ctl.signal}:{});
    var j=await r.json().catch(function(){return null});
    if(!r.ok)throw new Error((j&&j.msg)||('HTTP '+r.status));
    return j;
  }finally{if(timer)clearTimeout(timer)}
}
function usable(p){var n=Number(p);return isFinite(n)&&n>0}
// Live prices: Binance futures -> Binance spot -> OKX swaps -> OKX spot.
async function fetchLivePrices(){
  var found={};
  function missing(){return MARKETS.filter(function(m){return !found[m[0]]})}
  var binanceBases=[['https://fapi.binance.com/fapi/v1','Binance futures'],
                    ['https://api.binance.com/api/v3','Binance spot']];
  for(var b=0;b<binanceBases.length&&missing().length;b++){
    try{
      var rows=await fetchJson(binanceBases[b][0]+'/ticker/price');
      if(!Array.isArray(rows))throw new Error('رد غير متوقع');
      var bySym={};rows.forEach(function(r){bySym[r.symbol]=r.price});
      missing().forEach(function(m){
        for(var i=0;i<m[1].length;i++)
          if(usable(bySym[m[1][i]])){found[m[0]]={price:String(bySym[m[1][i]]),source:binanceBases[b][1]};break}
      });
    }catch(e){log('مصدر '+binanceBases[b][1]+' مش متاح: '+e.message,'warn')}
  }
  var okxTypes=[['SWAP','OKX swap',2],['SPOT','OKX spot',3]];
  for(var k=0;k<okxTypes.length&&missing().length;k++){
    try{
      var body=await fetchJson('https://www.okx.com/api/v5/market/tickers?instType='+okxTypes[k][0]);
      if(!body||body.code!=='0'||!Array.isArray(body.data))throw new Error('code '+(body&&body.code));
      var byInst={};body.data.forEach(function(d){byInst[d.instId]=d.last});
      var idx=okxTypes[k][2];
      missing().forEach(function(m){
        for(var i=0;i<m[idx].length;i++)
          if(usable(byInst[m[idx][i]])){found[m[0]]={price:String(byInst[m[idx][i]]),source:okxTypes[k][1]};break}
      });
    }catch(e){log('مصدر '+okxTypes[k][1]+' مش متاح: '+e.message,'warn')}
  }
  return found;
}
async function contractMarket(addr,id){
  var hex=await ethCall(addr,'markets(uint256)',['uint256'],[id]);
  var strOff=Number(BigInt('0x'+wordAt(hex,0)));
  var price=BigInt('0x'+wordAt(hex,1));
  var len=Number(BigInt('0x'+hex.slice(2+strOff*2,2+strOff*2+64)));
  var bytes=hex.slice(2+strOff*2+64,2+strOff*2+64+len*2);
  var symbol='';
  for(var i=0;i<bytes.length;i+=2)symbol+=String.fromCharCode(parseInt(bytes.slice(i,i+2),16));
  return {symbol:symbol,price:price};
}
// A resumed/stored address is only trusted after on-chain checks:
// code exists, VERSION()=2, owner is the owner wallet, usdt matches.
async function verifyV2(addr){
  var code=await readRpc('eth_getCode',[addr,'latest']);
  if(!code||code==='0x')throw new Error('العنوان '+addr+' مفيهوش عقد على الشبكة');
  var version=await uintCall(addr,'VERSION()',[],[]);
  if(version!==2n)throw new Error('العنوان '+addr+' مش عقد فيوتشر v2 (VERSION='+version+')');
  var own=await addrCall(addr,'owner()',[],[]);
  if(own.toLowerCase()!==OWNER.toLowerCase())throw new Error('مالك العقد '+addr+' مش محفظة المالك');
  var usdt=await addrCall(addr,'usdt()',[],[]);
  if(usdt.toLowerCase()!==A.FUTURES_USDT.toLowerCase())throw new Error('عقد '+addr+' مربوط بـUSDT تاني غير Futures USDT');
  return true;
}
$('connect').onclick=async function(){
  try{
    if(!provider)throw new Error('مفيش محفظة في المتصفح');
    var accs=await rpc('eth_requestAccounts',[]);
    account=accs[0];
    try{await rpc('wallet_addEthereumChain',[{chainId:CHAIN_HEX,chainName:'Robinhood Chain Testnet',
      nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},
      rpcUrls:[RPC_URL],
      blockExplorerUrls:['https://explorer.testnet.chain.robinhood.com']}])}catch(e){}
    try{await rpc('wallet_switchEthereumChain',[{chainId:CHAIN_HEX}])}catch(e){}
    var cid=await rpc('eth_chainId',[]);
    if(String(cid).toLowerCase()!==CHAIN_HEX)throw new Error('الشبكة مش Robinhood Chain Testnet — بدّل الشبكة في المحفظة وحاول تاني');
    if(account.toLowerCase()!==OWNER.toLowerCase())throw new Error('المحفظة الموصلة مش محفظة المالك');
    var bal=await readRpc('eth_getBalance',[account,'latest']);
    status('متصل: '+account+' — الرصيد '+(Number(BigInt(bal))/1e18)+' ETH');
    var stored=null;
    try{stored=localStorage.getItem('lsaix.futuresV2.address')}catch(e){}
    if(stored&&/^0x[0-9a-fA-F]{40}$/.test(stored)){
      $('resumeAddr').value=stored;
      log('فيه عقد v2 منشور قبل كده من الصفحة دي: '+stored+' — التشغيل هيكمل توصيله بس ومش هينشر تاني');
    }
    $('runAll').disabled=false;
  }catch(e){status(e.message,'err')}
};
$('runAll').onclick=async function(){
  $('runAll').disabled=true;
  try{
    // 1) Deploy (or resume an already-deployed v2).
    var resume=$('resumeAddr').value.trim();
    if(resume){
      if(!/^0x[0-9a-fA-F]{40}$/.test(resume))throw new Error('عنوان الاستكمال مش عنوان محفظة/عقد صحيح');
      await verifyV2(resume);
      v2=resume;
      log('تخطي النشر: هنكمل توصيل العقد المنشور '+v2);
    }else{
      var receipt=await send('نشر عقد LuminaFutures v2',null,
        BYTECODE+enc(['address','address'],[A.FUTURES_USDT,OWNER]),0,
        'نشر عقد العقود الآجلة v2 الجديد مربوط بـFutures USDT الحالي ومالكه محفظتك. '+
        'أرصدة ومراكز العقد القديم v1 بتفضل عليه زي ما هي.');
      if(!receipt.contractAddress)throw new Error('معاملة النشر ما رجعتش عنوان العقد');
      v2=receipt.contractAddress;
      summary.deploymentBlock=parseInt(receipt.blockNumber,16);
      log('عقد v2 اتنشر: '+v2,'done');
    }
    try{localStorage.setItem('lsaix.futuresV2.address',v2)}catch(e){}
    $('resumeAddr').value=v2;
    await verifyV2(v2);
    summary.futuresV2=v2;
    refreshCopy();
    // 2) Wiring — each checked first, skipped when already done.
    if(await uintCall(A.FUTURES_USDT,'isMinter(address)',['address'],[v2])===0n){
      await call('صلاحية سك Futures USDT لعقد v2',A.FUTURES_USDT,
        'setMinter(address,bool)',['address','bool'],[v2,true],0,
        'من غيرها صنبور 1,000 USDT ودفع الأرباح على العقد الجديد هيترفضوا.');
    }else log('تخطي: عقد v2 معاه صلاحية سك USDT أصلًا');
    if(await uintCall(A.POINTS,'isMinter(address)',['address'],[v2])===0n){
      await call('صلاحية نقاط حجم التداول لعقد v2',A.POINTS,
        'setMinter(address,bool)',['address','bool'],[v2,true],0,
        'كل 50,000 حجم تداول فيوتشر = 10 نقاط توصل عقد النقاط والمتصدرين.');
    }else log('تخطي: عقد v2 معاه صلاحية النقاط أصلًا');
    var pc=await addrCall(v2,'pointsContract()',[],[]);
    if(pc.toLowerCase()!==A.POINTS.toLowerCase()){
      await call('ربط عقد v2 بعقد النقاط',v2,
        'setPointsContract(address)',['address'],[A.POINTS],0,'');
    }else log('تخطي: عقد v2 مربوط بعقد النقاط أصلًا');
    if(await uintCall(v2,'isOracle(address)',['address'],[A.KEEPER])===0n){
      await call('محفظة المزامنة التلقائية (keeper) أوراكل على v2',v2,
        'setOracle(address,bool)',['address','bool'],[A.KEEPER,true],0,
        'المحفظة دي '+A.KEEPER+' هتزامن الأسعار تلقائيًا على طول. صلاحيتها الأسعار بس، '+
        'وتقدر تلغيها في أي وقت بـsetOracle. محفظتك انت كمان أوراكل من النشر.');
    }else log('تخطي: محفظة المزامنة أوراكل أصلًا');
    var keeperBal=BigInt(await readRpc('eth_getBalance',[A.KEEPER,'latest']));
    log('رصيد محفظة المزامنة: '+(Number(keeperBal)/1e18)+' ETH');
    if(keeperBal<10000000000000000n){
      await send('تمويل محفظة المزامنة بـ0.03 ETH للغاز',A.KEEPER,'0x',
        '30000000000000000',
        'ETH تجريبي لرسوم معاملات مزامنة الأسعار التلقائية بس.');
    }else log('تخطي: محفظة المزامنة معاها غاز كفاية');
    // 3) Initial live-price sync (seed prices are stale-locked).
    var updated0=await uintCall(v2,'priceUpdatedAt(uint256)',['uint256'],[0]);
    var ageSec=Math.floor(Date.now()/1000)-Number(updated0);
    if(updated0===0n||ageSec>120){
      status('بنجيب الأسعار الحية لأول مزامنة…');
      var live=await fetchLivePrices();
      var missing=MARKETS.filter(function(m){return !live[m[0]]});
      if(missing.length)
        throw new Error('مفيش سعر حي لـ '+missing.map(function(m){return m[0]}).join(', ')+
          ' من Binance ولا OKX — العقد اتنشر واتوصّل، شغّل الصفحة تاني وهيكمل المزامنة بس');
      var ids=MARKETS.map(function(m,i){return i});
      var prices=MARKETS.map(function(m){return toPrice8(live[m[0]].price)});
      await send('أول مزامنة أسعار حية (setPrices للـ20)',v2,
        encSetPrices(ids,prices),0,
        'أسعار بداية العقد مقفولة قديمة بالتصميم؛ المعاملة دي تحط الـ20 سوق على السعر الحي '+
        '(BTC حوالي '+fmtPrice8(prices[0])+' من '+live.BTC.source+') وتفتح التداول. '+
        'بعدها الكيبر بيكمل تلقائيًا.');
      summary.initialPrices=MARKETS.map(function(m,i){
        return {symbol:m[0],price:fmtPrice8(prices[i]),source:live[m[0]].source}});
    }else log('تخطي: الأسعار متزامنة من '+ageSec+' ثانية');
    // 4) Final verification for the copyable result.
    var version=await uintCall(v2,'VERSION()',[],[]);
    var maxLev=await uintCall(v2,'MAX_LEVERAGE()',[],[]);
    var count=await uintCall(v2,'marketCount()',[],[]);
    var btc=await contractMarket(v2,0);
    var upd=await uintCall(v2,'priceUpdatedAt(uint256)',['uint256'],[0]);
    summary.verified={version:String(version),maxLeverage:String(maxLev),
      markets:String(count),btcSymbol:btc.symbol,btcPrice:fmtPrice8(btc.price),
      priceAgeSec:Math.floor(Date.now()/1000)-Number(upd),
      keeperIsOracle:(await uintCall(v2,'isOracle(address)',['address'],[A.KEEPER]))!==0n,
      keeperEth:Number(BigInt(await readRpc('eth_getBalance',[A.KEEPER,'latest'])))/1e18};
    if(version!==2n||maxLev!==150n||count!==20n||btc.symbol!=='BTC')
      throw new Error('التحقق النهائي فشل — ابعت النتيجة في الشات قبل أي تبديل');
    refreshCopy();
    status('خلص ✓ عقد v2 اتنشر واتوصّل والأسعار حية. دوس «انسخ النتيجة» والصقها في الشات '+
      'عشان نبدّل عنوان العقد في المنصة ونشغّل المزامنة التلقائية على طول.','done');
  }catch(e){
    refreshCopy();
    status(e.message+' — دوس «انسخ النتيجة» وابعت اللي اتعمل، وإعادة التشغيل بتكمل الباقي بس من غير نشر تاني','err');
    log('✗ '+e.message,'err');
  }
  $('runAll').disabled=false;
};
</script></body></html>
`;

const outDir = path.join(root, "deploy-futures-v2");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "index.html"), html);
console.log("wrote deploy-futures-v2/index.html", html.length, "bytes");
