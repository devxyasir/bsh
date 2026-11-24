const crypto = require('crypto');
const https = require('https');
const APP_ID = 300000, APP_SECRET = 'F3A79528C4C803C940E061F8EDB3F0C7', CUSTOM_KEY = 'B805E08566288D0105F6F79297D1BF84';
const k16 = g => Buffer.from(APP_SECRET.substr(g, 16).toLowerCase(), 'utf8');
function enc(o){const g=Math.floor(16*Math.random());const p=Buffer.from(Buffer.from(JSON.stringify(o),'utf8').toString('base64'),'utf8');const c=crypto.createCipheriv('aes-128-ecb',k16(g),null);const v=Buffer.concat([c.update(p),c.final()]).toString('base64');return {data:v+CUSTOM_KEY.slice(0,6)+('0'+g).slice(-2)+CUSTOM_KEY.slice(6,21)+APP_ID+CUSTOM_KEY.slice(21)};}
function sign(o){const ks=Object.keys(o).filter(k=>k!=='appId'&&k!=='sign'&&o[k]!=null&&String(o[k]).length>0).sort();const kv=ks.map(k=>k+'='+(typeof o[k]==='object'?JSON.stringify(o[k]):o[k]));return crypto.createHash('md5').update('appid='+o.appId+'&'+kv.join('&')+'&appsecret='+APP_SECRET).digest('hex');}
function post(api,o){o.sign=sign(o);const body=JSON.stringify(enc(o));return new Promise(r=>{const q=https.request({host:'api2025.raintuzi88.com',path:'/v1/h5-game/'+api,method:'POST',headers:{'Content-Type':'application/json;charset=UTF-8','Accept-Language':'en-US','User-Agent':'Mozilla/5.0','Content-Length':Buffer.byteLength(body)}},res=>{let d='';res.on('data',c=>d+=c);res.on('end',()=>r({s:res.statusCode,b:d}));});q.on('error',e=>r({s:'ERR',b:String(e)}));q.setTimeout(15000,()=>{q.destroy();r({s:'TIMEOUT',b:''})});q.write(body);q.end();});}

const sess = { newBizUId:'0', bizUid:'60080090', ss_token:'e673511a677341baf6dcdbba31473c02', bizGameId:12150, bizAppId:'100210', access_token:'N7EXCX5jj72yK4b-AdLtlNZM6w293j4aPINR7Glg-skd', appId:300000, deviceId:'3d2d582a-ea16-4825-bd24-2ffc2df5c479', gameId:818, siteId:818, unionId:688, version:'1.1.3', terminalSource:2 };

(async () => {
  const names = ['transfer','bet','play','settle','recharge','addBalance','updateBalance','wallet','exchange','gift','records','gameRecords','login','logout','refreshToken'];
  for (const n of names) {
    const r = await post(n, { ...sess, timestamp: Date.now() });
    const short = r.b.replace(/\s+/g,' ').slice(0, 130);
    if (!/404|not found/i.test(r.b)) console.log((n+'            ').slice(0,14), r.s, short);
  }
})();
