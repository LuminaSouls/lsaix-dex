// Builds sync-futures-liquidity/index.html: a self-contained owner-only
// signing page for Robinhood Chain Testnet (chainId 46630) with two
// sections:
//   A) Sync LuminaFutures oracle prices to the live market in ONE
//      setPrices transaction (all 20 markets). Live prices are fetched
//      in the browser: Binance futures -> Binance spot -> OKX swaps ->
//      OKX spot. This is a ONE-TIME sync per tap; continuous syncing
//      needs contracts/scripts/futures-price-keeper.mjs running with an
//      oracle wallet. Explicit warning: jumping from stale seed prices
//      (BTC 97,400) to live prices can liquidate open positions.
//   B) Top up the thin pools: SOUL/tUSDC to 100 SOUL / 300,000 tUSDC,
//      create+seed tUSDC/tDAI 100,000 / 100,000 (pair does not exist
//      yet), SOUL/WETH +0.5 ETH (SOUL proportional to reserves),
//      WETH/tUSDC +0.25 ETH (tUSDC proportional, ~750). Total ETH
//      0.75 of the owner's ~0.859, leaving ~0.1 for gas.
// Same approved pattern as scripts/build-fund-robinhood.mjs: no CDN,
// raw JSON-RPC via the injected wallet, manual ABI encoding, plain
// eth_sendTransaction with minimal params only, equal 54px
// confirm/reject frame inside the screen, owner wallet only, MetaMask
// fallback link, copy-result JSON, never asks for seed/key, and every
// step is checked on-chain first and skipped when already done
// (idempotent re-runs only do what is left).
// The manual ABI encoders below mirror the page's encoders and are
// verified against ethers at build time; the build fails on mismatch.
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

const SIGS = [
  "approve(address,uint256)", "allowance(address,address)",
  "balanceOf(address)", "getReserves()", "token0()",
  "getPair(address,address)",
  "addLiquidity(address,address,uint256,uint256,uint256,uint256,address,uint256)",
  "addLiquidityETH(address,uint256,uint256,uint256,address,uint256)",
  "markets(uint256)", "isOracle(address)",
  "setPrices(uint256[],uint256[])",
];
const selectors = {};
for (const s of SIGS) selectors[s] = ethers.id(s).slice(0, 10);

// ---- manual ABI encoders (mirror of the page) + ethers verification
const pad = (h) => h.padStart(64, "0");
const encVal = (t, v) =>
  t === "address" ? pad(String(v).toLowerCase().replace("0x", ""))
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
    "function setPrices(uint256[] ids, uint256[] prices)",
    "function addLiquidity(address,address,uint256,uint256,uint256,uint256,address,uint256)",
    "function addLiquidityETH(address,uint256,uint256,uint256,address,uint256)",
    "function approve(address,uint256)",
    "function getPair(address,address)",
    "function markets(uint256) view returns (string,uint256,bool)",
  ]);
  const ids = Array.from({ length: 20 }, (_, i) => i);
  const prices = ids.map((i) => BigInt(4708400000000 - i * 123456789));
  const checks = [
    ["setPrices", encSetPrices(ids, prices),
      iface.encodeFunctionData("setPrices", [ids, prices])],
    ["addLiquidity",
      selectors["addLiquidity(address,address,uint256,uint256,uint256,uint256,address,uint256)"] +
        enc(["address", "address", "uint256", "uint256", "uint256", "uint256", "address", "uint256"],
          [C.SoulToken, C.TestUSDC, 90n * 10n ** 18n, 270000n * 10n ** 6n, 0, 0, OWNER, 1893456000]),
      iface.encodeFunctionData("addLiquidity",
        [C.SoulToken, C.TestUSDC, 90n * 10n ** 18n, 270000n * 10n ** 6n, 0, 0, OWNER, 1893456000])],
    ["addLiquidityETH",
      selectors["addLiquidityETH(address,uint256,uint256,uint256,address,uint256)"] +
        enc(["address", "uint256", "uint256", "uint256", "address", "uint256"],
          [C.SoulToken, 477100000000000000n, 0, 0, OWNER, 1893456000]),
      iface.encodeFunctionData("addLiquidityETH",
        [C.SoulToken, 477100000000000000n, 0, 0, OWNER, 1893456000])],
    ["approve",
      selectors["approve(address,uint256)"] +
        enc(["address", "uint256"], [C.LuminaRouter, 100000n * 10n ** 18n]),
      iface.encodeFunctionData("approve", [C.LuminaRouter, 100000n * 10n ** 18n])],
    ["getPair",
      selectors["getPair(address,address)"] +
        enc(["address", "address"], [C.TestUSDC, C.TestDAI]),
      iface.encodeFunctionData("getPair", [C.TestUSDC, C.TestDAI])],
    ["markets",
      selectors["markets(uint256)"] + enc(["uint256"], [2]),
      iface.encodeFunctionData("markets", [2])],
  ];
  for (const [name, mine, theirs] of checks) {
    if (mine.toLowerCase() !== theirs.toLowerCase()) {
      throw new Error(`ABI encoding mismatch for ${name}:\n mine   ${mine}\n ethers ${theirs}`);
    }
    console.log(`ABI check ok: ${name}`);
  }
}

