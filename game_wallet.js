const crypto = require('crypto');
const https = require('https');

const APP_ID = 300000;
const APP_SECRET = 'F3A79528C4C803C940E061F8EDB3F0C7';
const CUSTOM_KEY = 'B805E08566288D0105F6F79297D1BF84';

function encKey(g) {
  return Buffer.from(APP_SECRET.substr(g, 16).toLowerCase(), 'utf8');
}

function encryptPayload(obj) {
  const g = Math.floor(16 * Math.random());
  const plain = Buffer.from(Buffer.from(JSON.stringify(obj), 'utf8').toString('base64'), 'utf8');
  const cipher = crypto.createCipheriv('aes-128-ecb', encKey(g), null);
  cipher.setAutoPadding(true);
  const v = Buffer.concat([cipher.update(plain), cipher.final()]).toString('base64');
  const data = v + CUSTOM_KEY.slice(0, 6) + ('0' + g).slice(-2) + CUSTOM_KEY.slice(6, 21) + APP_ID + CUSTOM_KEY.slice(21);
  return { data };
}

function decryptBody(bodyData) {
  // strip the layout suffixes to recover ciphertext
  const v = bodyData.slice(0, bodyData.length - (6 + 2 + 15 + String(APP_ID).length + 11));
  const gStr = bodyData.slice(bodyData.length - (2 + 15 + String(APP_ID).length + 11), bodyData.length - (15 + String(APP_ID).length + 11));
  const g = parseInt(gStr, 10);
  const decipher = crypto.createDecipheriv('aes-128-ecb', encKey(g), null);
  const plain = Buffer.concat([decipher.update(Buffer.from(v, 'base64')), decipher.final()]).toString('utf8');
  const decoded = Buffer.from(plain, 'base64').toString('utf8');
  return { g, plain, decoded };
}

function post(path, payload) {
  const body = JSON.stringify(encryptPayload(payload));
  return new Promise((resolve) => {
    const req = https.request({
      host: 'api2025.raintuzi88.com', path: '/v1/h5-game/' + path, method: 'POST',
      headers: {
        'Content-Type': 'application/json;charset=UTF-8',
        'Accept-Language': 'en-US',
        'User-Agent': 'Mozilla/5.0',
        'Content-Length': Buffer.byteLength(body),
      },
    }, (res) => {
      let d = ''; res.on('data', c => d += c); res.on('end', () => resolve({ status: res.statusCode, body: d }));
    });
    req.on('error', e => resolve({ status: 'ERR', body: String(e) }));
    req.setTimeout(20000, () => { req.destroy(); resolve({ status: 'TIMEOUT', body: '' }); });
    req.write(body); req.end();
  });
}

(async () => {
  // 1. sanity: decrypt the captured request from the interception
  const captured = '+gw/xaE5Q2xq3H6hkMm3bCnV0vVq8MlFTZf2n8xcNo//o/wg/uiRNMBfy7e2qAO3xUYIeeYbutuznZaB4t2DQM9rZ4PVOr6OZKjkYh0SsAqFA+57x/LZZ+My5RUfqqDQ9JpPTfenxP4nFtMsbwKmk+WApdRw0lMzTTWuQxzMtZHVqxNeZzKrdfJYBHzP9warniIgT2p7hVrqk228G8821PWf3KnD7J4/HB1xPWhMKajUIfptzeEevHFD0mKHchWOXGnzNTSUpp9Lc3ab5SMCc5ahFO4nN2usDKiyH1Sb+P41Cm2DWmkwPXafG4E1EDdd5RR+wkdl1zoD7hmtmG29Iw0FI1a9RWFKBiiHA5rO7hfU+IzDCkU+wNfHJab0WW3DmNTzQ9JVfNqIQHlyj4ksplBw/jZ0kVCxuqZmq3Co5rIAONlZGfngqvao5wRDRpeNxMu9G+Cqy/iSSG4vrw2NMbr3b3wmBeT3YiQzJR76V+HWQCcadLdKQLawVoPzHJc+DPUzVxrkp/yPaEZlcOZqPaUR2amdZnAiwVseFDGHBBu+ONcgqnTn9IqHf21pAx0w3KfatJQVmS55PKF1uGU/WrQBD4vHjHjeN283vdnwoa8x70SsxvG2k9qwOGAIRUbdCJVTzPAci0ikc0GzsnM493PcrKyoaHCIotCIBgITSLZY3cZyvwYvpiXm7dVAC8C3B805E0008566288D0105F6F30000079297D1BF84';
  try {
    const dec = decryptBody(captured);
    console.log('DECRYPT CAPTURED g=' + dec.g + ' ->', dec.decoded.slice(0, 300));
  } catch (e) {
    console.log('decrypt failed:', String(e).slice(0, 120));
  }

  // 2. live getBalance for both test accounts
  for (const uid of ['60080090', '70036713']) {
    const r = await post('getBalance', { bizUid: uid });
    console.log('getBalance(' + uid + ') ->', r.status, r.body.slice(0, 220));
  }
})();
