// Builds deploy-robinhood/index.html: a self-contained browser page that
// deploys ALL LuminaSouls DEX contracts to Robinhood Chain testnet
// (chainId 46630) signed by the owner wallet in the browser. No CDN, no
// external libs: raw JSON-RPC via window.ethereum + manual ABI encoding.
// Bytecode comes from contracts/artifacts (run `npx hardhat compile` first).
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "contracts", "package.json"));
const { ethers } = require("ethers");

const NAMES = [
  "WETH", "SoulToken", "TestUSDC", "TestToken", "LuminaFactory", "LuminaRouter",
  "LuminaPoints", "LuminaStaking", "DailyCheckIn", "Faucet", "TokenFactory",
  "LpLocker", "Launchpad", "Moderation", "ConfiscationEscrow", "LuminaBadges",
  "FaucetV2", "MintableTestToken", "LuminaFutures",
];
function findArtifact(name) {
  const base = path.join(root, "contracts", "artifacts", "contracts");
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { const r = walk(p); if (r) return r; }
      else if (e.name === name + ".json") return p;
    }
  };
  const p = walk(base);
  if (!p) throw new Error("artifact not found: " + name);
  return JSON.parse(fs.readFileSync(p, "utf8"));
}
const bytecode = {};
for (const n of NAMES) bytecode[n] = findArtifact(n).bytecode;

const SIGS = [
  "setFeeTo(address)", "setSoulToken(address)", "setReporter(address,bool)",
  "setMinter(address,bool)", "setPointsConfig(address,address)",
  "setModeration(address)", "setEscrow(address)", "setSeizor(address,bool)",
  "setFlagger(address,bool)", "setUnbanner(address,bool)",
  "setConfig(address,address,address,address,address,address)",
  "createBadge(string,string,string,bytes32,uint8,uint256,uint256,uint256,uint256,uint256,bool)",
  "setTokenAmount(address,uint256)", "setToken(address,uint256,bool)",
  "setPointsContract(address)", "createPair(address,address)",
  "getPair(address,address)", "approve(address,uint256)",
  "addLiquidityETH(address,uint256,uint256,uint256,address,uint256)",
  "addLiquidity(address,address,uint256,uint256,uint256,uint256,address,uint256)",
  "transfer(address,uint256)", "fundRewards(uint256)", "feeBps()",
];
const selectors = {};
for (const s of SIGS) selectors[s] = ethers.id(s).slice(0, 10);

