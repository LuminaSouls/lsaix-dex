// Builds fund-robinhood/index.html: a self-contained signing page that, from
// the owner wallet only, (1) funds FaucetV2 with 100,000 SOUL, (2) funds the
// staking rewards pool with 100,000 SOUL, and (3) seeds the four empty pools
// (SOUL/tUSDT, tUSDC/tUSDT, SOUL/tWBTC, SOUL/tLINK) on Robinhood Chain
// testnet (chainId 46630). No CDN, no external libs: raw JSON-RPC via the
// injected wallet + manual ABI encoding, same signing route as the deploy
// page (wallet signs, page broadcasts via the official RPC — OKX's backend
// cannot fetch tx data for this custom chain). Idempotent: every step is
// checked on-chain first and skipped when already done, so re-running after
// a partial failure only does what is left. Addresses come from
// contracts/deployments/robinhoodTestnet.json.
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
  "transfer(address,uint256)", "approve(address,uint256)",
  "fundRewards(uint256)",
  "addLiquidity(address,address,uint256,uint256,uint256,uint256,address,uint256)",
  "balanceOf(address)", "allowance(address,address)",
  "rewardsPoolBalance()", "getReserves()",
];
const selectors = {};
for (const s of SIGS) selectors[s] = ethers.id(s).slice(0, 10);

const ADDR = {
  SOUL: C.SoulToken, tUSDC: C.TestUSDC, tUSDT: C.TestUSDT,
  tWBTC: C.TestWBTC, tLINK: C.TestLINK,
  ROUTER: C.LuminaRouter, FAUCET_V2: C.FaucetV2, STAKING: C.LuminaStaking,
  PAIRS: dep.pairs,
};

