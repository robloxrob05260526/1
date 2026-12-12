// 把 Kenney 的 .glb 模型（外部貼圖 Textures/colormap.png）打包成自含的 GLB，
// 再以 base64 存進 .json 檔（部分靜態主機不提供 .glb 類型）。
// 用法：node tools/pack-models.mjs <來源資料夾含 .glb 與 Textures/colormap.png> <輸出資料夾>
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';

const [src, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const pad4 = (n) => (n + 3) & ~3;
for (const f of readdirSync(src).filter((x) => x.endsWith('.glb'))) {
  const b = readFileSync(join(src, f));
  const jsonLen = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen;
  const binLen = b.readUInt32LE(binStart);
  let bin = b.subarray(binStart + 8, binStart + 8 + binLen);
  for (const img of json.images || []) {
    if (!img.uri) continue;
    const png = readFileSync(join(src, img.uri));
    const offset = pad4(bin.length);
    bin = Buffer.concat([bin, Buffer.alloc(offset - bin.length), png]);
    json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: png.length });
    img.bufferView = json.bufferViews.length - 1;
    img.mimeType = 'image/png';
    delete img.uri;
  }
  const binPadded = Buffer.concat([bin, Buffer.alloc(pad4(bin.length) - bin.length)]);
  json.buffers[0].byteLength = binPadded.length;
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  js = Buffer.concat([js, Buffer.alloc(pad4(js.length) - js.length, 0x20)]);
  const total = 12 + 8 + js.length + 8 + binPadded.length;
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(total, 8);
  const ch = (len, type) => { const c = Buffer.alloc(8); c.writeUInt32LE(len, 0); c.writeUInt32LE(type, 4); return c; };
  const glb = Buffer.concat([head, ch(js.length, 0x4e4f534a), js, ch(binPadded.length, 0x004e4942), binPadded]);
  writeFileSync(join(out, basename(f, '.glb') + '.json'), JSON.stringify({ format: 'glb-base64', source: 'Kenney Mini Arena (CC0)', glb: glb.toString('base64') }));
  console.log(f, glb.length);
}
