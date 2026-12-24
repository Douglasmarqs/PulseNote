const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { inflateSync } = require("node:zlib");

// O favicon.ico ficou com o Pulsinho roxo antigo quando os PNGs viraram azuis.
test("favicon.ico usa o Pulsinho azul em todos os tamanhos", () => {
  const ico = readFileSync(path.join(__dirname, "../src/favicon.ico"));
  const count = ico.readUInt16LE(4);
  assert.equal(count, 3);
  for (let i = 0; i < count; i += 1) {
    const entry = 6 + i * 16;
    const png = ico.subarray(ico.readUInt32LE(entry + 12), ico.readUInt32LE(entry + 12) + ico.readUInt32LE(entry + 8));
    assert.equal(png.toString("latin1", 1, 4), "PNG");
    const size = png.readUInt32BE(16);
    const idat = [];
    for (let p = 8; p < png.length;) {
      const len = png.readUInt32BE(p);
      if (png.toString("latin1", p + 4, p + 8) === "IDAT") idat.push(png.subarray(p + 8, p + 8 + len));
      p += len + 12;
    }
    const raw = inflateSync(Buffer.concat(idat));
    const stride = size * 4;
    const rows = [];
    for (let y = 0; y < size; y += 1) {
      const filter = raw[y * (stride + 1)];
      const row = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
      const up = rows[y - 1] || Buffer.alloc(stride);
      for (let x = 0; x < stride; x += 1) {
        const a = x >= 4 ? row[x - 4] : 0, b = up[x], c = x >= 4 ? up[x - 4] : 0;
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        row[x] = (row[x] + [0, a, b, (a + b) >> 1, paeth][filter]) & 255;
      }
      rows.push(row);
    }
    // Ponto do corpo, abaixo do sorriso: no azul, o vermelho fica bem abaixo do azul.
    const x = Math.floor(size * 0.5) * 4, y = Math.floor(size * 0.65);
    const [r, , b] = rows[y].subarray(x, x + 3);
    assert.ok(b > 150 && b - r > 90, `${size}px: vermelho ${r}, azul ${b}`);
  }
});
