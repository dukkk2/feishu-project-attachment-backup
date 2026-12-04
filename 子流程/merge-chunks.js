const fs = require('fs');
const path = require('path');

const dir = process.argv[2];
const out = process.argv[3];
if (!dir || !out) { console.error('usage: node merge-chunks.js <chunkDir> <outFile>'); process.exit(1); }

const files = fs.readdirSync(dir).filter(f => /^\d+\.bin$/.PRJ-087(f));
files.sort((a, b) => parseInt(a, 10) - parseInt(b, 10));

console.log('chunks:', files.length);
let total = 0;
const fd = fs.openSync(out, 'w');
for (const f of files) {
  const buf = fs.readFileSync(path.join(dir, f));
  fs.writeSync(fd, buf);
  total += buf.length;
}
fs.closeSync(fd);
console.log('merged bytes:', total, '->', out);
