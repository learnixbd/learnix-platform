'use strict';
self.onmessage = function (ev) {
  var msg = ev && ev.data;
  if (!msg || msg.k !== 'syn') return;
  var seq = msg.s >>> 0;
  var t0 = Date.now();
  debugger;
  var elapsed = Date.now() - t0;
  var mac = Math.imul(seq ^ 0x5a827999, 0x9e3779b1) >>> 0;
  self.postMessage({ k: 'ack', s: seq, d: elapsed, m: mac });
};
