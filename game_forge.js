const crypto = require('crypto');
const https = require('https');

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

// sign = md5("appid=<appId>&" + sorted(k=v, excluding appId/sign, only non-empty) + "&appsecret=<secret>")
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

(async () => {
  const base = {
    bizAppId: '100210', bizUid: '60080090', bizGameId: 12150,
    access_token: 'N7EXCX5jj72yK4b-AdLtlNZM6w293j4aPINR7Glg-skd',
    appId: 300000, deviceId: '3d2d582a-ea16-4825-bd24-2ffc2df5c479',
    gameId: 818, siteId: 818, unionId: 688, timestamp: Date.now(), version: '1.1.3', terminalSource: 2,
  };

  // 1. getBalance for our own uid, with a fresh signature
  let r = await post('getBalance', { ...base });
  console.log('own 60080090 ->', r.s, r.b.slice(0, 200));

  // 2. same call but pretending to be another user
  r = await post('getBalance', { ...base, bizUid: '70036713' });
  console.log('as 70036713 ->', r.s, r.b.slice(0, 240));

  // 3. non-existent user, to see if server validates ownership
  r = await post('getBalance', { ...base, bizUid: '123456' });
  console.log('as 123456   ->', r.s, r.b.slice(0, 240));

  // 4. show the signature we compute for reference
  console.log('\nsample sign:', sign({ ...base, bizUid: '70036713' }));
})();
