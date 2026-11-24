const crypto = require('crypto');
const https = require('https');
const http = require('http');

const APP_ID = 300000;
const APP_SECRET = 'F3A79528C4C803C940E061F8EDB3F0C7';
const CUSTOM_KEY = 'B805E08566288D0105F6F79297D1BF84';
const k16 = g => Buffer.from(APP_SECRET.substr(g, 16).toLowerCase(), 'utf8');

function enc(o) {
  const g = Math.floor(16 * Math.random());
  const plain = Buffer.from(Buffer.from(JSON.stringify(o), 'utf8').toString('base64'), 'utf8');
  const c = crypto.createCipheriv('aes-128-ecb', k16(g), null);
  const v = Buffer.concat([c.update(plain), c.final()]).toString('base64');
  return { data: v + CUSTOM_KEY.slice(0,6) + ('0'+g).slice(-2) + CUSTOM_KEY.slice(6,21) + APP_ID + CUSTOM_KEY.slice(21) };
}
function sign(o) {
  const keys = Object.keys(o).filter(k => k !== 'appId' && k !== 'sign' && o[k] !== null && o[k] !== undefined && String(o[k]).length > 0).sort();
  const kv = keys.map(k => k + '=' + (typeof o[k] === 'object' ? JSON.stringify(o[k]) : o[k]));
  return crypto.createHash('md5').update('appid=' + o.appId + '&' + kv.join('&') + '&appsecret=' + APP_SECRET).digest('hex');
}
function post(api, o) {
  o.sign = sign(o);
  const body = JSON.stringify(enc(o));
  return new Promise(r => {
    const req = https.request({ host:'api2025.raintuzi88.com', path:'/v1/h5-game/'+api, method:'POST',
      headers:{'Content-Type':'application/json;charset=UTF-8','Accept-Language':'en-US','User-Agent':'Mozilla/5.0','Content-Length':Buffer.byteLength(body)}},
      res => { let d=''; res.on('data',c=>d+=c); res.on('end',()=>r({s:res.statusCode,b:d})); });
    req.on('error', e => r({s:'ERR',b:String(e)}));
    req.setTimeout(20000, ()=>{req.destroy();r({s:'TIMEOUT',b:''})});
    req.write(body); req.end();
  });
}
function get(url) {
  return new Promise(r => {
    https.get(url, { headers: { 'User-Agent':'Dart/3.13 (dart:io)', 'Accept':'application/json' } }, res => {
      let d=''; res.on('data',c=>d+=c); res.on('end',()=>r({s:res.statusCode,b:d}));
    }).on('error', e => r({s:'ERR',b:String(e)}));
  });
}

(async () => {
  // fresh session code for our own account from the app server
  const sess = await get('https://bigstarvoice.online/hiveplay_session.php');
  // hiveplay_session needs POST
  const codeRes = await new Promise(r => {
    const body = JSON.stringify({ user_id: '60080090', game_id: 851 });
    const req = https.request({ host:'bigstarvoice.online', path:'/hiveplay_session.php', method:'POST',
      headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),'User-Agent':'Dart/3.13 (dart:io)'} },
      res => { let d=''; res.on('data',c=>d+=c); res.on('end',()=>r({s:res.statusCode,b:d})); });
    req.write(body); req.end();
  });
  console.log('session:', codeRes.b.slice(0, 160));
  let code = null;
  try { code = JSON.parse(codeRes.b).data.code; } catch (e) {}
  console.log('code:', code);

  const base = {
    bizAppId: '100210', bizUid: '60080090', bizGameId: 12150, code: code,
    appId: 300000, deviceId: '3d2d582a-ea16-4825-bd24-2ffc2df5c479',
    gameId: 818, siteId: 818, unionId: 688, timestamp: Date.now(), version: '1.1.3', terminalSource: 2,
  };

  let r = await post('login', { ...base });
  console.log('\nlogin ->', r.s, r.b.slice(0, 400));
})();