const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>تمويل الصنبور والمكافآت والسيولة — LuminaSouls DEX Robinhood Chain Testnet</title>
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
<body><main><h1>تمويل الصنبور والمكافآت وسيولة المسابح</h1><div class="card">
<p class="muted">صفحة توقيع واحدة من محفظة المالك
<span class="mono">${OWNER}</span> حصرًا، على شبكة اختبار Robinhood Chain (Chain ID 46630):
تمويل صنبور SOUL بـ100,000 SOUL (0.01 SOUL كل 24 ساعة)، وتمويل مسبح مكافآت التخزين بـ100,000 SOUL،
وإضافة سيولة للمسابح الفاضية الأربعة: SOUL/tUSDT ‏(100 SOUL + 300,000 tUSDT)،
tUSDC/tUSDT ‏(100,000 + 100,000)، SOUL/tWBTC ‏(100 SOUL + 3 tWBTC)، SOUL/tLINK ‏(100 SOUL + 15,000 tLINK).
كل خطوة بتتفحص على السلسلة الأول وبتتخطى لو اتعملت قبل كده، فإعادة التشغيل آمنة.
التوقيع من محفظتك في المتصفح — الصفحة ما بتطلبش كلمات استرداد ولا مفتاح خاص أبدًا.
في الآخر دوس «انسخ النتيجة» والصقها في الشات.</p>
<button class="primary wide" id="connect">توصيل المحفظة</button>
<a href="https://metamask.app.link/dapp/dex.luminasouls.xyz/fund-robinhood/" style="display:block;text-align:center;margin-top:10px;color:#f5c451;font-weight:800">لو OKX رفضت المعاملة: افتح الصفحة دي جوه MetaMask</a>
<p id="status" class="muted"></p>
<button class="primary wide" id="run" disabled>موّل الكل</button>
<button class="wide" id="copyAll" disabled>انسخ النتيجة</button>
<textarea id="jsonBox" readonly aria-label="النتيجة"></textarea>
<pre id="out" class="mono"></pre></div></main>
<div class="back" id="back"><div class="modal"><h2 id="mTitle"></h2>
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
var account=null, results={};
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
var SIGN_TIMEOUT_MS=25000;
function withTimeout(promise,ms,label){
  return Promise.race([promise,new Promise(function(_,reject){
    setTimeout(function(){reject(new Error(label+' timeout'))},ms)})]);
}
async function send(title,to,data){
  if(!(await confirmStep(title)))throw new Error('رفض المستخدم: '+title);
  // Visible feedback the moment تأكيد is tapped: preparing the tx and
  // opening the wallet can take seconds, and a silent page reads as
  // "no transaction came" (the reported bug).
  status('جاري تجهيز: '+title+' — أكد المعاملة في المحفظة لما تظهر');
  log('… '+title);
  var base={from:account,to:to,data:data,value:'0x0'};
  // Preflight via readRpc (official RPC first, wallet provider as
  // fallback): inside some wallet browsers fetch() to the RPC is blocked
  // even though reads worked through the provider fallback, and a
  // directRpc-only estimate then died silently after تأكيد.
  var est=BigInt(await readRpc('eth_estimateGas',[base]));
  var gas='0x'+(est*130n/100n+21000n).toString(16);
  var gp=BigInt(await readRpc('eth_gasPrice',[]));
  if(gp<10000000n)gp=10000000n;
  var gasPrice='0x'+(gp*120n/100n).toString(16);
  var nonce=await readRpc('eth_getTransactionCount',[account,'pending']);
  function isUserReject(e){return e&&(e.code===4001||/user (rejected|denied|cancel)/i.test(String(e.message||e)))}
  function isRetryable(e){
    var msg=String((e&&e.message)||e);
    return !isUserReject(e)&&(/unavailable|not available|does not exist|not implemented|not found|invalid method|unknown method|unrecognized|network|internal|not supported|unsupported|method not found|32601|32602|32603|503|timeout/i.test(msg)||(e&&(e.code===-32603||e.code===-32602||e.code===-32601||e.code===4200)));
  }
  var hash=null,lastErr=null;
  try{
    // Same route that made the deploy page work in OKX: wallet only signs
    // the fully-specified tx, page broadcasts via the official RPC. But
    // some wallet browsers never answer eth_signTransaction at all (no
    // prompt, no error) — cap the wait and fall through to plain
    // eth_sendTransaction with the SAME nonce, so even if the sign
    // prompt surfaces late and is confirmed, only one tx can mine.
    var signed=await withTimeout(rpc('eth_signTransaction',[Object.assign({},base,
      {gas:gas,gasPrice:gasPrice,nonce:nonce,chainId:CHAIN_HEX})]),
      SIGN_TIMEOUT_MS,'eth_signTransaction');
    if(typeof signed!=='string'||!/^0x[0-9a-fA-F]+$/.test(signed))throw new Error('wallet returned no signed tx');
    hash=await readRpc('eth_sendRawTransaction',[signed]);
    log('اتوقعت في المحفظة واتذاعت من الصفحة عبر RPC الرسمي');
  }catch(e){
    lastErr=e;
    if(!isRetryable(e))throw e;
    log('التوقيع المباشر مش متاح في المحفظة دي ('+String((e&&e.message)||e)+') — بجرب الإرسال العادي، أكد في المحفظة','err');
    status('بجرب الإرسال العادي: '+title+' — أكد المعاملة في المحفظة لما تظهر');
  }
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
  results[title]=hash;refreshCopy();
  return r;
}
async function call(title,to,sig,types,vals){return send(title,to,callData(sig,types,vals))}
var E18=function(x){return (BigInt(Math.round(x*1e6))*10n**12n).toString()};
var U6=function(x){return (BigInt(x)*10n**6n).toString()};
var U8=function(x){return (BigInt(Math.round(x*1e4))*10n**4n).toString()};
function refreshCopy(){
  var has=Object.keys(results).length>0;
  $('copyAll').disabled=!has;
  if(has){$('jsonBox').style.display='block';
    $('jsonBox').value=JSON.stringify({network:'robinhoodTestnet',chainId:46630,owner:OWNER,transactions:results},null,2)}
}
$('copyAll').onclick=async function(){
  refreshCopy();var text=$('jsonBox').value;
  try{await navigator.clipboard.writeText(text);$('copyAll').textContent='تم النسخ ✓ الصقه في الشات'}
  catch(e){$('jsonBox').style.display='block';$('jsonBox').focus();$('jsonBox').select();try{document.execCommand('copy');$('copyAll').textContent='تم النسخ ✓ الصقه في الشات'}catch(_){$('copyAll').textContent='حدد النص اللي تحت وانسخه'}}
  setTimeout(function(){$('copyAll').textContent='انسخ النتيجة'},4000);
};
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
    $('run').disabled=false;
  }catch(e){status(e.message,'err')}
};
async function approveIfNeeded(title,token,spender,amount){
  var cur=await uintCall(token,'allowance(address,address)',['address','address'],[OWNER,spender]);
  if(cur>=BigInt(amount)){log('تخطي (موافقة موجودة): '+title);return}
  await call(title,token,'approve(address,uint256)',['address','uint256'],[spender,amount]);
}
$('run').onclick=async function(){
  $('run').disabled=true;
  try{
    // 1) FaucetV2: 100,000 SOUL (funded mode, plain transfer)
    var faucetBal=await uintCall(A.SOUL,'balanceOf(address)',['address'],[A.FAUCET_V2]);
    if(faucetBal>=BigInt(E18(100000)))log('تخطي: الصنبور ممول أصلًا ('+(Number(faucetBal)/1e18)+' SOUL)');
    else await call('تمويل الصنبور 100,000 SOUL',A.SOUL,'transfer(address,uint256)',['address','uint256'],[A.FAUCET_V2,E18(100000)]);
    // 2) Staking rewards pool: 100,000 SOUL via approve + fundRewards
    var rewards=await uintCall(A.STAKING,'rewardsPoolBalance()',[],[]);
    if(rewards>=BigInt(E18(100000)))log('تخطي: مسبح المكافآت ممول أصلًا ('+(Number(rewards)/1e18)+' SOUL)');
    else{
      await approveIfNeeded('موافقة SOUL لمسبح المكافآت',A.SOUL,A.STAKING,E18(100000));
      await call('تمويل مسبح المكافآت 100,000 SOUL',A.STAKING,'fundRewards(uint256)',['uint256'],[E18(100000)]);
    }
    // 3) Seed the four empty pools (skip any pool that already has reserves)
    var seeds=[
      ['SOUL/tUSDT',A.SOUL,A.tUSDT,E18(100),U6(300000)],
      ['tUSDC/tUSDT',A.tUSDC,A.tUSDT,U6(100000),U6(100000)],
      ['SOUL/tWBTC',A.SOUL,A.tWBTC,E18(100),U8(3)],
      ['SOUL/tLINK',A.SOUL,A.tLINK,E18(100),E18(15000)]
    ];
    var needed={};
    var todo=[];
    for(var i=0;i<seeds.length;i++){
      var res=await ethCall(A.PAIRS[seeds[i][0]],'getReserves()',[],[]);
      var r0=BigInt('0x'+res.slice(2,66)),r1=BigInt('0x'+res.slice(66,130));
      if(r0>0n||r1>0n){log('تخطي: مسبح '+seeds[i][0]+' فيه سيولة أصلًا');continue}
      todo.push(seeds[i]);
      needed[seeds[i][1]]=(needed[seeds[i][1]]||0n)+BigInt(seeds[i][3]);
      needed[seeds[i][2]]=(needed[seeds[i][2]]||0n)+BigInt(seeds[i][4]);
    }
    var names={};names[A.SOUL]='SOUL';names[A.tUSDC]='tUSDC';names[A.tUSDT]='tUSDT';names[A.tWBTC]='tWBTC';names[A.tLINK]='tLINK';
    for(var token in needed)
      await approveIfNeeded('موافقة '+names[token]+' للراوتر',token,A.ROUTER,needed[token].toString());
    var deadline=Math.floor(Date.now()/1000)+3600;
    for(var j=0;j<todo.length;j++)
      await call('سيولة '+todo[j][0],A.ROUTER,
        'addLiquidity(address,address,uint256,uint256,uint256,uint256,address,uint256)',
        ['address','address','uint256','uint256','uint256','uint256','address','uint256'],
        [todo[j][1],todo[j][2],todo[j][3],todo[j][4],0,0,OWNER,deadline]);
    // Final on-chain verification, shown and copyable
    var fb=await uintCall(A.SOUL,'balanceOf(address)',['address'],[A.FAUCET_V2]);
    var rw=await uintCall(A.STAKING,'rewardsPoolBalance()',[],[]);
    log('الصنبور دلوقتي: '+(Number(fb)/1e18)+' SOUL');
    log('مسبح المكافآت دلوقتي: '+(Number(rw)/1e18)+' SOUL');
    for(var k=0;k<seeds.length;k++){
      var rr=await ethCall(A.PAIRS[seeds[k][0]],'getReserves()',[],[]);
      log('احتياطي '+seeds[k][0]+': '+BigInt('0x'+rr.slice(2,66)).toString()+' / '+BigInt('0x'+rr.slice(66,130)).toString());
    }
    refreshCopy();
    status('خلص التمويل كله ✓ دوس «انسخ النتيجة» وابعه في الشات','done');
  }catch(e){refreshCopy();status(e.message+' — دوس «انسخ النتيجة» وابعت اللي اتعمل، وإعادة التشغيل بتكمل الباقي بس','err');log('✗ '+e.message,'err');$('run').disabled=false}
};
</script></body></html>
`;

const outDir = path.join(root, "fund-robinhood");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "index.html"), html);
console.log("wrote fund-robinhood/index.html", html.length, "bytes");
