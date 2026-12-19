window.MR = window.MR || {};

/* 纯 JS ZIP 读取：支持 stored / deflate（内置 puff 风格 inflate，兼容旧版 WebView） */
MR.zip = (function () {
  const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const CLORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  function huffBuild(lengths, n) {
    const counts = new Uint16Array(16);
    for (let i = 0; i < n; i++) counts[lengths[i]]++;
    counts[0] = 0;
    const offs = new Uint16Array(16);
    let total = 0;
    for (let len = 1; len <= 15; len++) { offs[len] = total; total += counts[len]; }
    const symbols = new Uint16Array(total);
    for (let i = 0; i < n; i++) {
      const l = lengths[i];
      if (l) symbols[offs[l]++] = i;
    }
    return { counts, symbols };
  }

  function inflateRaw(src, hintSize) {
    let pos = 0, bitbuf = 0, bitcnt = 0;
    let out = new Uint8Array(hintSize && hintSize > 0 ? hintSize : Math.max(1024, src.length * 3));
    let outLen = 0;

    function ensure(extra) {
      if (outLen + extra <= out.length) return;
      let cap = out.length * 2;
      while (cap < outLen + extra) cap *= 2;
      const next = new Uint8Array(cap);
      next.set(out.subarray(0, outLen));
      out = next;
    }
    function bits(n) {
      while (bitcnt < n) {
        if (pos >= src.length) throw new Error("压缩数据意外结束");
        bitbuf |= src[pos++] << bitcnt;
        bitcnt += 8;
      }
      const v = bitbuf & ((1 << n) - 1);
      bitbuf >>>= n;
      bitcnt -= n;
      return v;
    }
    function decode(h) {
      let code = 0, first = 0, index = 0;
      for (let len = 1; len <= 15; len++) {
        code |= bits(1);
        const count = h.counts[len];
        if (code - count < first) return h.symbols[index + (code - first)];
        index += count;
        first += count;
        first <<= 1;
        code <<= 1;
      }
      throw new Error("Huffman 解码失败");
    }
    function decodeBlock(lencode, distcode) {
      for (;;) {
        const sym = decode(lencode);
        if (sym < 256) {
          ensure(1); out[outLen++] = sym;
        } else if (sym === 256) {
          return;
        } else {
          const li = sym - 257;
          if (li >= 29) throw new Error("无效长度码");
          const len = LBASE[li] + bits(LEXT[li]);
          const di = decode(distcode);
          if (di >= 30) throw new Error("无效距离码");
          const dist = DBASE[di] + bits(DEXT[di]);
          if (dist > outLen) throw new Error("无效回溯距离");
          ensure(len);
          for (let k = 0; k < len; k++) {
            out[outLen] = out[outLen - dist];
            outLen++;
          }
        }
      }
    }
    function stored() {
      bitbuf = 0; bitcnt = 0;
      if (pos + 4 > src.length) throw new Error("stored 块损坏");
      const len = src[pos] | (src[pos + 1] << 8);
      const nlen = src[pos + 2] | (src[pos + 3] << 8);
      pos += 4;
      if ((len ^ 0xffff) !== nlen) throw new Error("stored 长度校验失败");
      ensure(len);
      out.set(src.subarray(pos, pos + len), outLen);
      outLen += len; pos += len;
    }
    function fixed() {
      const ll = new Uint8Array(288);
      for (let i = 0; i < 144; i++) ll[i] = 8;
      for (let i = 144; i < 256; i++) ll[i] = 9;
      for (let i = 256; i < 280; i++) ll[i] = 7;
      for (let i = 280; i < 288; i++) ll[i] = 8;
      const dl = new Uint8Array(30);
      for (let i = 0; i < 30; i++) dl[i] = 5;
      decodeBlock(huffBuild(ll, 288), huffBuild(dl, 30));
    }
    function dynamic() {
      const nlen = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
      const lengths = new Uint8Array(320);
      for (let i = 0; i < ncode; i++) lengths[CLORDER[i]] = bits(3);
      const clh = huffBuild(lengths.subarray(0, 19), 19);
      const all = new Uint8Array(nlen + ndist);
      let idx = 0;
      while (idx < nlen + ndist) {
        const sym = decode(clh);
        if (sym < 16) { all[idx++] = sym; }
        else {
          let val = 0, rep;
          if (sym === 16) {
            if (idx === 0) throw new Error("无效重复码");
            val = all[idx - 1]; rep = 3 + bits(2);
          } else if (sym === 17) { rep = 3 + bits(3); }
          else { rep = 11 + bits(7); }
          if (idx + rep > nlen + ndist) throw new Error("码长溢出");
          while (rep--) all[idx++] = val;
        }
      }
      decodeBlock(huffBuild(all.subarray(0, nlen), nlen), huffBuild(all.subarray(nlen), ndist));
    }

    for (;;) {
      const last = bits(1);
      const type = bits(2);
      if (type === 0) stored();
      else if (type === 1) fixed();
      else if (type === 2) dynamic();
      else throw new Error("无效压缩块类型");
      if (last) break;
    }
    return out.subarray(0, outLen);
  }

  function decodeName(bytes, utf8Flag) {
    try { return new TextDecoder("utf-8", { fatal: !utf8Flag }).decode(bytes); }
    catch (e) {
      try { return new TextDecoder("gb18030").decode(bytes); }
      catch (e2) { return new TextDecoder("utf-8").decode(bytes); }
    }
  }

  function readZip(buffer) {
    const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 65535); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("不是有效的 ZIP / EPUB / CBZ 文件");
    const total = dv.getUint16(eocd + 10, true);
    const cdOffset = dv.getUint32(eocd + 16, true);
    let p = cdOffset;
    const entries = [];
    const map = {};
    for (let i = 0; i < total; i++) {
      if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) break;
      const flags = dv.getUint16(p + 8, true);
      const method = dv.getUint16(p + 10, true);
      const crc = dv.getUint32(p + 16, true);
      const compSize = dv.getUint32(p + 20, true);
      const size = dv.getUint32(p + 24, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const localOff = dv.getUint32(p + 42, true);
      const nameBytes = u8.subarray(p + 46, p + 46 + nameLen);
      const name = decodeName(nameBytes, !!(flags & 0x800)).replace(/\\/g, "/");
      const entry = { name, method, crc, compSize, size, localOff, flags };
      entries.push(entry);
      map[name.toLowerCase()] = entry;
      p += 46 + nameLen + extraLen + commentLen;
    }

    function extract(entry) {
      if (!entry) return null;
      const lp = entry.localOff;
      if (lp + 30 > u8.length || dv.getUint32(lp, true) !== 0x04034b50) throw new Error("ZIP 本地文件头损坏：" + entry.name);
      const nl = dv.getUint16(lp + 26, true), el = dv.getUint16(lp + 28, true);
      const start = lp + 30 + nl + el;
      const comp = u8.subarray(start, start + entry.compSize);
      if (entry.method === 0) return comp.slice();
      if (entry.method === 8) return inflateRaw(comp, entry.size || 0);
      throw new Error("不支持的 ZIP 压缩方式：" + entry.method);
    }

    return {
      entries,
      names: entries.map((e) => e.name),
      has: (name) => !!map[String(name).toLowerCase().replace(/^\/+/, "")],
      find: (name) => map[String(name).toLowerCase().replace(/^\/+/, "")] || null,
      get: (name) => {
        const e = map[String(name).toLowerCase().replace(/^\/+/, "")];
        return e ? extract(e) : null;
      },
      extract,
    };
  }

  MR.zip = { readZip, inflateRaw };
  return MR.zip;
})();