const ADDR = {
  SOUL: C.SoulToken, tUSDC: C.TestUSDC, tDAI: C.TestDAI, WETH: C.WETH,
  ROUTER: C.LuminaRouter, FACTORY: C.LuminaFactory, FUTURES: C.LuminaFutures,
  PAIRS: dep.pairs,
};
// Market order must match the LuminaFutures constructor. binance =
// candidate symbols, okxSwap / okxSpot = candidate instIds (gold and
// POL verified live on OKX: XAU-USDT-SWAP, POL-USDT-SWAP).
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
<title>مزامنة أسعار العقود الآجلة وتزويد السيولة — LuminaSouls DEX Robinhood Chain Testnet</title>
<style>*{box-sizing:border-box;min-width:0}html,body{max-width:100vw;overflow-x:hidden}
body{margin:0;font-family:system-ui,sans-serif;background:#150a2e;color:#f5eedd;padding:12px}
main{width:100%;max-width:760px;margin:auto}h1{font-size:clamp(22px,6vw,34px);overflow-wrap:anywhere}
h2{font-size:clamp(18px,5vw,24px);overflow-wrap:anywhere;margin-top:0}
.card{background:#221145;border:1px solid #4a2f7d;border-radius:20px;padding:16px;margin:14px 0;width:100%;overflow:hidden}
.mono{direction:ltr;unicode-bidi:isolate;word-break:break-all;overflow-wrap:anywhere;font-family:ui-monospace,monospace;font-size:13px;white-space:pre-wrap}
button{cursor:pointer;border-radius:14px;border:1px solid rgba(245,196,81,.65);background:#2b1656;color:#f5c451;font-weight:800;font-size:15px;height:54px;min-height:54px;max-height:54px;padding:0 12px;max-width:100%}
button.primary{background:linear-gradient(135deg,#f5c451,#e09a2b);color:#241300;border-color:transparent}
button:disabled{opacity:.45}.wide{width:100%}.muted{color:#c9bce6;line-height:1.7;overflow-wrap:anywhere;word-break:break-word}
#status{word-break:break-all}.err{color:#ff9a9a}.done{color:#7ee2a0}.warn{color:#ffd27e}
#out{max-width:100%;overflow-x:auto}
#copyAll{margin-top:10px}
#jsonBox{display:none;width:100%;max-width:100%;height:180px;margin-top:10px;background:#150a2e;color:#f5eedd;border:1px solid #4a2f7d;border-radius:14px;padding:10px;direction:ltr;text-align:left;font-family:ui-monospace,monospace;font-size:12px}
.actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:16px;width:100%}
.actions button{width:100%;height:54px;min-height:54px;max-height:54px;border-radius:14px;border-width:1px}
.back{position:fixed;inset:0;width:100dvw;height:100dvh;background:rgba(5,2,15,.75);display:none;align-items:center;justify-content:center;padding:12px;z-index:9;overflow:hidden}
.modal{background:#221145;border:1px solid #4a2f7d;border-radius:20px;padding:18px;width:min(460px,calc(100vw - 24px));max-width:calc(100vw - 24px);max-height:calc(100dvh - 24px);overflow-y:auto;margin:auto}
.modal h2{overflow-wrap:anywhere;margin-top:0}
.kv{display:flex;justify-content:space-between;gap:14px;padding:8px 0;border-bottom:1px solid #3a2366;width:100%}
.kv>span:first-child{flex:0 0 auto}.kv>span:last-child{flex:1 1 auto;min-width:0;text-align:left;overflow-wrap:anywhere;word-break:break-all}
.tblwrap{width:100%;max-width:100%;overflow-x:auto;margin:10px 0}
table{width:100%;border-collapse:collapse;direction:ltr;font-family:ui-monospace,monospace;font-size:12px}
th,td{padding:5px 6px;border-bottom:1px solid #3a2366;text-align:right;white-space:nowrap}
th:first-child,td:first-child{text-align:left;font-weight:800}
.big{color:#ff9a9a;font-weight:800}</style></head>
<body><main><h1>مزامنة أسعار العقود الآجلة وتزويد سيولة المسابح</h1>
<div class="card">
<p class="muted">صفحة توقيع واحدة من محفظة المالك
<span class="mono">${OWNER}</span> حصرًا، على شبكة اختبار Robinhood Chain (Chain ID 46630).
فيها قسمين مستقلين، تقدر تنفذ واحد أو الاتنين بأي ترتيب. كل خطوة بتتفحص على السلسلة الأول
وبتتخطى لو اتعملت قبل كده، فإعادة التشغيل آمنة وبتكمل الباقي بس.
التوقيع من محفظتك في المتصفح — الصفحة ما بتطلبش كلمات استرداد ولا مفتاح خاص أبدًا.
في الآخر دوس «انسخ النتيجة» والصقها في الشات.</p>
<button class="primary wide" id="connect">توصيل المحفظة</button>
<a href="https://metamask.app.link/dapp/dex.luminasouls.xyz/sync-futures-liquidity/" style="display:block;text-align:center;margin-top:10px;color:#f5c451;font-weight:800">لو OKX رفضت المعاملة: افتح الصفحة دي جوه MetaMask</a>
<p id="status" class="muted"></p>
<button class="wide" id="copyAll" disabled>انسخ النتيجة</button>
<textarea id="jsonBox" readonly aria-label="النتيجة"></textarea>
<pre id="out" class="mono"></pre></div>

<div class="card"><h2>أ) مزامنة أسعار العقود الآجلة</h2>
<p class="muted">أسعار العقد الحالية أسعار بداية قديمة (BTC ‏97,400) والسوق الحي أقل منها بكتير.
الزرار اللي تحت بيجيب الأسعار الحية للـ20 سوق من Binance (ولو اتحجب من OKX)، يعرض الجدول،
وبمعاملة <span class="mono">setPrices</span> واحدة يحدّث الـ20 كلهم على السعر الحي.
دي مزامنة <b>مرة واحدة</b> بس: الأسعار هتتحرك بعدها تاني، والاستمرارية محتاجة
<span class="mono">futures-price-keeper</span> شغال على طول بمحفظة أوراكل.</p>
<p class="warn"><b>تحذير:</b> تحديث السعر فجأة من السعر القديم للسعر الحي قد يصفّي صفقات مفتوحة
اتفتحت بالسعر القديم (مثلًا لونج BTC بدخول 97,400 والسوق الحي حوالين 47 ألف)،
وقد يفعّل وقف خسارة/جني أرباح. ده السعر الحقيقي، بس اعمله وانت عارف.</p>
<div class="tblwrap" id="priceTable"></div>
<button class="wide" id="refreshPrices" disabled>حدّث جدول الأسعار</button>
<button class="primary wide" id="syncPrices" disabled style="margin-top:10px">زامن أسعار العقود الآجلة دلوقتي</button></div>

<div class="card"><h2>ب) تزويد سيولة المسابح الناقصة</h2>
<p class="muted">أربع خطوات: SOUL/tUSDC لحد 100 SOUL ‏+ 300,000 tUSDC (دلوقتي 10 ‏+ 30,000)،
إنشاء مسبح tUSDC/tDAI من الصفر بـ100,000 ‏+ 100,000 (المسبح مش موجود أصلًا)،
SOUL/WETH ‏+0.5 ETH وSOUL متناسب مع نسبة المسبح الحالية (حوالي 0.477 SOUL)،
وWETH/tUSDC ‏+0.25 ETH وtUSDC متناسب (حوالي 750 tUSDC).
<b>إجمالي ETH ‏0.75 من رصيدك حوالي 0.859، ويفضل حوالي 0.1 للغاز</b> — ما تصرفش ETH قبل ما تخلص.
الموافقات (approve) بتتطلب بس لو مش موجودة، وكل معاملة ليها فريم تأكيد لوحدها.</p>
<button class="primary wide" id="runLiquidity" disabled>زوّد سيولة المسابح الناقصة</button></div>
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
var provider=(window.okxwallet&&window.okxwallet.ethereum)||window.okxwallet||
  (window.ethereum&&window.ethereum.providers&&window.ethereum.providers.find(function(p){return p.isOkxWallet}))||
  window.ethereum;
var SEL=${JSON.stringify(selectors)};
var A=${JSON.stringify(ADDR)};
var MARKETS=${JSON.stringify(MARKETS)};
var ZERO='0x0000000000000000000000000000000000000000';
var account=null, results={}, summary={};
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
function wordAt(hex,i){return hex.slice(2+i*64,2+(i+1)*64)}
async function waitReceipt(hash){
  for(var i=0;i<120;i++){
    var r=await rpc('eth_getTransactionReceipt',[hash]);
    if(r){if(r.status==='0x0')throw new Error('tx reverted '+hash);return r}
    await new Promise(function(res){setTimeout(res,2000)});
  }
  throw new Error('timeout '+hash);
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
  status('أكد المعاملة في المحفظة: '+title);
  log('… '+title);
  // Plain send only: one eth_sendTransaction with the minimal params.
  // The wallet fills gas, nonce and fees and broadcasts itself.
  var hash;
  try{
    hash=await rpc('eth_sendTransaction',[{from:account,to:to,data:data,
      value:'0x'+BigInt(valueWei||0).toString(16)}]);
  }catch(e){
    if(e&&(e.code===4001||/user (rejected|denied|cancel)/i.test(String(e.message||e))))
      throw new Error('رفضت المعاملة في المحفظة: '+title);
    throw new Error(String((e&&e.message)||e)+' — لو OKX لسه بترفض: احذف شبكة Robinhood المخصصة من OKX ووصّل تاني، أو افتح الصفحة جوه MetaMask من الرابط اللي فوق');
  }
  if(!hash)throw new Error('المحفظة ما رجعتش رقم معاملة: '+title);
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
    $('jsonBox').value=JSON.stringify({network:'robinhoodTestnet',chainId:46630,owner:OWNER,transactions:results,summary:summary},null,2)}
}
$('copyAll').onclick=async function(){
  refreshCopy();var text=$('jsonBox').value;
  try{await navigator.clipboard.writeText(text);$('copyAll').textContent='تم النسخ ✓ الصقه في الشات'}
  catch(e){$('jsonBox').style.display='block';$('jsonBox').focus();$('jsonBox').select();try{document.execCommand('copy');$('copyAll').textContent='تم النسخ ✓ الصقه في الشات'}catch(_){$('copyAll').textContent='حدد النص اللي تحت وانسخه'}}
  setTimeout(function(){$('copyAll').textContent='انسخ النتيجة'},4000);
};
function fmtAmt(v,dec){
  var s=v.toString().padStart(dec+1,'0');
  var whole=s.slice(0,s.length-dec),frac=s.slice(s.length-dec).replace(/0+$/,'');
  whole=whole.replace(/\\B(?=(\\d{3})+(?!\\d))/g,',');
  return frac?whole+'.'+frac.slice(0,6):whole;
}
function fmtPrice8(v){
  var n=Number(v)/1e8;
  return n>=100?n.toFixed(2):n>=1?n.toFixed(4):n.toFixed(6);
}
// Decimal string -> 8-decimal BigInt, exact (round half up past 8dp).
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
// Live prices: Binance futures -> Binance spot -> OKX swaps -> OKX
// spot, filling only still-missing markets. Returns symbol->{price,source}.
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
// Contract market price + symbol check (guards against wrong address).
async function contractMarket(id){
  var hex=await ethCall(A.FUTURES,'markets(uint256)',['uint256'],[id]);
  var strOff=Number(BigInt('0x'+wordAt(hex,0)));
  var price=BigInt('0x'+wordAt(hex,1));
  var len=Number(BigInt('0x'+hex.slice(2+strOff*2,2+strOff*2+64)));
  var bytes=hex.slice(2+strOff*2+64,2+strOff*2+64+len*2);
  var symbol='';
  for(var i=0;i<bytes.length;i+=2)symbol+=String.fromCharCode(parseInt(bytes.slice(i,i+2),16));
  return {symbol:symbol,price:price};
}
async function loadPriceRows(){
  var live=await fetchLivePrices();
  var rows=[];
  for(var i=0;i<MARKETS.length;i++){
    var cm=await contractMarket(i);
    if(cm.symbol!==MARKETS[i][0])
      throw new Error('سوق '+i+' على العقد اسمه '+cm.symbol+' مش '+MARKETS[i][0]+' — عنوان العقد غلط؟ وقفنا من غير إرسال');
    var hit=live[MARKETS[i][0]];
    rows.push({id:i,symbol:MARKETS[i][0],contract:cm.price,
      live:hit?toPrice8(hit.price):null,source:hit?hit.source:null});
  }
  return rows;
}
function renderPriceTable(rows){
  var h='<table><tr><th>Market</th><th>Contract</th><th>Live</th><th>Dev</th><th>Source</th></tr>';
  rows.forEach(function(r){
    var dev=r.live===null?'—':(Math.abs(Number(r.live-r.contract))/Number(r.contract)*100).toFixed(2)+'%';
    var big=r.live!==null&&Math.abs(Number(r.live-r.contract))/Number(r.contract)>=0.05;
    h+='<tr><td>'+r.symbol+'</td><td>'+fmtPrice8(r.contract)+'</td><td>'+
      (r.live===null?'—':fmtPrice8(r.live))+'</td><td'+(big?' class="big"':'')+'>'+dev+
      '</td><td>'+(r.source||'MISSING')+'</td></tr>';
  });
  $('priceTable').innerHTML=h+'</table>';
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
    $('syncPrices').disabled=false;$('refreshPrices').disabled=false;$('runLiquidity').disabled=false;
    var oracleHex=await ethCall(A.FUTURES,'isOracle(address)',['address'],[OWNER]);
    if(BigInt(oracleHex)===0n)log('تنبيه: محفظة المالك مش أوراكل على عقد العقود الآجلة — مزامنة الأسعار هتترفض من العقد','err');
    try{renderPriceTable(await loadPriceRows())}
    catch(e){log('جدول الأسعار ما اتحملش: '+e.message,'warn')}
  }catch(e){status(e.message,'err')}
};
$('refreshPrices').onclick=async function(){
  $('refreshPrices').disabled=true;
  try{renderPriceTable(await loadPriceRows());status('اتحدث جدول الأسعار ✓','done')}
  catch(e){status(e.message,'err')}
  $('refreshPrices').disabled=false;
};
$('syncPrices').onclick=async function(){
  $('syncPrices').disabled=true;
  try{
    status('بنجيب الأسعار الحية وأسعار العقد…');
    var rows=await loadPriceRows();
    renderPriceTable(rows);
    var missing=rows.filter(function(r){return r.live===null});
    if(missing.length)
      throw new Error('مفيش سعر حي لـ '+missing.map(function(r){return r.symbol}).join(', ')+' من Binance ولا OKX — ما بعتنا حاجة، حاول تاني');
    var btc=rows[0];
    var detail='معاملة setPrices واحدة تحدّث الـ20 سوق على السعر الحي. مثال BTC: من '+
      fmtPrice8(btc.contract)+' إلى '+fmtPrice8(btc.live)+' ('+btc.source+'). '+
      'تحذير: القفزة دي قد تصفّي صفقات مفتوحة بالسعر القديم (لونج BTC بدخول 97,400 مثلًا) وقد تفعّل وقف خسارة/جني أرباح.';
    await send('مزامنة أسعار العقود الآجلة (setPrices للـ20)',A.FUTURES,
      encSetPrices(rows.map(function(r){return r.id}),rows.map(function(r){return r.live})),0,detail);
    var after=await loadPriceRows();
    renderPriceTable(after);
    summary.futuresPrices=after.map(function(r){
      return {symbol:r.symbol,contractPrice:fmtPrice8(r.contract),source:r.source}});
    refreshCopy();
    status('اتزامنت أسعار العقود الآجلة على الحي ✓ دي مزامنة مرة واحدة — الاستمرارية محتاجة keeper شغال. دوس «انسخ النتيجة»','done');
  }catch(e){refreshCopy();status(e.message,'err');log('✗ '+e.message,'err')}
  $('syncPrices').disabled=false;
};
async function approveIfNeeded(title,token,spender,amount){
  var cur=await uintCall(token,'allowance(address,address)',['address','address'],[OWNER,spender]);
  if(cur>=BigInt(amount)){log('تخطي (موافقة موجودة): '+title);return}
  await call(title,token,'approve(address,uint256)',['address','uint256'],[spender,amount]);
}
// Reserves mapped to (tokenA, tokenB) order via token0().
async function reservesFor(pair,tokenA,tokenB){
  var t0hex=await ethCall(pair,'token0()',[],[]);
  var t0='0x'+t0hex.slice(-40);
  var res=await ethCall(pair,'getReserves()',[],[]);
  var r0=BigInt('0x'+wordAt(res,0)),r1=BigInt('0x'+wordAt(res,1));
  return t0.toLowerCase()===tokenA.toLowerCase()?{a:r0,b:r1}:{a:r1,b:r0};
}
function deadline(){return Math.floor(Date.now()/1000)+3600}
// Liquidity plan: read every pool first, decide skip/amounts, then
// ONE approve per token for the total needed (allowance is consumed
// step by step), then the adds. Each add re-checks reserves before
// sending, so a re-run after a partial failure only does what is left.
async function planPair(label,pair,tokenA,decA,nameA,targetA,tokenB,decB,nameB,targetB){
  var r=pair===ZERO?{a:0n,b:0n}:await reservesFor(pair,tokenA,tokenB);
  log(label+' دلوقتي: '+fmtAmt(r.a,decA)+' '+nameA+' / '+fmtAmt(r.b,decB)+' '+nameB+
      (pair===ZERO?' (المسبح مش موجود، هيتنشئ)':''));
  var step={kind:'pair',label:label,pair:pair,tokenA:tokenA,decA:decA,nameA:nameA,targetA:targetA,
    tokenB:tokenB,decB:decB,nameB:nameB,targetB:targetB,skip:false,needA:0n,needB:0n};
  if(r.a>=targetA&&r.b>=targetB){step.skip=true;log('تخطي: '+label+' وصل للهدف أصلًا');return step}
  step.needA=targetA>r.a?targetA-r.a:0n;
  step.needB=targetB>r.b?targetB-r.b:0n;
  if(step.needA===0n)step.needA=r.b>0n?(step.needB*r.a)/r.b+1n:(step.needB*targetA)/targetB+1n;
  if(step.needB===0n)step.needB=r.a>0n?(step.needA*r.b)/r.a+1n:(step.needA*targetB)/targetA+1n;
  return step;
}
async function planEthPair(label,pair,token,dec,name,ethAdd,skipWethAtLeast){
  var r=await reservesFor(pair,token,A.WETH);
  log(label+' دلوقتي: '+fmtAmt(r.a,dec)+' '+name+' / '+fmtAmt(r.b,18)+' WETH');
  var step={kind:'eth',label:label,pair:pair,token:token,dec:dec,name:name,
    ethAdd:ethAdd,skipWethAtLeast:skipWethAtLeast,skip:false,desired:0n};
  if(r.b>=skipWethAtLeast){step.skip=true;
    log('تخطي: '+label+' اتزوّد قبل كده (احتياطي WETH '+fmtAmt(r.b,18)+')');return step}
  // Token desired proportional to current reserves (+0.1% buffer so
  // the full ETH side is used; router takes the exact proportional
  // token amount, ~0.477 SOUL / ~750 tUSDC at current reserves).
  step.desired=r.b>0n?(ethAdd*r.a*1001n)/(r.b*1000n)+1n:ethAdd;
  return step;
}
async function execPair(step){
  var pair=step.pair;
  if(pair===ZERO){
    var ph=await ethCall(A.FACTORY,'getPair(address,address)',['address','address'],[step.tokenA,step.tokenB]);
    pair='0x'+ph.slice(-40);
  }
  if(pair!==ZERO){
    var r=await reservesFor(pair,step.tokenA,step.tokenB);
    if(r.a>=step.targetA&&r.b>=step.targetB){log('تخطي: '+step.label+' وصل للهدف');return r}
  }
  await call('سيولة '+step.label+': +'+fmtAmt(step.needA,step.decA)+' '+step.nameA+' +'+fmtAmt(step.needB,step.decB)+' '+step.nameB,
    A.ROUTER,'addLiquidity(address,address,uint256,uint256,uint256,uint256,address,uint256)',
    ['address','address','uint256','uint256','uint256','uint256','address','uint256'],
    [step.tokenA,step.tokenB,step.needA.toString(),step.needB.toString(),0,0,OWNER,deadline()],0,
    'إضافة سيولة لمسبح '+step.label+' لحد الهدف '+fmtAmt(step.targetA,step.decA)+' '+step.nameA+' / '+fmtAmt(step.targetB,step.decB)+' '+step.nameB+'.');
  if(pair===ZERO){
    var ph2=await ethCall(A.FACTORY,'getPair(address,address)',['address','address'],[step.tokenA,step.tokenB]);
    pair='0x'+ph2.slice(-40);
    log(step.label+' اتنشئ: '+pair);
    summary[step.label+'Pair']=pair;
  }
  var after=await reservesFor(pair,step.tokenA,step.tokenB);
  log(step.label+' بعد الإضافة: '+fmtAmt(after.a,step.decA)+' '+step.nameA+' / '+fmtAmt(after.b,step.decB)+' '+step.nameB);
  if(after.a<step.targetA||after.b<step.targetB)
    log('تنبيه: '+step.label+' لسه تحت الهدف (نسبة الاحتياطي اتحركت) — شغّل تاني وهيكمل الناقص بس','warn');
  return after;
}
async function execEthPair(step){
  var r=await reservesFor(step.pair,step.token,A.WETH);
  if(r.b>=step.skipWethAtLeast){log('تخطي: '+step.label+' اتزوّد قبل كده');return r}
  var bal=BigInt(await readRpc('eth_getBalance',[account,'latest']));
  if(bal<step.ethAdd+5000000000000000n)
    throw new Error('رصيد ETH ('+fmtAmt(bal,18)+') مش مكفي '+fmtAmt(step.ethAdd,18)+' ETH لخطوة '+step.label+' + غاز — وقفنا هنا، واللي اتعمل قبل كده محفوظ في النتيجة');
  await call('سيولة '+step.label+': +'+fmtAmt(step.ethAdd,18)+' ETH +حوالي '+fmtAmt(step.desired,step.dec)+' '+step.name,
    A.ROUTER,'addLiquidityETH(address,uint256,uint256,uint256,address,uint256)',
    ['address','uint256','uint256','uint256','address','uint256'],
    [step.token,step.desired.toString(),0,0,OWNER,deadline()],step.ethAdd.toString(),
    'إضافة '+fmtAmt(step.ethAdd,18)+' ETH لمسبح '+step.label+' و'+step.name+' متناسب مع نسبة المسبح الحالية (حوالي '+fmtAmt(step.desired,step.dec)+' '+step.name+'، والراوتر بياخد المتناسب بالظبط).');
  var after=await reservesFor(step.pair,step.token,A.WETH);
  log(step.label+' بعد الإضافة: '+fmtAmt(after.a,step.dec)+' '+step.name+' / '+fmtAmt(after.b,18)+' WETH');
  return after;
}
$('runLiquidity').onclick=async function(){
  $('runLiquidity').disabled=true;
  try{
    var bal=BigInt(await readRpc('eth_getBalance',[account,'latest']));
    log('رصيد ETH دلوقتي: '+fmtAmt(bal,18)+' — خطوات ETH محتاجة 0.75 إجمالًا لو لسه ما اتعملتش، ويفضل حوالي 0.1 للغاز');
    var ph=await ethCall(A.FACTORY,'getPair(address,address)',['address','address'],[A.tUSDC,A.tDAI]);
    var steps=[
      await planPair('SOUL/tUSDC',A.PAIRS['SOUL/tUSDC'],
        A.SOUL,18,'SOUL',100n*10n**18n,A.tUSDC,6,'tUSDC',300000n*10n**6n),
      await planPair('tUSDC/tDAI','0x'+ph.slice(-40),
        A.tUSDC,6,'tUSDC',100000n*10n**6n,A.tDAI,18,'tDAI',100000n*10n**18n),
      await planEthPair('SOUL/WETH',A.PAIRS['SOUL/WETH'],
        A.SOUL,18,'SOUL',500000000000000000n,550000000000000000n),
      await planEthPair('WETH/tUSDC',A.PAIRS['WETH/tUSDC'],
        A.tUSDC,6,'tUSDC',250000000000000000n,250000000000000000n)
    ];
    // One approve per token for the total of the remaining steps.
    var totals={},names={};
    names[A.SOUL]='SOUL';names[A.tUSDC]='tUSDC';names[A.tDAI]='tDAI';
    steps.forEach(function(st){
      if(st.skip)return;
      if(st.kind==='pair'){
        totals[st.tokenA]=(totals[st.tokenA]||0n)+st.needA;
        totals[st.tokenB]=(totals[st.tokenB]||0n)+st.needB;
      }else totals[st.token]=(totals[st.token]||0n)+st.desired;
    });
    for(var token in totals)
      await approveIfNeeded('موافقة '+names[token]+' للراوتر (إجمالي السيولة)',token,A.ROUTER,totals[token].toString());
    var finals={};
    for(var i=0;i<steps.length;i++){
      var st=steps[i];
      if(st.skip)continue;
      finals[st.label]=st.kind==='pair'?await execPair(st):await execEthPair(st);
    }
    // Final reserves for the copyable summary (fresh reads).
    var f1=await reservesFor(A.PAIRS['SOUL/tUSDC'],A.SOUL,A.tUSDC);
    summary['SOUL/tUSDC']={SOUL:fmtAmt(f1.a,18),tUSDC:fmtAmt(f1.b,6)};
    var ph3=await ethCall(A.FACTORY,'getPair(address,address)',['address','address'],[A.tUSDC,A.tDAI]);
    var daiPair='0x'+ph3.slice(-40);
    if(daiPair!==ZERO){
      var f2=await reservesFor(daiPair,A.tUSDC,A.tDAI);
      summary['tUSDC/tDAI']={pair:daiPair,tUSDC:fmtAmt(f2.a,6),tDAI:fmtAmt(f2.b,18)};
    }
    var f3=await reservesFor(A.PAIRS['SOUL/WETH'],A.SOUL,A.WETH);
    summary['SOUL/WETH']={SOUL:fmtAmt(f3.a,18),WETH:fmtAmt(f3.b,18)};
    var f4=await reservesFor(A.PAIRS['WETH/tUSDC'],A.tUSDC,A.WETH);
    summary['WETH/tUSDC']={tUSDC:fmtAmt(f4.a,6),WETH:fmtAmt(f4.b,18)};
    var balAfter=BigInt(await readRpc('eth_getBalance',[account,'latest']));
    summary.ethBalanceAfter=fmtAmt(balAfter,18);
    refreshCopy();
    status('خلص تزويد السيولة ✓ رصيد ETH فاضل '+fmtAmt(balAfter,18)+' — دوس «انسخ النتيجة» وابعه في الشات','done');
  }catch(e){refreshCopy();status(e.message+' — دوس «انسخ النتيجة» وابعت اللي اتعمل، وإعادة التشغيل بتكمل الباقي بس','err');log('✗ '+e.message,'err')}
  $('runLiquidity').disabled=false;
};
</script></body></html>
`;

const outDir = path.join(root, "sync-futures-liquidity");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "index.html"), html);
console.log("wrote sync-futures-liquidity/index.html", html.length, "bytes");
