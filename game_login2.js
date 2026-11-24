const crypto = require('crypto');
const https = require('https');
const APP_ID = 300000, APP_SECRET = 'F3A79528C4C803C940E061F8EDB3F0C7', CUSTOM_KEY = 'B805E08566288D0105F6F79297D1BF84';
const k16 = g => Buffer.from(APP_SECRET.substr(g, 16).toLowerCase(), 'utf8');
function enc(o){const g=Math.floor(16*Math.random());const p=Buffer.from(Buffer.from(JSON.stringify(o),'utf8').toString('base64'),'utf8');const c=crypto.createCipheriv('aes-128-ecb',k16(g),null);const v=Buffer.concat([c.update(p),c.final()]).toString('base64');return {data:v+CUSTOM_KEY.slice(0,6)+('0'+g).slice(-2)+CUSTOM_KEY.slice(6,21)+APP_ID+CUSTOM_KEY.slice(21)};}
function sign(o){const ks=Object.keys(o).filter(k=>k!=='appId'&&k!=='sign'&&o[k]!=null&&String(o[k]).length>0).sort();const kv=ks.map(k=>k+'='+(typeof o[k]==='object'?JSON.stringify(o[k]):o[k]));return crypto.createHash('md5').update('appid='+o.appId+'&'+kv.join('&')+'&appsecret='+APP_SECRET).digest('hex');}
function post(api,o){o.sign=sign(o);const body=JSON.stringify(enc(o));return new Promise(r=>{const q=https.request({host:'api2025.raintuzi88.com',path:'/v1/h5-game/'+api,method:'POST',headers:{'Content-Type':'application/json;charset=UTF-8','Accept-Language':'en-US','User-Agent':'Mozilla/5.0','Content-Length':Buffer.byteLength(body)}},res=>{let d='';res.on('data',c=>d+=c);res.on('end',()=>r({s:res.statusCode,b:d}));});q.on('error',e=>r({s:'ERR',b:String(e)}));q.setTimeout(15000,()=>{q.destroy();r({s:'TIMEOUT',b:''})});q.write(body);q.end();});}
function getCode(uid){
  return new Promise(r=>{
    const body=JSON.stringify({user_id:String(uid),game_id:851});
    const q=https.request({host:'bigstarvoice.online',path:'/hiveplay_session.php',method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),'User-Agent':'Dart/3.13 (dart:io)'}},res=>{let d='';res.on('data',c=>d+=c);res.on('end',()=>{try{r(JSON.parse(d).data.code)}catch(e){r(null)}})});
    q.on('error',()=>r(null));q.write(body);q.end();
  });
}
(async()=>{
  const code = await getCode('60080090');
  console.log('code:', code);
  const base = { appId: APP_ID, deviceId: '3d2d582a-ea16-4825-bd24-2ffc2df5c479', gameId: 818, siteId: 818, unionId: 688, version: '1.1.3', terminalSource: 2, bizAppId: '100210', bizGameId: 12150, bizUid: '60080090' };
  const variants = [
    { code },
    { code, ...base },
    { code, bizAppId: '100210', bizUid: '60080090', appId: APP_ID, deviceId: base.deviceId, version: '1.1.3', terminalSource: 2 },
    { ss_token: code, bizAppId: '100210', bizUid: '60080090', appId: APP_ID, deviceId: base.deviceId, version: '1.1.3', terminalSource: 2 },
  ];
  for (let i=0;i<variants.length;i++){
    const r = await post('login', { ...variants[i], timestamp: Date.now() });
    console.log('variant', i, r.s, r.b.replace(/\s+/g,' ').slice(0,200));
  }
})();
