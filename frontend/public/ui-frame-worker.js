'use strict';

function runRotatedTrap(slot) {
  switch (slot & 15) {
    case 0:
      debugger;
      break;
    case 1:
      debugger;
      break;
    case 2:
      debugger;
      break;
    case 3:
      debugger;
      break;
    case 4:
      debugger;
      break;
    case 5:
      debugger;
      break;
    case 6:
      debugger;
      break;
    case 7:
      debugger;
      break;
    case 8:
      debugger;
      break;
    case 9:
      debugger;
      break;
    case 10:
      debugger;
      break;
    case 11:
      debugger;
      break;
    case 12:
      debugger;
      break;
    case 13:
      debugger;
      break;
    case 14:
      debugger;
      break;
    default:
      debugger;
      break;
  }
}

self.onmessage = function (ev) {
  var msg = ev && ev.data;
  if (!msg || msg.k !== 'syn') return;
  var seq = msg.s >>> 0;
  var t0 = Date.now();
  runRotatedTrap(seq);
  var elapsed = Date.now() - t0;
  var mac = Math.imul(seq ^ 0x5a827999, 0x9e3779b1) >>> 0;
  self.postMessage({ k: 'ack', s: seq, d: elapsed, m: mac });
};
