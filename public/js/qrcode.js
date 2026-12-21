/*!
 * Self-contained QR Code generator (byte mode, versions 1~12, ECC L/M/Q/H)
 * + styled "block" canvas renderer for the QR 레크리에이션 host screen.
 * No external dependencies. Works in browsers and Node (globalThis.QRRQR).
 */
(function (root) {
  'use strict';

  /* ---------------- Galois field math (GF(256), primitive 0x11d) ---------------- */
  var EXP_TABLE = new Array(256);
  var LOG_TABLE = new Array(256);
  for (var i = 0; i < 8; i++) EXP_TABLE[i] = 1 << i;
  for (var i = 8; i < 256; i++) {
    EXP_TABLE[i] = EXP_TABLE[i - 4] ^ EXP_TABLE[i - 5] ^ EXP_TABLE[i - 6] ^ EXP_TABLE[i - 8];
  }
  for (var i = 0; i < 255; i++) LOG_TABLE[EXP_TABLE[i]] = i;

  function glog(n) {
    if (n < 1) throw new Error('glog(' + n + ')');
    return LOG_TABLE[n];
  }
  function gexp(n) {
    while (n < 0) n += 255;
    while (n >= 256) n -= 255;
    return EXP_TABLE[n];
  }

  /* ---------------- Polynomials ---------------- */
  function QRPolynomial(num, shift) {
    var offset = 0;
    while (offset < num.length && num[offset] === 0) offset++;
    this.num = new Array(num.length - offset + shift);
    for (var i = 0; i < this.num.length; i++) this.num[i] = 0;
    for (var j = 0; j < num.length - offset; j++) this.num[j] = num[j + offset];
  }
  QRPolynomial.prototype.getAt = function (i) { return this.num[i]; };
  QRPolynomial.prototype.getLength = function () { return this.num.length; };
  QRPolynomial.prototype.multiply = function (other) {
    var num = new Array(this.getLength() + other.getLength() - 1);
    for (var i = 0; i < num.length; i++) num[i] = 0;
    for (var r = 0; r < this.getLength(); r++) {
      for (var c = 0; c < other.getLength(); c++) {
        if (this.getAt(r) !== 0 && other.getAt(c) !== 0) {
          num[r + c] ^= gexp(glog(this.getAt(r)) + glog(other.getAt(c)));
        }
      }
    }
    return new QRPolynomial(num, 0);
  };
  QRPolynomial.prototype.mod = function (other) {
    if (this.getLength() - other.getLength() < 0) return this;
    var ratio = glog(this.getAt(0)) - glog(other.getAt(0));
    var num = this.num.slice();
    for (var i = 0; i < other.getLength(); i++) {
      if (other.getAt(i) !== 0) num[i] ^= gexp(glog(other.getAt(i)) + ratio);
    }
    return new QRPolynomial(num, 0).mod(other);
  };

  /* ---------------- Bit buffer ---------------- */
  function QRBitBuffer() { this.buffer = []; this.length = 0; }
  QRBitBuffer.prototype.put = function (num, length) {
    for (var i = 0; i < length; i++) this.putBit(((num >>> (length - i - 1)) & 1) === 1);
  };
  QRBitBuffer.prototype.putBit = function (bit) {
    var bufIndex = Math.floor(this.length / 8);
    if (this.buffer.length <= bufIndex) this.buffer.push(0);
    if (bit) this.buffer[bufIndex] |= (0x80 >>> (this.length % 8));
    this.length++;
  };
  QRBitBuffer.prototype.getLengthInBits = function () { return this.length; };

  /* ---------------- Constants & tables ---------------- */
  var EC_LEVEL = { L: 1, M: 0, Q: 3, H: 2 }; // format-info bits

  // [blockCount, totalCodewordsPerBlock, dataCodewordsPerBlock, ...]
  var RS_BLOCK_TABLE = {
    1: { L: [1, 26, 19], M: [1, 26, 16], Q: [1, 26, 13], H: [1, 26, 9] },
    2: { L: [1, 44, 34], M: [1, 44, 28], Q: [1, 44, 22], H: [1, 44, 16] },
    3: { L: [1, 70, 55], M: [1, 70, 44], Q: [2, 35, 17], H: [2, 35, 13] },
    4: { L: [1, 100, 80], M: [2, 50, 32], Q: [2, 50, 24], H: [4, 25, 9] },
    5: { L: [1, 134, 108], M: [2, 67, 43], Q: [2, 33, 15, 2, 34, 16], H: [2, 33, 11, 2, 34, 12] },
    6: { L: [2, 86, 68], M: [4, 43, 27], Q: [4, 43, 19], H: [4, 43, 15] },
    7: { L: [2, 98, 78], M: [4, 49, 31], Q: [2, 32, 14, 4, 33, 15], H: [4, 39, 13, 1, 40, 14] },
    8: { L: [2, 121, 97], M: [2, 60, 38, 2, 61, 39], Q: [4, 40, 18, 2, 41, 19], H: [4, 40, 14, 2, 41, 15] },
    9: { L: [2, 146, 116], M: [3, 58, 36, 2, 59, 37], Q: [4, 36, 16, 4, 37, 17], H: [4, 36, 12, 4, 37, 13] },
    10: { L: [2, 86, 68, 2, 87, 69], M: [4, 69, 43, 1, 70, 44], Q: [6, 43, 19, 2, 44, 20], H: [6, 43, 15, 2, 44, 16] },
    11: { L: [4, 101, 81], M: [1, 80, 50, 4, 81, 51], Q: [4, 50, 22, 4, 51, 23], H: [3, 36, 12, 8, 37, 13] },
    12: { L: [2, 116, 92, 2, 117, 93], M: [6, 58, 36, 2, 59, 37], Q: [4, 46, 20, 6, 47, 21], H: [7, 42, 14, 4, 43, 15] }
  };

  var PATTERN_POSITION_TABLE = [
    [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
    [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58]
  ];

  var G15 = (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | (1 << 0);
  var G15_MASK = (1 << 14) | (1 << 12) | (1 << 10) | (1 << 4) | (1 << 1);
  var G18 = (1 << 12) | (1 << 11) | (1 << 10) | (1 << 9) | (1 << 8) | (1 << 5) | (1 << 2) | (1 << 0);

  function getBCHDigit(data) {
    var digit = 0;
    while (data !== 0) { digit++; data >>>= 1; }
    return digit;
  }
  function getBCHTypeInfo(data) {
    var d = data << 10;
    while (getBCHDigit(d) - getBCHDigit(G15) >= 0) d ^= (G15 << (getBCHDigit(d) - getBCHDigit(G15)));
    return ((data << 10) | d) ^ G15_MASK;
  }
  function getBCHTypeNumber(data) {
    var d = data << 12;
    while (getBCHDigit(d) - getBCHDigit(G18) >= 0) d ^= (G18 << (getBCHDigit(d) - getBCHDigit(G18)));
    return (data << 12) | d;
  }
  function getMask(maskPattern, i, j) {
    switch (maskPattern) {
      case 0: return (i + j) % 2 === 0;
      case 1: return i % 2 === 0;
      case 2: return j % 3 === 0;
      case 3: return (i + j) % 3 === 0;
      case 4: return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0;
      case 5: return (i * j) % 2 + (i * j) % 3 === 0;
      case 6: return ((i * j) % 2 + (i * j) % 3) % 2 === 0;
      case 7: return ((i * j) % 3 + (i + j) % 2) % 2 === 0;
      default: throw new Error('bad maskPattern:' + maskPattern);
    }
  }
  function getErrorCorrectPolynomial(errorCorrectLength) {
    var a = new QRPolynomial([1], 0);
    for (var i = 0; i < errorCorrectLength; i++) {
      a = a.multiply(new QRPolynomial([1, gexp(i)], 0));
    }
    return a;
  }
  function getLengthInBits(mode, type) {
    // Only byte mode (mode = 4) is used here.
    if (mode !== 4) throw new Error('unsupported mode: ' + mode);
    return type < 10 ? 8 : 16;
  }
  function getRSBlocks(typeNumber, ecLabel) {
    var raw = RS_BLOCK_TABLE[typeNumber] && RS_BLOCK_TABLE[typeNumber][ecLabel];
    if (!raw) throw new Error('bad rs block @ typeNumber:' + typeNumber + '/ecLevel:' + ecLabel);
    var rsBlocks = [];
    for (var i = 0; i < raw.length; i += 3) {
      var count = raw[i], totalCount = raw[i + 1], dataCount = raw[i + 2];
      for (var j = 0; j < count; j++) rsBlocks.push({ totalCount: totalCount, dataCount: dataCount });
    }
    return rsBlocks;
  }

  /* ---------------- Model ---------------- */
  function QRCodeModel(typeNumber, ecLabel) {
    this.typeNumber = typeNumber;
    this.ecLabel = ecLabel;
    this.errorCorrectionLevel = EC_LEVEL[ecLabel];
    this.modules = null;
    this.moduleCount = 0;
    this.dataCache = null;
    this.dataList = [];
  }

  QRCodeModel.prototype.addData = function (dataStr) {
    this.dataList.push({ mode: 4, data: dataStr });
    this.dataCache = null;
  };
  QRCodeModel.prototype.isDark = function (row, col) { return this.modules[row][col]; };
  QRCodeModel.prototype.getModuleCount = function () { return this.moduleCount; };

  QRCodeModel.prototype.make = function () {
    this.makeImpl(false, this.getBestMaskPattern());
  };
  QRCodeModel.prototype.getBestMaskPattern = function () {
    var minLostPoint = 0, pattern = 0;
    for (var i = 0; i < 8; i++) {
      this.makeImpl(true, i);
      var lostPoint = this.getLostPoint();
      if (i === 0 || minLostPoint > lostPoint) { minLostPoint = lostPoint; pattern = i; }
    }
    return pattern;
  };
  QRCodeModel.prototype.makeImpl = function (test, maskPattern) {
    this.moduleCount = this.typeNumber * 4 + 17;
    this.modules = new Array(this.moduleCount);
    for (var row = 0; row < this.moduleCount; row++) {
      this.modules[row] = new Array(this.moduleCount);
      for (var col = 0; col < this.moduleCount; col++) this.modules[row][col] = null;
    }
    this.setupPositionProbePattern(0, 0);
    this.setupPositionProbePattern(this.moduleCount - 7, 0);
    this.setupPositionProbePattern(0, this.moduleCount - 7);
    this.setupPositionAdjustPattern();
    this.setupTimingPattern();
    this.setupTypeInfo(test, maskPattern);
    if (this.typeNumber >= 7) this.setupTypeNumber(test);
    if (this.dataCache == null) {
      this.dataCache = QRCodeModel.createData(this.typeNumber, this.ecLabel, this.dataList);
    }
    this.mapData(this.dataCache, maskPattern);
  };
  QRCodeModel.prototype.setupPositionProbePattern = function (row, col) {
    for (var r = -1; r <= 7; r++) {
      if (row + r <= -1 || this.moduleCount <= row + r) continue;
      for (var c = -1; c <= 7; c++) {
        if (col + c <= -1 || this.moduleCount <= col + c) continue;
        if ((0 <= r && r <= 6 && (c === 0 || c === 6)) ||
            (0 <= c && c <= 6 && (r === 0 || r === 6)) ||
            (2 <= r && r <= 4 && 2 <= c && c <= 4)) {
          this.modules[row + r][col + c] = true;
        } else {
          this.modules[row + r][col + c] = false;
        }
      }
    }
  };
  QRCodeModel.prototype.setupTimingPattern = function () {
    for (var r = 8; r < this.moduleCount - 8; r++) {
      if (this.modules[r][6] != null) continue;
      this.modules[r][6] = (r % 2 === 0);
    }
    for (var c = 8; c < this.moduleCount - 8; c++) {
      if (this.modules[6][c] != null) continue;
      this.modules[6][c] = (c % 2 === 0);
    }
  };
  QRCodeModel.prototype.setupPositionAdjustPattern = function () {
    var pos = PATTERN_POSITION_TABLE[this.typeNumber - 1];
    for (var i = 0; i < pos.length; i++) {
      for (var j = 0; j < pos.length; j++) {
        var row = pos[i], col = pos[j];
        if (this.modules[row][col] != null) continue;
        for (var r = -2; r <= 2; r++) {
          for (var c = -2; c <= 2; c++) {
            if (r === -2 || r === 2 || c === -2 || c === 2 || (r === 0 && c === 0)) {
              this.modules[row + r][col + c] = true;
            } else {
              this.modules[row + r][col + c] = false;
            }
          }
        }
      }
    }
  };
  QRCodeModel.prototype.setupTypeNumber = function (test) {
    var bits = getBCHTypeNumber(this.typeNumber);
    for (var i = 0; i < 18; i++) {
      var mod = (!test && ((bits >> i) & 1) === 1);
      this.modules[Math.floor(i / 3)][i % 3 + this.moduleCount - 8 - 3] = mod;
    }
    for (var j = 0; j < 18; j++) {
      var mod2 = (!test && ((bits >> j) & 1) === 1);
      this.modules[j % 3 + this.moduleCount - 8 - 3][Math.floor(j / 3)] = mod2;
    }
  };
  QRCodeModel.prototype.setupTypeInfo = function (test, maskPattern) {
    var data = (this.errorCorrectionLevel << 3) | maskPattern;
    var bits = getBCHTypeInfo(data);
    for (var i = 0; i < 15; i++) {
      var mod = (!test && ((bits >> i) & 1) === 1);
      if (i < 6) this.modules[i][8] = mod;
      else if (i < 8) this.modules[i + 1][8] = mod;
      else this.modules[this.moduleCount - 15 + i][8] = mod;
    }
    for (var j = 0; j < 15; j++) {
      var mod2 = (!test && ((bits >> j) & 1) === 1);
      if (j < 8) this.modules[8][this.moduleCount - j - 1] = mod2;
      else if (j < 9) this.modules[8][15 - j - 1 + 1] = mod2;
      else this.modules[8][15 - j - 1] = mod2;
    }
    // fixed module
    this.modules[this.moduleCount - 8][8] = (!test);
  };
  QRCodeModel.prototype.mapData = function (data, maskPattern) {
    var inc = -1;
    var row = this.moduleCount - 1;
    var bitIndex = 7;
    var byteIndex = 0;
    for (var col = this.moduleCount - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      while (true) {
        for (var c = 0; c < 2; c++) {
          if (this.modules[row][col - c] == null) {
            var dark = false;
            if (byteIndex < data.length) {
              dark = (((data[byteIndex] >>> bitIndex) & 1) === 1);
            }
            var mask = getMask(maskPattern, row, col - c);
            if (mask) dark = !dark;
            this.modules[row][col - c] = dark;
            bitIndex--;
            if (bitIndex === -1) { byteIndex++; bitIndex = 7; }
          }
        }
        row += inc;
        if (row < 0 || this.moduleCount <= row) {
          row -= inc;
          inc = -inc;
          break;
        }
      }
    }
  };
  QRCodeModel.prototype.getLostPoint = function () {
    var moduleCount = this.moduleCount;
    var lostPoint = 0;
    var row, col, r, c, sameCount, dark;

    // Level 1
    for (row = 0; row < moduleCount; row++) {
      for (col = 0; col < moduleCount; col++) {
        sameCount = 0;
        dark = this.modules[row][col];
        for (r = -1; r <= 1; r++) {
          if (row + r < 0 || moduleCount <= row + r) continue;
          for (c = -1; c <= 1; c++) {
            if (col + c < 0 || moduleCount <= col + c) continue;
            if (r === 0 && c === 0) continue;
            if (dark === this.modules[row + r][col + c]) sameCount++;
          }
        }
        if (sameCount > 5) lostPoint += (3 + sameCount - 5);
      }
    }
    // Level 2
    for (row = 0; row < moduleCount - 1; row++) {
      for (col = 0; col < moduleCount - 1; col++) {
        var count = 0;
        if (this.modules[row][col]) count++;
        if (this.modules[row + 1][col]) count++;
        if (this.modules[row][col + 1]) count++;
        if (this.modules[row + 1][col + 1]) count++;
        if (count === 0 || count === 4) lostPoint += 3;
      }
    }
    // Level 3
    for (row = 0; row < moduleCount; row++) {
      for (col = 0; col < moduleCount - 6; col++) {
        if (this.modules[row][col] && !this.modules[row][col + 1] && this.modules[row][col + 2] &&
            this.modules[row][col + 3] && this.modules[row][col + 4] && !this.modules[row][col + 5] &&
            this.modules[row][col + 6]) lostPoint += 40;
      }
    }
    for (row = 0; row < moduleCount - 6; row++) {
      for (col = 0; col < moduleCount; col++) {
        if (this.modules[row][col] && !this.modules[row + 1][col] && this.modules[row + 2][col] &&
            this.modules[row + 3][col] && this.modules[row + 4][col] && !this.modules[row + 5][col] &&
            this.modules[row + 6][col]) lostPoint += 40;
      }
    }
    // Level 4
    var darkCount = 0;
    for (col = 0; col < moduleCount; col++) {
      for (row = 0; row < moduleCount; row++) {
        if (this.modules[row][col]) darkCount++;
      }
    }
    var ratio = Math.abs(100 * darkCount / moduleCount / moduleCount - 50) / 5;
    lostPoint += ratio * 10;
    return lostPoint;
  };

  function createData(typeNumber, ecLabel, dataList) {
    var rsBlocks = getRSBlocks(typeNumber, ecLabel);
    var buffer = new QRBitBuffer();
    for (var i = 0; i < dataList.length; i++) {
      var data = dataList[i];
      buffer.put(data.mode, 4);
      buffer.put(data.data.length, getLengthInBits(data.mode, typeNumber));
      for (var b = 0; b < data.data.length; b++) buffer.put(data.data[b], 8);
    }
    var totalDataCount = 0;
    for (var k = 0; k < rsBlocks.length; k++) totalDataCount += rsBlocks[k].dataCount;

    if (buffer.getLengthInBits() > totalDataCount * 8) {
      throw new Error('code length overflow. (' + buffer.getLengthInBits() + '>' + (totalDataCount * 8) + ')');
    }
    if (buffer.getLengthInBits() + 4 <= totalDataCount * 8) buffer.put(0, 4);
    while (buffer.getLengthInBits() % 8 !== 0) buffer.putBit(false);
    while (true) {
      if (buffer.getLengthInBits() >= totalDataCount * 8) break;
      buffer.put(0xEC, 8);
      if (buffer.getLengthInBits() >= totalDataCount * 8) break;
      buffer.put(0x11, 8);
    }
    return createBytes(buffer, rsBlocks);
  }

  function createBytes(buffer, rsBlocks) {
    var offset = 0;
    var maxDcCount = 0, maxEcCount = 0;
    var dcdata = new Array(rsBlocks.length);
    var ecdata = new Array(rsBlocks.length);
    for (var r = 0; r < rsBlocks.length; r++) {
      var dcCount = rsBlocks[r].dataCount;
      var ecCount = rsBlocks[r].totalCount - dcCount;
      maxDcCount = Math.max(maxDcCount, dcCount);
      maxEcCount = Math.max(maxEcCount, ecCount);
      dcdata[r] = new Array(dcCount);
      for (var i = 0; i < dcCount; i++) dcdata[r][i] = 0xff & buffer.buffer[i + offset];
      offset += dcCount;

      var rsPoly = getErrorCorrectPolynomial(ecCount);
      var rawPoly = new QRPolynomial(dcdata[r], rsPoly.getLength() - 1);
      var modPoly = rawPoly.mod(rsPoly);
      ecdata[r] = new Array(rsPoly.getLength() - 1);
      for (var j = 0; j < ecdata[r].length; j++) {
        var modIndex = j + modPoly.getLength() - ecdata[r].length;
        ecdata[r][j] = (modIndex >= 0) ? modPoly.getAt(modIndex) : 0;
      }
    }
    var totalCodeCount = 0;
    for (var n = 0; n < rsBlocks.length; n++) totalCodeCount += rsBlocks[n].totalCount;
    var data = new Array(totalCodeCount);
    var index = 0;
    for (var d = 0; d < maxDcCount; d++) {
      for (var r2 = 0; r2 < rsBlocks.length; r2++) {
        if (d < dcdata[r2].length) data[index++] = dcdata[r2][d];
      }
    }
    for (var e = 0; e < maxEcCount; e++) {
      for (var r3 = 0; r3 < rsBlocks.length; r3++) {
        if (e < ecdata[r3].length) data[index++] = ecdata[r3][e];
      }
    }
    return data;
  }

  QRCodeModel.createData = createData;

  /* ---------------- Public API ---------------- */
  function toUtf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') return Array.prototype.slice.call(new TextEncoder().encode(str));
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return out;
  }

  /**
   * Encode text into a QR matrix.
   * @returns {{size:number, modules:boolean[][], version:number, ec:string, mask:number}}
   */
  function encode(text, ecLabel) {
    ecLabel = ecLabel || 'M';
    if (!RS_BLOCK_TABLE[1][ecLabel]) throw new Error('bad ec level ' + ecLabel);
    var bytes = toUtf8Bytes(String(text));
    var lastErr = null;
    for (var type = 1; type <= 12; type++) {
      try {
        var qr = new QRCodeModel(type, ecLabel);
        qr.addData(bytes);
        qr.make();
        return { size: qr.getModuleCount(), modules: qr.modules, version: type, ec: ecLabel };
      } catch (err) { lastErr = err; }
    }
    throw lastErr || new Error('data too long');
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /**
   * Draw a styled QR ("block" modules) on a canvas.
   * style: { dark:'#0f172a', light:'#ffffff', palette?:[c1,c2,c3], quiet:4, radius:0.22, inset:0.04 }
   * Multi-block palette paints module blocks in cycling colors on a white quiet-zone card
   * while keeping the finder patterns dark for reliable scanning.
   */
  function renderCanvas(canvas, text, opts) {
    opts = opts || {};
    var ec = opts.ec || 'M';
    var quiet = (opts.quiet == null) ? 4 : opts.quiet;
    var inset = (opts.inset == null) ? 0.03 : opts.inset;
    var radiusRatio = (opts.radius == null) ? 0.24 : opts.radius;
    var dark = opts.dark || '#0f172a';
    var light = opts.light || '#ffffff';
    var palette = opts.palette || null;

    var qr = encode(text, ec);
    var n = qr.size;
    var total = n + quiet * 2;
    var size = opts.size || Math.min(canvas.clientWidth || 360, canvas.clientHeight || 360) || 360;
    var dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    if (canvas.style) { canvas.style.width = size + 'px'; canvas.style.height = size + 'px'; }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, size, size);

    var cell = size / total;
    var pad = cell * inset;
    var r = cell * radiusRatio;

    // Which modules belong to a finder pattern (drawn as one crisp dark block ring)?
    function inFinder(row, col) {
      var c1 = row < 8 && col < 8;
      var c2 = row < 8 && col >= n - 8;
      var c3 = row >= n - 8 && col < 8;
      return c1 || c2 || c3;
    }

    for (var row = 0; row < n; row++) {
      for (var col = 0; col < n; col++) {
        if (!qr.modules[row][col]) continue;
        var x = (col + quiet) * cell + pad;
        var y = (row + quiet) * cell + pad;
        var w = cell - pad * 2;
        var color = dark;
        if (palette && !inFinder(row, col)) {
          // diagonal block bands create the "multi-block" mosaic look
          var band = Math.floor((row + col) / 3) % palette.length;
          color = palette[(band + palette.length) % palette.length];
        }
        ctx.fillStyle = color;
        drawRoundedRect(ctx, x, y, w, w, r * (w / cell));
        ctx.fill();
      }
    }

    // Crisp dark finder rings (ensures scanners lock on quickly)
    function drawFinder(fr, fc) {
      var x = (fc + quiet) * cell, y = (fr + quiet) * cell, s = cell * 7;
      ctx.fillStyle = dark;
      drawRoundedRect(ctx, x, y, s, s, cell * 1.2); ctx.fill();
      ctx.fillStyle = light;
      var g = cell, iw = s - g * 2;
      drawRoundedRect(ctx, x + g, y + g, iw, iw, cell * 0.8); ctx.fill();
      ctx.fillStyle = dark;
      var g2 = cell * 2, iw2 = s - g2 * 2;
      drawRoundedRect(ctx, x + g2, y + g2, iw2, iw2, cell * 0.5); ctx.fill();
    }
    drawFinder(0, 0);
    drawFinder(0, n - 7);
    drawFinder(n - 7, 0);

    return { size: size, version: qr.version, ec: qr.ec, modules: n, text: text };
  }

  root.QRRQR = { encode: encode, renderCanvas: renderCanvas, _encodeBytes: toUtf8Bytes };
})(typeof window !== 'undefined' ? window : globalThis);