const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>نشر كل العقود — LuminaSouls DEX Robinhood Chain Testnet</title>
<style>*{box-sizing:border-box;min-width:0}html,body{max-width:100vw;overflow-x:hidden}
body{margin:0;font-family:system-ui,sans-serif;background:#150a2e;color:#f5eedd;padding:12px}
main{width:100%;max-width:760px;margin:auto}h1{font-size:clamp(22px,6vw,34px);overflow-wrap:anywhere}
.card{background:#221145;border:1px solid #4a2f7d;border-radius:20px;padding:16px;margin:14px 0;width:100%;overflow:hidden}
.mono{direction:ltr;unicode-bidi:isolate;word-break:break-all;overflow-wrap:anywhere;font-family:ui-monospace,monospace;font-size:13px;white-space:pre-wrap}
button{cursor:pointer;border-radius:14px;border:1px solid rgba(245,196,81,.65);background:#2b1656;color:#f5c451;font-weight:800;font-size:15px;height:54px;min-height:54px;max-height:54px;padding:0 12px;max-width:100%}
button.primary{background:linear-gradient(135deg,#f5c451,#e09a2b);color:#241300;border-color:transparent}
button:disabled{opacity:.45}.wide{width:100%}.muted{color:#c9bce6;line-height:1.7;overflow-wrap:anywhere;word-break:break-word}
#status{word-break:break-all}.err{color:#ff9a9a}.done{color:#7ee2a0}
#out{max-width:100%;overflow-x:auto}
#copyAll{margin-top:10px}
#jsonBox{display:none;width:100%;max-width:100%;height:180px;margin-top:10px;background:#150a2e;color:#f5eedd;border:1px solid #4a2f7d;border-radius:14px;padding:10px;direction:ltr;text-align:left;font-family:ui-monospace,monospace;font-size:12px}
.actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:16px;width:100%}
.actions button{width:100%;height:54px;min-height:54px;max-height:54px;border-radius:14px;border-width:1px}
.back{position:fixed;inset:0;width:100dvw;height:100dvh;background:rgba(5,2,15,.75);display:none;align-items:center;justify-content:center;padding:12px;z-index:9;overflow:hidden}
.modal{background:#221145;border:1px solid #4a2f7d;border-radius:20px;padding:18px;width:min(460px,calc(100vw - 24px));max-width:calc(100vw - 24px);max-height:calc(100dvh - 24px);overflow-y:auto;margin:auto}
.modal h2{overflow-wrap:anywhere;margin-top:0}
.kv{display:flex;justify-content:space-between;gap:14px;padding:8px 0;border-bottom:1px solid #3a2366;width:100%}
.kv>span:first-child{flex:0 0 auto}.kv>span:last-child{flex:1 1 auto;min-width:0;text-align:left;overflow-wrap:anywhere;word-break:break-all}</style></head>
<body><main><h1>نشر كل عقود LuminaSouls DEX</h1><div class="card">
<p class="muted">بينشر كل عقود المنصة (التبديل والمسابح والتخزين والنقاط والتسجيل اليومي والإطلاق والإشراف والشارات والصنبور 0.01 SOUL كل 24 ساعة والعقود الآجلة 20 سوقًا برافعة 150x وصنبور 1000 USDT يوميًا) مع بذرة السيولة وتمويل الصنبور والتخزين، على شبكة اختبار Robinhood Chain (Chain ID 46630)، من محفظة المالك
<span class="mono">0x42633262a611ca54ef0c1b984fe822cb9a3af38c</span> حصرًا.
لازم المحفظة يكون فيها ETH تجريبي: بذرة السيولة 0.1 ETH + غاز بسيط. الصنبور الرسمي:
<a href="https://faucet.testnet.chain.robinhood.com" target="_blank" rel="noopener noreferrer" style="color:#f5c451">faucet.testnet.chain.robinhood.com</a>.
التوقيع من محفظتك في المتصفح — الصفحة ما بتطلبش كلمات استرداد ولا مفتاح خاص أبدًا. في الآخر دوس «انسخ كل العناوين» والصقه في الشات، ولو حصل خطأ في النص الزر بيبقى شغال باللي اتنشر.</p>
<button class="primary wide" id="connect">توصيل المحفظة</button>
<a href="https://metamask.app.link/dapp/dex.luminasouls.xyz/deploy-robinhood/" style="display:block;text-align:center;margin-top:10px;color:#f5c451;font-weight:800">لو OKX رفضت المعاملة: افتح الصفحة دي جوه MetaMask</a>
<p id="status" class="muted"></p>
<button class="primary wide" id="run" disabled>انشر الكل</button>
<button class="wide" id="copyAll" disabled>انسخ كل العناوين</button>
<textarea id="jsonBox" readonly aria-label="كل العناوين"></textarea>
<pre id="out" class="mono"></pre></div></main>
<div class="back" id="back"><div class="modal"><h2 id="mTitle"></h2>
<div class="kv"><span>من</span><span class="mono" id="mFrom"></span></div>
<div class="kv"><span>الشبكة</span><span>Robinhood Chain Testnet (46630)</span></div>
<div class="actions"><button id="mReject">رفض</button><button class="primary" id="mConfirm">تأكيد</button></div>
</div></div>
<script>'use strict';
var OWNER='0x42633262a611ca54ef0c1b984fe822cb9a3af38c';
var CHAIN_HEX='0xb626';
var RPC_URL='https://rpc.testnet.chain.robinhood.com';
var RPC_FALLBACK='https://robinhood-testnet.drpc.org';
// OKX in-app browser: prefer its injected provider explicitly.
var provider=(window.okxwallet&&window.okxwallet.ethereum)||window.okxwallet||
  (window.ethereum&&window.ethereum.providers&&window.ethereum.providers.find(function(p){return p.isOkxWallet}))||
  window.ethereum;
var BC=${JSON.stringify(bytecode)};
var SEL=${JSON.stringify(selectors)};
var A={}, PAIRS={}, account=null, deploymentBlock=null;
function allJson(){return JSON.stringify({network:'robinhoodTestnet',chainId:46630,deployer:OWNER,deploymentBlock:deploymentBlock,timestamp:new Date().toISOString(),contracts:A,pairs:PAIRS,feeTo:OWNER},null,2)}
function refreshCopy(){var has=Object.keys(A).length>0;$('copyAll').disabled=!has;if(has){$('jsonBox').style.display='block';$('jsonBox').value=allJson()}}
var $=function(id){return document.getElementById(id)};
function log(t,cls){var o=$('out');o.textContent+=t+'\\n';if(cls)o.className='mono '+cls}
function status(t,cls){$('status').textContent=t;$('status').className='muted '+(cls||'')}
function pad(h){return h.padStart(64,'0')}
function encVal(t,v){
  if(t==='address')return pad(v.toLowerCase().replace('0x',''));
  if(t==='bool')return pad(v?'1':'0');
  if(t==='bytes32')return v.replace('0x','').padEnd(64,'0');
  if(t.indexOf('uint')===0)return pad(BigInt(v).toString(16));
  throw new Error('type '+t);
}
function enc(types,vals){
  var head='',tail='',off=types.length*32;
  for(var i=0;i<types.length;i++){
    if(types[i]==='string'){
      var bytes=new TextEncoder().encode(vals[i]);
      var hex='';bytes.forEach(function(b){hex+=b.toString(16).padStart(2,'0')});
      head+=pad(off.toString(16));
      var chunk=pad(bytes.length.toString(16))+hex.padEnd(Math.ceil(hex.length/64)*64,'0');
      tail+=chunk;off+=chunk.length/2;
    }else head+=encVal(types[i],vals[i]);
  }
  return head+tail;
}
function callData(sig,types,vals){return SEL[sig]+enc(types,vals)}
async function rpc(method,params){return provider.request({method:method,params:params})}
// Read-only calls go straight to the official RPC (CORS-open). OKX's own
// backend cannot simulate/fetch tx data for this custom chain and cancels
// with "Transaction data is unavailable" when it has to estimate gas itself,
// so we estimate here and hand OKX a fully-specified transaction.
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
async function waitReceipt(hash){
  for(var i=0;i<120;i++){
    var r=await readRpc('eth_getTransactionReceipt',[hash]);
    if(r){if(r.status==='0x0')throw new Error('tx reverted '+hash);return r}
    await new Promise(function(res){setTimeout(res,2000)});
  }
  throw new Error('timeout '+hash);
}
function confirmStep(title){
  return new Promise(function(resolve){
    $('mTitle').textContent=title;$('mFrom').textContent=account;$('back').style.display='flex';
    $('mConfirm').onclick=function(){$('back').style.display='none';resolve(true)};
    $('mReject').onclick=function(){$('back').style.display='none';resolve(false)};
  });
}
async function send(title,to,data,value){
  if(!(await confirmStep(title)))throw new Error('رفض المستخدم: '+title);
  // NOTE: no chainId field here — eth_sendTransaction params do not include
  // it (EIP-1193), and strict wallets (OKX on custom chains) reject the
  // whole request as "Transaction data is unavailable" when it is present.
  var base={from:account,data:data,
    value:'0x'+BigInt(value||0).toString(16)};
  if(to)base.to=to;
  // Preflight on the official RPC: surface reverts before the wallet opens,
  // and get explicit gas + gasPrice + nonce so OKX never has to
  // fetch/simulate tx data for chain 46630 itself (its backend cannot, and
  // that is what produced "Transaction data is unavailable" / "Network
  // error" / cancelled transactions in OKX even with gas supplied).
  var est=BigInt(await directRpc('eth_estimateGas',[base]));
  var gas='0x'+(est*130n/100n+21000n).toString(16);
  var gp=BigInt(await directRpc('eth_gasPrice',[]));
  if(gp<10000000n)gp=10000000n; // 0.01 gwei floor, the testnet flat price
  var gasPrice='0x'+(gp*120n/100n).toString(16);
  var nonce=await directRpc('eth_getTransactionCount',[account,'pending']);
  function isUserReject(e){return e&&(e.code===4001||/user (rejected|denied|cancel)/i.test(String(e.message||e)))}
  function isRetryable(e){
    var msg=String((e&&e.message)||e);
    return !isUserReject(e)&&(/unavailable|network|internal|not supported|unsupported|method not found|32601|32603|503|timeout/i.test(msg)||(e&&(e.code===-32603||e.code===-32601||e.code===4200)));
  }
  var hash=null,lastErr=null;
  // Route 1 (the alternative that bypasses OKX's broken custom-chain
  // backend entirely): ask the wallet only to SIGN the fully-specified tx
  // (eth_signTransaction, chainId belongs here), then broadcast the signed
  // raw tx ourselves through the official RPC. OKX never has to fetch tx
  // data, estimate, simulate, or broadcast on chain 46630.
  try{
    var signed=await rpc('eth_signTransaction',[Object.assign({},base,
      {gas:gas,gasPrice:gasPrice,nonce:nonce,chainId:CHAIN_HEX})]);
    if(typeof signed!=='string'||!/^0x[0-9a-fA-F]+$/.test(signed))throw new Error('wallet returned no signed tx');
    hash=await directRpc('eth_sendRawTransaction',[signed]);
    log('اتوقعت في المحفظة واتذاعت من الصفحة عبر RPC الرسمي');
  }catch(e){
    lastErr=e;
    if(!isRetryable(e))throw e;
    log('التوقيع المباشر مش متاح في المحفظة دي ('+String((e&&e.message)||e)+') — بجرب الإرسال العادي، أكد في المحفظة','err');
  }
  // Route 2: plain eth_sendTransaction variants (no chainId field), each
  // fully specified with nonce+gas so the wallet fetches nothing itself.
  // A fallback only runs when the wallet errored before returning a hash
  // with a data/network/internal error — never after a user rejection, so
  // nothing can be sent twice by accident.
  if(!hash){
    var attempts=[
      Object.assign({},base,{gas:gas,gasPrice:gasPrice,nonce:nonce}),
      Object.assign({},base,{gas:gas,nonce:nonce,maxFeePerGas:'0x'+(gp*240n/100n).toString(16),maxPriorityFeePerGas:'0x0'}),
      Object.assign({},base,{gas:gas,nonce:nonce}),
      base
    ];
    for(var i=0;i<attempts.length;i++){
      try{hash=await rpc('eth_sendTransaction',[attempts[i]]);break}
      catch(e){
        lastErr=e;
        if(!isRetryable(e)||i===attempts.length-1)throw new Error(String((e&&e.message)||e)+' — لو OKX لسه بترفض: احذف شبكة Robinhood المخصصة من OKX ووصّل تاني، أو افتح الصفحة جوه MetaMask من الرابط اللي فوق');
        log('المحفظة رفضت الصيغة '+(i+1)+' ('+String((e&&e.message)||e)+') — بجرب صيغة تانية، أكد في المحفظة','err');
      }
    }
  }
  if(!hash)throw lastErr||new Error('no tx hash');
  log(title+' … '+hash);
  var r=await waitReceipt(hash);
  log('✓ '+title,'done');
  return r;
}
async function deploy(key,name,types,vals){
  var r=await send('نشر '+key,null,BC[name]+enc(types,vals),0);
  A[key]=r.contractAddress;log(key+' = '+A[key]);refreshCopy();return A[key];
}
async function call(title,to,sig,types,vals,value){
  return send(title,to,callData(sig,types,vals),value||0);
}
var E18=function(x){return (BigInt(Math.round(x*1e6))*10n**12n).toString()};
var U6=function(x){return (BigInt(x)*10n**6n).toString()};
var U8=function(x){return (BigInt(Math.round(x*1e4))*10n**4n).toString()};
$('copyAll').onclick=async function(){
  refreshCopy();var text=$('jsonBox').value;
  try{await navigator.clipboard.writeText(text);$('copyAll').textContent='تم النسخ ✓ الصقه في الشات'}
  catch(e){$('jsonBox').style.display='block';$('jsonBox').focus();$('jsonBox').select();try{document.execCommand('copy');$('copyAll').textContent='تم النسخ ✓ الصقه في الشات'}catch(_){$('copyAll').textContent='حدد النص اللي تحت وانسخه'}}
  setTimeout(function(){$('copyAll').textContent='انسخ كل العناوين'},4000);
};
$('connect').onclick=async function(){
  try{
    if(!provider)throw new Error('مفيش محفظة في المتصفح');
    var accs=await rpc('eth_requestAccounts',[]);
    account=accs[0];
    // Propose the official chain config first (fixes a stored wrong RPC in
    // OKX), then switch. Either step may already be satisfied.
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
    $('run').disabled=false;
  }catch(e){status(e.message,'err')}
};
$('run').onclick=async function(){
  $('run').disabled=true;
  try{
    deploymentBlock=parseInt(await readRpc('eth_blockNumber',[]),16);
    await deploy('WETH','WETH',[],[]);
    await deploy('SoulToken','SoulToken',['address'],[OWNER]);
    await deploy('TestUSDC','TestUSDC',['address'],[OWNER]);
    await deploy('TestUSDT','TestToken',['string','string','uint8','uint256','address'],['Test Tether USD','tUSDT',6,U6(100000000),OWNER]);
    await deploy('TestDAI','TestToken',['string','string','uint8','uint256','address'],['Test Dai','tDAI',18,E18(100000000),OWNER]);
    await deploy('TestWBTC','TestToken',['string','string','uint8','uint256','address'],['Test Wrapped Bitcoin','tWBTC',8,U8(21000000),OWNER]);
    await deploy('TestLINK','TestToken',['string','string','uint8','uint256','address'],['Test Chainlink','tLINK',18,E18(100000000),OWNER]);
    await deploy('LuminaFactory','LuminaFactory',['address'],[OWNER]);
    await deploy('LuminaRouter','LuminaRouter',['address','address'],[A.LuminaFactory,A.WETH]);
    await deploy('LuminaPoints','LuminaPoints',['address'],[OWNER]);
    await deploy('LuminaStaking','LuminaStaking',['address','address','address'],[A.SoulToken,A.LuminaPoints,OWNER]);
    await deploy('DailyCheckIn','DailyCheckIn',['address','address'],[A.LuminaPoints,OWNER]);
    await deploy('Faucet','Faucet',['address','address','address','uint256','uint256','uint256'],[OWNER,A.SoulToken,A.TestUSDC,E18(0.01),0,86400]);
    await deploy('TokenFactory','TokenFactory',['address','address'],[OWNER,OWNER]);
    await deploy('LpLocker','LpLocker',[],[]);
    await deploy('Launchpad','Launchpad',['address','address','address','address','address','address'],[A.LuminaFactory,A.LuminaRouter,A.WETH,A.LpLocker,OWNER,OWNER]);
    await deploy('Moderation','Moderation',['address'],[OWNER]);
    await deploy('ConfiscationEscrow','ConfiscationEscrow',['address','address','address','address','address'],[OWNER,OWNER,A.LuminaPoints,A.Moderation,A.SoulToken]);
    await deploy('LuminaBadges','LuminaBadges',['address','address'],[OWNER,OWNER]);
    await deploy('FaucetV2','FaucetV2',['address','uint256'],[OWNER,86400]);
    await deploy('FuturesUSDT','MintableTestToken',['string','string','uint8','uint256','address'],['Futures USDT','fUSDT',6,0,OWNER]);
    await deploy('LuminaFutures','LuminaFutures',['address','address'],[A.FuturesUSDT,OWNER]);
    // wiring
    await call('رسوم التداول للمالك',A.LuminaFactory,'setFeeTo(address)',['address'],[OWNER]);
    await call('عملة الرسوم SOUL',A.LuminaRouter,'setSoulToken(address)',['address'],[A.SoulToken]);
    await call('الراوتر مبلغ نقاط',A.LuminaPoints,'setReporter(address,bool)',['address','bool'],[A.LuminaRouter,true]);
    await call('التخزين ساك نقاط',A.LuminaPoints,'setMinter(address,bool)',['address','bool'],[A.LuminaStaking,true]);
    await call('التسجيل اليومي ساك نقاط',A.LuminaPoints,'setMinter(address,bool)',['address','bool'],[A.DailyCheckIn,true]);
    await call('إعداد نقاط الراوتر',A.LuminaRouter,'setPointsConfig(address,address)',['address','address'],[A.LuminaPoints,A.TestUSDC]);
    var modded=['LuminaRouter','LuminaPoints','LuminaStaking','DailyCheckIn','Faucet','TokenFactory','Launchpad'];
    for(var i=0;i<modded.length;i++)await call('إشراف على '+modded[i],A[modded[i]],'setModeration(address)',['address'],[A.Moderation]);
    var seizors=['LuminaPoints','LuminaStaking','Launchpad'];
    for(var j=0;j<seizors.length;j++){
      await call('احتجاز في '+seizors[j],A[seizors[j]],'setEscrow(address)',['address'],[A.ConfiscationEscrow]);
      await call('مصادر '+seizors[j],A.ConfiscationEscrow,'setSeizor(address,bool)',['address','bool'],[A[seizors[j]],true]);
    }
    await call('معلم النقاط',A.Moderation,'setFlagger(address,bool)',['address','bool'],[A.LuminaPoints,true]);
    await call('معلم الصنبور',A.Moderation,'setFlagger(address,bool)',['address','bool'],[A.Faucet,true]);
    await call('فك حظر الاحتجاز',A.Moderation,'setUnbanner(address,bool)',['address','bool'],[A.ConfiscationEscrow,true]);
    await call('إعداد الشارات',A.LuminaBadges,'setConfig(address,address,address,address,address,address)',
      ['address','address','address','address','address','address'],
      [A.LuminaPoints,A.DailyCheckIn,A.LuminaStaking,A.Launchpad,A.Moderation,OWNER]);
    await call('شارة اليوم الأول',A.LuminaBadges,
      'createBadge(string,string,string,bytes32,uint8,uint256,uint256,uint256,uint256,uint256,bool)',
      ['string','string','string','bytes32','uint8','uint256','uint256','uint256','uint256','uint256','bool'],
      ['First Day / اليوم الأول','Checked in for the first time on LuminaSouls DEX. / أول تسجيل دخول يومي في منصة LuminaSouls.',
       'https://luminasouls.xyz/badges/first-day.webp','0x'+'0'.repeat(64),7,1,E18(0.001),0,0,0,true]);
    await call('صنبور tUSDT',A.Faucet,'setTokenAmount(address,uint256)',['address','uint256'],[A.TestUSDT,U6(1000)]);
    await call('صنبور tDAI',A.Faucet,'setTokenAmount(address,uint256)',['address','uint256'],[A.TestDAI,E18(1000)]);
    await call('صنبور tWBTC',A.Faucet,'setTokenAmount(address,uint256)',['address','uint256'],[A.TestWBTC,U8(0.01)]);
    await call('صنبور tLINK',A.Faucet,'setTokenAmount(address,uint256)',['address','uint256'],[A.TestLINK,E18(50)]);
    await call('صنبور V2: ‏0.01 SOUL',A.FaucetV2,'setToken(address,uint256,bool)',['address','uint256','bool'],[A.SoulToken,E18(0.01),false]);
    await call('الفيوتشر ساك fUSDT',A.FuturesUSDT,'setMinter(address,bool)',['address','bool'],[A.LuminaFutures,true]);
    await call('ربط نقاط الفيوتشر',A.LuminaFutures,'setPointsContract(address)',['address'],[A.LuminaPoints]);
    await call('الفيوتشر ساك نقاط',A.LuminaPoints,'setMinter(address,bool)',['address','bool'],[A.LuminaFutures,true]);
    // pairs
    var pairDefs=[['SOUL/WETH',A.SoulToken,A.WETH],['SOUL/tUSDC',A.SoulToken,A.TestUSDC],
      ['SOUL/tUSDT',A.SoulToken,A.TestUSDT],['tUSDC/tUSDT',A.TestUSDC,A.TestUSDT],
      ['WETH/tUSDC',A.WETH,A.TestUSDC],['SOUL/tWBTC',A.SoulToken,A.TestWBTC],
      ['SOUL/tLINK',A.SoulToken,A.TestLINK]];
    var pairs=PAIRS;
    for(var k=0;k<pairDefs.length;k++){
      await call('إنشاء مسبح '+pairDefs[k][0],A.LuminaFactory,'createPair(address,address)',['address','address'],[pairDefs[k][1],pairDefs[k][2]]);
      var res=await readRpc('eth_call',[{to:A.LuminaFactory,data:callData('getPair(address,address)',['address','address'],[pairDefs[k][1],pairDefs[k][2]])},'latest']);
      pairs[pairDefs[k][0]]='0x'+res.slice(-40);
      log('مسبح '+pairDefs[k][0]+' = '+pairs[pairDefs[k][0]]);refreshCopy();
    }
    // seed liquidity (0.1 ETH total, SOUL 1:1 with ETH)
    var deadline=Math.floor(Date.now()/1000)+3600;
    await call('موافقة SOUL للراوتر',A.SoulToken,'approve(address,uint256)',['address','uint256'],[A.LuminaRouter,E18(40.08)]);
    await call('موافقة tUSDC للراوتر',A.TestUSDC,'approve(address,uint256)',['address','uint256'],[A.LuminaRouter,U6(40060)]);
    await call('موافقة tUSDT للراوتر',A.TestUSDT,'approve(address,uint256)',['address','uint256'],[A.LuminaRouter,U6(20000)]);
    await call('موافقة tWBTC للراوتر',A.TestWBTC,'approve(address,uint256)',['address','uint256'],[A.LuminaRouter,U8(0.3)]);
    await call('موافقة tLINK للراوتر',A.TestLINK,'approve(address,uint256)',['address','uint256'],[A.LuminaRouter,E18(1500)]);
    await call('سيولة SOUL/WETH',A.LuminaRouter,'addLiquidityETH(address,uint256,uint256,uint256,address,uint256)',
      ['address','uint256','uint256','uint256','address','uint256'],[A.SoulToken,E18(0.08),0,0,OWNER,deadline],E18(0.08));
    await call('سيولة WETH/tUSDC',A.LuminaRouter,'addLiquidityETH(address,uint256,uint256,uint256,address,uint256)',
      ['address','uint256','uint256','uint256','address','uint256'],[A.TestUSDC,U6(60),0,0,OWNER,deadline],E18(0.02));
    var seeds=[['SOUL/tUSDC',A.SoulToken,A.TestUSDC,E18(10),U6(30000)],
      ['SOUL/tUSDT',A.SoulToken,A.TestUSDT,E18(10),U6(30000)],
      ['tUSDC/tUSDT',A.TestUSDC,A.TestUSDT,U6(10000),U6(10000)],
      ['SOUL/tWBTC',A.SoulToken,A.TestWBTC,E18(10),U8(0.3)],
      ['SOUL/tLINK',A.SoulToken,A.TestLINK,E18(10),E18(1500)]];
    for(var m=0;m<seeds.length;m++)
      await call('سيولة '+seeds[m][0],A.LuminaRouter,
        'addLiquidity(address,address,uint256,uint256,uint256,uint256,address,uint256)',
        ['address','address','uint256','uint256','uint256','uint256','address','uint256'],
        [seeds[m][1],seeds[m][2],seeds[m][3],seeds[m][4],0,0,OWNER,deadline]);
    // fund faucet + faucetV2 + staking
    await call('تمويل الصنبور SOUL',A.SoulToken,'transfer(address,uint256)',['address','uint256'],[A.Faucet,E18(50000)]);
    await call('تمويل الصنبور tUSDC',A.TestUSDC,'transfer(address,uint256)',['address','uint256'],[A.Faucet,U6(1000000)]);
    await call('تمويل الصنبور tUSDT',A.TestUSDT,'transfer(address,uint256)',['address','uint256'],[A.Faucet,U6(1000000)]);
    await call('تمويل الصنبور tDAI',A.TestDAI,'transfer(address,uint256)',['address','uint256'],[A.Faucet,E18(1000000)]);
    await call('تمويل الصنبور tWBTC',A.TestWBTC,'transfer(address,uint256)',['address','uint256'],[A.Faucet,U8(10)]);
    await call('تمويل الصنبور tLINK',A.TestLINK,'transfer(address,uint256)',['address','uint256'],[A.Faucet,E18(50000)]);
    await call('تمويل صنبور V2 بـ100,000 SOUL',A.SoulToken,'transfer(address,uint256)',['address','uint256'],[A.FaucetV2,E18(100000)]);
    await call('موافقة مكافآت التخزين',A.SoulToken,'approve(address,uint256)',['address','uint256'],[A.LuminaStaking,E18(100000)]);
    await call('تمويل مكافآت التخزين',A.LuminaStaking,'fundRewards(uint256)',['uint256'],[E18(100000)]);
    var out={network:'robinhoodTestnet',chainId:46630,deployer:OWNER,deploymentBlock:deploymentBlock,
      timestamp:new Date().toISOString(),contracts:A,pairs:pairs,feeTo:OWNER};
    log('\\n=== انسخ JSON ده وابعه في الشات ===');
    log(JSON.stringify(out,null,2));
    refreshCopy();status('خلص النشر كله ✓ دوس «انسخ كل العناوين» وابعه في الشات','done');
  }catch(e){refreshCopy();status(e.message+' — دوس «انسخ كل العناوين» وابعت اللي اتنشر','err');log('✗ '+e.message,'err');$('run').disabled=false}
};
</script></body></html>
`;

const outDir = path.join(root, "deploy-robinhood");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "index.html"), html);
console.log("wrote deploy-robinhood/index.html", html.length, "bytes");
