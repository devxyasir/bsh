const crypto = require('crypto');
const https = require('https');

const APP_ID = 300000;
const APP_SECRET = 'F3A79528C4C803C940E061F8EDB3F0C7';
const CUSTOM_KEY = 'B805E08566288D0105F6F79297D1BF84';

function key(g) { return Buffer.from(APP_SECRET.substr(g, 16).toLowerCase(), 'utf8'); }

function enc(obj) {
  const g = Math.floor(16 * Math.random());
  const plain = Buffer.from(Buffer.from(JSON.stringify(obj), 'utf8').toString('base64'), 'utf8');
  const c = crypto.createCipheriv('aes-128-ecb', key(g), null);
  const v = Buffer.concat([c.update(plain), c.final()]).toString('base64');
  return { data: v + CUSTOM_KEY.slice(0,6) + ('0'+g).slice(-2) + CUSTOM_KEY.slice(6,21) + APP_ID + CUSTOM_KEY.slice(21) };
}

function dec(bodyData) {
  const tail = 6 + 2 + 15 + String(APP_ID).length + 11;
  const v = bodyData.slice(0, bodyData.length - tail);
  const g = parseInt(bodyData.slice(bodyData.length - (2+15+String(APP_ID).length+11), bodyData.length - (15+String(APP_ID).length+11)), 10);
  const d = crypto.createDecipheriv('aes-128-ecb', key(g), null);
  const plain = Buffer.concat([d.update(Buffer.from(v,'base64')), d.final()]).toString('utf8');
  return { g, json: Buffer.from(plain, 'base64').toString('utf8') };
}

function post(api, obj) {
  const body = JSON.stringify(enc(obj));
  return new Promise((resolve) => {
    const req = https.request({ host:'api2025.raintuzi88.com', path:'/v1/h5-game/'+api, method:'POST',
      headers:{ 'Content-Type':'application/json;charset=UTF-8','Accept-Language':'en-US','User-Agent':'Mozilla/5.0','Content-Length':Buffer.byteLength(body)} },
      res => { let d=''; res.on('data',c=>d+=c); res.on('end',()=>resolve({s:res.statusCode,b:d})); });
    req.on('error', e => resolve({s:'ERR', b:String(e)}));
    req.setTimeout(20000, ()=>{req.destroy();resolve({s:'TIMEOUT',b:''})});
    req.write(body); req.end();
  });
}

(async () => {
  const stsBody = 'HOljercx5YxwPxW+jFRrg8Xikw4vPvtJznHnUZ/YGdPuwpkcOEFA0FbQke2OszFfUApoD0eenIOafop+4uJT+viMqLc3GxuyuGM0LHHEZ+01C2pHR0fc5ymr7IObvKvBQrI6d6fKzxeoOyATP5lAtzRg/Bgjg0UpLM6lEXVO1m0llGqapCVA2/rYgZ1UTtfcDw2Qyd3u8s1YBzBXOR/7j0NQhYr9CPtLJr8E9sRz2N1bF2gzLhh+ZTcKUGTWfQKcAmho1LrkLkjWJOIaUeE/HZ9Is6mRNx7Fg5DZG1IXTbWJ4jHv5lUoZKPmC7+22UzkWQosHU8veRdNmZRK5L3yRhGLCEZgt1T/zZeHQgza3/jX7bEfScqY7KIkk1sH5qaZ4FXNWB0OCUCN01nXG6eihBETn7442mvKnPGQ/ga7W9H6aEjFBiRCkJGv8gAn+TNARDWezsdcBhC/qd0YRG0a2suCUiljINq5PIxBVLTP2ttUn1kR0LX9PVslhSYAU/WFOGBHk06Qf1uMkOmKLmFcxrWDGOWqFUBD74/Mejq2vRcfKm/Dcp4uYjRgZ9CCBr/AhxipVh46w6bwWkNKTtAjiw==B805E0038566288D0105F6F30000079297D1BF84';
  const sts = dec(stsBody);
  console.log('STS request g=' + sts.g + ' ->', sts.json.slice(0, 500));
  const payload = JSON.parse(sts.json);
  const r = await post('getBalance', payload);
  console.log('\nreplay original getBalance ->', r.s, r.b.slice(0, 200));
  payload.bizUid = '70036713';
  const r2 = await post('getBalance', payload);
  console.log('replay with bizUid=70036713 ->', r2.s, r2.b.slice(0, 220));
})();
