const crypto = require('crypto');
const https = require('https');

const APP_ID = 300000;
const APP_SECRET = 'F3A79528C4C803C940E061F8EDB3F0C7';
const CUSTOM_KEY = 'B805E08566288D0105F6F79297D1BF84';
const k16 = g => Buffer.from(APP_SECRET.substr(g, 16).toLowerCase(), 'utf8');
const TAIL = 6 + 2 + 15 + String(APP_ID).length + 11;

function dec(data) {
  const v = data.slice(0, data.length - TAIL);
  const g = parseInt(data.slice(data.length - (2 + 15 + String(APP_ID).length + 11), data.length - (15 + String(APP_ID).length + 11)), 10);
  const d = crypto.createDecipheriv('aes-128-ecb', k16(g), null);
  const plain = Buffer.concat([d.update(Buffer.from(v, 'base64')), d.final()]).toString('utf8');
  return JSON.parse(Buffer.from(plain, 'base64').toString('utf8'));
}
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

const LIVE = 'ymVC754OzD3QJeHUkDZZX1Epc8P2Z5vSVnw26KhXh0TbNXRaasuO/jEg9Y/iG9RLnFuomzM+8/bX4iWv4Tcp76iLNW7VPb00pdU+p2cNAvNg+FSby3xHFVc3JzIAGLg9avD2nF8k7GVX0td39cfOP16IlfCZZA0oyzBFNKrRQTybj8tQEz35bD/H2W07u8XX0Fw+LPrrZ/XtKFzuyuP3al0/6ghuBTdF1xd1HGSFnMy2oHqxHsVvM7kS4E1yZjQq7ql5+QQgUbsjKxFkCsBJPJWMJ2/sg1ble5UKfcMQfjjIlgWWkl0NpXRo9+JTf4KAky2fX6n8jfJYGNNqoaIFKK31WHTt393AFKe/cOMbmmGDcjDwTvJiSh648+OP0vS/1YZBVEkci5N7zHbmX2qHEpfkM1mvuwv1ybT6xEPFx67Xk184Zt+gGUU7NNv7LVkqykOVBL6T6I2UWl80n8y/Px45Sc+v8PX176Di3yljcCiJNnwmHuK9KNiarq/0rh/Lr6+mGleBVVGww4p+Wbe//YWr7BwVMaODF2ck9DkW6Dj1+nep0ywZYPK1FNDMtTaBb+TnfV6aT/GLIZ3xyQ93OW74wfmQZLd6eJoZKfAnkGIA8w7ZoEBQjCIKWzSQq/VOQot1h20kGk6ziBJ+vQlUcPR/zNfq1FFkJsL8cqDyNkxvze+e8rfaqqo37Q7xKgjaB805E0038566288D0105F6F30000079297D1BF84';

(async () => {
  const payload = dec(LIVE);
  console.log('decrypted live request:', JSON.stringify(payload).slice(0, 400));
  console.log('ss_token present:', !!payload.ss_token, '| access_token:', !!payload.access_token);

  let r = await post('getBalance', { ...payload });
  console.log('\nreplay unchanged ->', r.s, r.b.slice(0, 160));

  r = await post('getBalance', { ...payload, bizUid: '70036713' });
  console.log('bizUid=70036713   ->', r.s, r.b.slice(0, 240));

  r = await post('getBalance', { ...payload, bizUid: '123456' });
  console.log('bizUid=123456     ->', r.s, r.b.slice(0, 240));
})();
