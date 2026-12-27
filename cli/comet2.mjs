#!/usr/bin/env node

// src/cli/comet2.ts
import { createInterface } from "node:readline";
import { setImmediate, setTimeout as sleep } from "node:timers/promises";

// src/core/charset.ts
var KANA_FIRST = 161;
var KANA_LAST = 223;
var KANA_UNICODE_FIRST = 65377;
function encodeChar(ch) {
  const code = ch.codePointAt(0);
  if (code === void 0) return null;
  if (ch === "¥") return 92;
  if (ch === "‾") return 126;
  if (code >= 32 && code <= 126) return code;
  const kana = code - KANA_UNICODE_FIRST + KANA_FIRST;
  if (kana >= KANA_FIRST && kana <= KANA_LAST) return kana;
  return null;
}
function decodeChar(code) {
  if (code === 92) return "¥";
  if (code >= 32 && code <= 126) return String.fromCharCode(code);
  if (code >= KANA_FIRST && code <= KANA_LAST) {
    return String.fromCharCode(code - KANA_FIRST + KANA_UNICODE_FIRST);
  }
  return null;
}
function encodeText(text) {
  const codes = [];
  for (const ch of text) {
    const code = encodeChar(ch);
    if (code === null) return { invalid: ch };
    codes.push(code);
  }
  return { codes };
}

// src/core/spec.ts
function def(op, name, form, eaUse, fr, group, title) {
  const length = form === "r,adr,x" || form === "adr,x" ? 2 : 1;
  return { op, name, form, length, eaUse, fr, group, title };
}
var INSTRUCTIONS = [
  def(0, "NOP", "none", "none", "-", "その他", "何もしない"),
  def(16, "LD", "r,adr,x", "read", "o*1", "転送", "ロード"),
  def(17, "ST", "r,adr,x", "write", "-", "転送", "ストア"),
  def(18, "LAD", "r,adr,x", "value", "-", "転送", "ロードアドレス"),
  def(20, "LD", "r1,r2", "none", "o*1", "転送", "ロード"),
  def(32, "ADDA", "r,adr,x", "read", "o", "計算", "算術加算"),
  def(33, "SUBA", "r,adr,x", "read", "o", "計算", "算術減算"),
  def(34, "ADDL", "r,adr,x", "read", "o", "計算", "論理加算"),
  def(35, "SUBL", "r,adr,x", "read", "o", "計算", "論理減算"),
  def(36, "ADDA", "r1,r2", "none", "o", "計算", "算術加算"),
  def(37, "SUBA", "r1,r2", "none", "o", "計算", "算術減算"),
  def(38, "ADDL", "r1,r2", "none", "o", "計算", "論理加算"),
  def(39, "SUBL", "r1,r2", "none", "o", "計算", "論理減算"),
  def(48, "AND", "r,adr,x", "read", "o*1", "計算", "論理積"),
  def(49, "OR", "r,adr,x", "read", "o*1", "計算", "論理和"),
  def(50, "XOR", "r,adr,x", "read", "o*1", "計算", "排他的論理和"),
  def(52, "AND", "r1,r2", "none", "o*1", "計算", "論理積"),
  def(53, "OR", "r1,r2", "none", "o*1", "計算", "論理和"),
  def(54, "XOR", "r1,r2", "none", "o*1", "計算", "排他的論理和"),
  def(64, "CPA", "r,adr,x", "read", "o*1", "比較と分岐", "算術比較"),
  def(65, "CPL", "r,adr,x", "read", "o*1", "比較と分岐", "論理比較"),
  def(68, "CPA", "r1,r2", "none", "o*1", "比較と分岐", "算術比較"),
  def(69, "CPL", "r1,r2", "none", "o*1", "比較と分岐", "論理比較"),
  def(80, "SLA", "r,adr,x", "count", "o*2", "計算", "算術左シフト"),
  def(81, "SRA", "r,adr,x", "count", "o*2", "計算", "算術右シフト"),
  def(82, "SLL", "r,adr,x", "count", "o*2", "計算", "論理左シフト"),
  def(83, "SRL", "r,adr,x", "count", "o*2", "計算", "論理右シフト"),
  def(97, "JMI", "adr,x", "jump", "-", "比較と分岐", "負分岐"),
  def(98, "JNZ", "adr,x", "jump", "-", "比較と分岐", "非零分岐"),
  def(99, "JZE", "adr,x", "jump", "-", "比較と分岐", "零分岐"),
  def(100, "JUMP", "adr,x", "jump", "-", "比較と分岐", "無条件分岐"),
  def(101, "JPL", "adr,x", "jump", "-", "比較と分岐", "正分岐"),
  def(102, "JOV", "adr,x", "jump", "-", "比較と分岐", "オーバフロー分岐"),
  def(112, "PUSH", "adr,x", "value", "-", "スタックと呼び出し", "プッシュ"),
  def(113, "POP", "r", "none", "-", "スタックと呼び出し", "ポップ"),
  def(128, "CALL", "adr,x", "jump", "-", "スタックと呼び出し", "コール"),
  def(129, "RET", "none", "none", "-", "スタックと呼び出し", "リターン"),
  def(240, "SVC", "adr,x", "service", "-", "その他", "スーパバイザコール")
];
var byOp = new Map(INSTRUCTIONS.map((d) => [d.op, d]));
function findByOp(op) {
  return byOp.get(op);
}
var DEFAULT_ORIGIN = 4096;
var UNWRITTEN = 52685;
var OS_ADDRESS = 65280;
var PROGRAM_LIMIT = OS_ADDRESS - 256;
var SVC_IN = 1;
var SVC_OUT = 2;
var IN_BUFFER_WORDS = 256;
function hex4(value) {
  return (value & 65535).toString(16).toUpperCase().padStart(4, "0");
}
function toSigned(value) {
  return value & 32768 ? value - 65536 : value;
}

// src/core/disassemble.ts
function decode(word, next) {
  const def2 = findByOp(word >> 8);
  const r = word >> 4 & 15;
  const x = word & 15;
  if (!def2 || r > 7 || x > 7) return null;
  const { name, form, length } = def2;
  const usesR = form === "r" || form === "r1,r2" || form === "r,adr,x";
  const usesX = form !== "none" && form !== "r";
  if (!usesR && r !== 0 || !usesX && x !== 0) return null;
  const operands = usesR ? [`GR${r}`] : [];
  if (form === "r1,r2") operands.push(`GR${x}`);
  if (length === 2) {
    if (next === void 0) return null;
    operands.push(`#${hex4(next)}`);
    if (x !== 0) operands.push(`GR${x}`);
  }
  return { name, operand: operands.join(","), length };
}

// src/core/machine.ts
var EOF = /* @__PURE__ */ Symbol("eof");
function arithmetic(value) {
  return { value: value & 65535, of: value < -32768 || value > 32767 ? 1 : 0 };
}
function logical(value) {
  return { value: value & 65535, of: value < 0 || value > 65535 ? 1 : 0 };
}
function shift(name, start2, count) {
  const out = [];
  let v = start2;
  for (let i = 0; i < Math.min(count, 17); i++) {
    const sign = v & 32768;
    switch (name) {
      case "SLA":
        out.push(v >> 14 & 1);
        v = sign | v << 1 & 32767;
        break;
      case "SRA":
        out.push(v & 1);
        v = sign | v >> 1;
        break;
      case "SLL":
        out.push(v >> 15);
        v = v << 1 & 65535;
        break;
      default:
        out.push(v & 1);
        v >>= 1;
    }
  }
  return { value: v, of: out.at(-1) ?? 0, out };
}
var UNDO_LIMIT = 1e4;
var Machine = class {
  gr = new Uint16Array(8);
  mem = new Uint16Array(65536).fill(UNWRITTEN);
  /** 一度でも書かれた番地は 1。値が CDCD かどうかでは、本当に CDCD を書いた場所と区別できない。 */
  written = new Uint8Array(65536);
  sp;
  pr;
  flags = { of: 0, sf: 0, zf: 0 };
  status = { kind: "ready" };
  /** 実行中、または直前に終わった命令。 */
  record = null;
  /** 完了した命令の数。 */
  steps = 0;
  output = [];
  input = [];
  pending = { a: 0, b: 0 };
  history = [];
  constructor(init) {
    for (const [address, value] of init.memory ?? []) this.store(address, value);
    for (const [n, value] of Object.entries(init.gr ?? {})) this.gr[Number(n)] = value;
    for (const line of init.input ?? []) {
      const invalid = this.provideInput(line);
      if (invalid !== null) throw new Error(`入力の「${invalid}」は文字の符号表にない`);
    }
    this.sp = OS_ADDRESS - 1;
    this.store(this.sp, OS_ADDRESS);
    this.pr = init.start;
  }
  store(address, value) {
    if (!this.written[address]) this.history.at(-1)?.fresh.push(address);
    this.mem[address] = value;
    this.written[address] = 1;
  }
  get midInstruction() {
    return this.record !== null && this.record.stage !== "execute";
  }
  get finished() {
    return this.status.kind === "halted" || this.status.kind === "error";
  }
  /** 1 レコードを入力待ち行列に入れる。符号化できない文字があれば、入れずにその文字を返す。 */
  provideInput(line) {
    const encoded = encodeText(line);
    if ("invalid" in encoded) return encoded.invalid;
    this.input.push(encoded.codes);
    this.wake();
    return null;
  }
  provideEof() {
    this.input.push(EOF);
    this.wake();
  }
  wake() {
    if (this.status.kind === "waiting-input") this.status = { kind: "ready" };
  }
  /** 1 段階だけ進める。進めたら true。 */
  advance() {
    if (this.status.kind !== "ready") return false;
    if (!this.midInstruction) return this.fetch();
    if (this.record.stage === "fetch") {
      this.operand(this.record);
      return true;
    }
    return this.execute(this.record);
  }
  /** 実行中の命令を終わらせる。命令の境目にいれば次の 1 命令を実行する。 */
  step() {
    const before = this.steps;
    while (this.steps === before) if (!this.advance()) return false;
    return true;
  }
  get canUndo() {
    return this.history.length > 0;
  }
  /** 実行中の命令、なければ直前の命令を、なかったことにする。読んだ入力は戻すので、進め直すと同じことが起きる。 */
  undo() {
    const last = this.history.pop();
    if (!last) return false;
    const { record, fresh, line } = last;
    for (const { place, before } of record.changes.toReversed()) this.assign(place, before);
    for (const address of fresh) this.written[address] = 0;
    if (line !== void 0) this.input.unshift(line);
    this.output.length = last.outputs;
    this.pr = record.address;
    this.steps = last.steps;
    this.status = { kind: "ready" };
    this.record = this.history.at(-1)?.record ?? null;
    return true;
  }
  /** 終了・入力待ち・上限のいずれかまで実行する。上限に達したら false。until 番地の命令の手前でも止まる。 */
  run(maxSteps, until = null) {
    for (let i = 0; i < maxSteps; i++) if (!this.step() || this.pr === until) return true;
    return this.status.kind !== "ready";
  }
  fail(message) {
    this.status = { kind: "error", message };
    return false;
  }
  fetch() {
    const address = this.pr;
    const word = this.mem[address];
    const def2 = findByOp(word >> 8) ?? null;
    const record = {
      address,
      stage: "fetch",
      fetched: [{ address, value: word, by: "cpu" }],
      def: def2,
      r: word >> 4 & 15,
      x: word & 15,
      ea: null,
      reads: [],
      writes: [],
      changes: [],
      flows: [],
      branch: null,
      shiftedOut: null,
      notes: []
    };
    this.record = record;
    this.history.push({ record, steps: this.steps, outputs: this.output.length, fresh: [] });
    if (this.history.length >= UNDO_LIMIT * 2) this.history = this.history.slice(-UNDO_LIMIT);
    if (def2 === null) {
      return this.fail(`${hex4(address)} 番地の語 ${hex4(word)} は、対応する命令がない（OP=${hex4(word).slice(0, 2)}）`);
    }
    const usesR = def2.form === "r" || def2.form === "r1,r2" || def2.form === "r,adr,x";
    const usesX = def2.form === "r1,r2" || def2.length === 2;
    if (usesR && record.r > 7 || usesX && record.x > 7) {
      return this.fail(`${hex4(address)} 番地の語 ${hex4(word)} は、存在しないレジスタを指定している（GR は 0〜7）`);
    }
    if (def2.length === 2) {
      const second = address + 1 & 65535;
      record.fetched.push({ address: second, value: this.mem[second], by: "cpu" });
    }
    this.pr = address + def2.length & 65535;
    return true;
  }
  read(record, address) {
    const value = this.mem[address];
    record.reads.push({ address, value, by: "cpu" });
    return value;
  }
  operand(record) {
    const def2 = record.def;
    record.stage = "operand";
    if (def2.length === 2) {
      const adr = record.fetched[1].value;
      const index = record.x === 0 ? null : { n: record.x, value: this.gr[record.x] };
      const sum = adr + (index?.value ?? 0);
      record.ea = { adr, index, address: sum & 65535, wrapped: sum > 65535 };
    }
    const ea = record.ea?.address ?? 0;
    let b = ea;
    if (def2.form === "r1,r2") b = this.gr[record.x];
    else if (def2.eaUse === "read") b = this.read(record, ea);
    else if (def2.name === "POP" || def2.name === "RET") b = this.read(record, this.sp);
    this.pending = { a: this.gr[record.r & 7], b };
  }
  // ---- 実行・書き戻し ----
  current(place) {
    switch (place.kind) {
      case "gr":
        return this.gr[place.n];
      case "sp":
        return this.sp;
      case "pr":
        return this.pr;
      case "fr":
        return this.flags.of << 2 | this.flags.sf << 1 | this.flags.zf;
      default:
        return this.mem[place.address];
    }
  }
  assign(place, value) {
    switch (place.kind) {
      case "gr":
        this.gr[place.n] = value;
        break;
      case "sp":
        this.sp = value;
        break;
      case "pr":
        this.pr = value;
        break;
      case "fr":
        this.flags = { of: value >> 2, sf: value >> 1 & 1, zf: value & 1 };
        break;
      default:
        this.store(place.address, value);
    }
  }
  write(record, place, value, by = "cpu") {
    const before = this.current(place);
    this.assign(place, value);
    if (place.kind === "mem" || place.kind === "adr-field") record.writes.push({ address: place.address, value, by });
    record.changes.push({ place, before, after: value, by });
  }
  setFlags(record, of, sf, zf) {
    this.write(record, { kind: "fr" }, of << 2 | sf << 1 | zf);
  }
  /** 演算結果をレジスタに入れ、SF・ZF を結果の語から決める（1.1(5)）。 */
  result(record, { value, of }) {
    this.write(record, { kind: "gr", n: record.r }, value);
    this.setFlags(record, of, value >> 15, value === 0 ? 1 : 0);
  }
  /** 実効アドレスの値そのものの出所。指標がなければ命令の中の番地部だけ。 */
  addressSources(record) {
    const sources = [{ kind: "adr-field", address: record.fetched[1].address }];
    if (record.x !== 0) sources.push({ kind: "gr", n: record.x });
    return sources;
  }
  jump(record, condition, taken) {
    record.branch = { condition, taken };
    if (!taken) return;
    this.write(record, { kind: "pr" }, record.ea.address);
    record.flows.push({ sources: this.addressSources(record), destination: { kind: "pr" } });
  }
  push(record, value, sources) {
    this.write(record, { kind: "sp" }, this.sp - 1 & 65535);
    const top = { kind: "mem", address: this.sp };
    this.write(record, top, value);
    record.flows.push({ sources, destination: top });
  }
  pop(record, destination) {
    const top = { kind: "mem", address: this.sp };
    this.write(record, destination, this.pending.b);
    this.write(record, { kind: "sp" }, this.sp + 1 & 65535);
    record.flows.push({ sources: [top], destination });
  }
  execute(record) {
    const def2 = record.def;
    const { a, b } = this.pending;
    const { of, sf, zf } = this.flags;
    const target = { kind: "gr", n: record.r };
    const source = def2.form === "r1,r2" ? { kind: "gr", n: record.x } : { kind: "mem", address: record.ea?.address ?? 0 };
    const compute = (alu) => {
      this.result(record, alu);
      record.flows.push({ sources: [target, source], destination: target });
    };
    const compare = (left, right) => {
      this.setFlags(record, 0, left < right ? 1 : 0, left === right ? 1 : 0);
      record.flows.push({ sources: [target, source], destination: { kind: "fr" } });
    };
    switch (def2.name) {
      case "NOP":
        break;
      case "LD":
        this.result(record, { value: b, of: 0 });
        record.flows.push({ sources: [source], destination: target });
        break;
      case "ST":
        this.write(record, source, a);
        record.flows.push({ sources: [target], destination: source });
        break;
      case "LAD":
        this.write(record, target, b);
        record.flows.push({ sources: this.addressSources(record), destination: target });
        break;
      case "ADDA":
        compute(arithmetic(toSigned(a) + toSigned(b)));
        break;
      case "SUBA":
        compute(arithmetic(toSigned(a) - toSigned(b)));
        break;
      case "ADDL":
        compute(logical(a + b));
        break;
      case "SUBL":
        compute(logical(a - b));
        break;
      case "AND":
        compute({ value: a & b, of: 0 });
        break;
      case "OR":
        compute({ value: a | b, of: 0 });
        break;
      case "XOR":
        compute({ value: a ^ b, of: 0 });
        break;
      case "CPA":
        compare(toSigned(a), toSigned(b));
        break;
      case "CPL":
        compare(a, b);
        break;
      case "SLA":
      case "SRA":
      case "SLL":
      case "SRL": {
        const shifted = shift(def2.name, a, b);
        this.result(record, shifted);
        record.shiftedOut = shifted.out;
        record.flows.push({ sources: [target], destination: target });
        if (b === 0) record.notes.push("0 ビットのシフトの OF は仕様書で決まらない。この処理系では 0 にしている");
        break;
      }
      case "JMI":
        this.jump(record, "SF = 1", sf === 1);
        break;
      case "JNZ":
        this.jump(record, "ZF = 0", zf === 0);
        break;
      case "JZE":
        this.jump(record, "ZF = 1", zf === 1);
        break;
      case "JPL":
        this.jump(record, "SF = 0 かつ ZF = 0", sf === 0 && zf === 0);
        break;
      case "JOV":
        this.jump(record, "OF = 1", of === 1);
        break;
      case "JUMP":
        this.jump(record, "無条件", true);
        break;
      case "PUSH":
        this.push(record, b, this.addressSources(record));
        break;
      case "POP":
        this.pop(record, target);
        break;
      case "CALL":
        this.push(record, this.pr, [{ kind: "pr" }]);
        this.jump(record, "無条件", true);
        break;
      case "RET":
        this.pop(record, { kind: "pr" });
        break;
      case "SVC":
        if (!this.service(record, b)) return false;
        break;
      default:
        throw new Error(`未実装の命令: ${def2.name}`);
    }
    record.stage = "execute";
    this.steps++;
    if (this.pr === OS_ADDRESS) {
      this.status = def2.name === "RET" ? { kind: "halted" } : { kind: "error", message: `RET ではなく ${def2.name} によって OS の番地 ${hex4(OS_ADDRESS)} に入った` };
    }
    return true;
  }
  /** IN／OUT の展開が使う SVC。GR1 = 領域の番地、GR2 = 文字長領域の番地（参考資料 2 の展開例）。 */
  service(record, code) {
    const buffer = this.gr[1];
    const lengthAt = this.gr[2];
    if (code === SVC_IN) {
      const line = this.input.shift();
      if (line === void 0) {
        this.status = { kind: "waiting-input" };
        return false;
      }
      this.history.at(-1).line = line;
      if (line === EOF) {
        this.write(record, { kind: "mem", address: lengthAt }, 65535, "os");
      } else {
        const stored = line.slice(0, IN_BUFFER_WORDS);
        stored.forEach((c, i) => this.write(record, { kind: "mem", address: buffer + i & 65535 }, c, "os"));
        this.write(record, { kind: "mem", address: lengthAt }, stored.length, "os");
      }
    } else if (code === SVC_OUT) {
      const read2 = (address) => {
        const value = this.mem[address];
        record.reads.push({ address, value, by: "os" });
        return value;
      };
      const length = read2(lengthAt);
      if (length > 32767) return this.fail(`OUT の文字長が負の値になっている（${hex4(length)}）`);
      const codes = [];
      for (let i = 0; i < length; i++) codes.push(read2(buffer + i & 65535) & 255);
      this.output.push({ codes, text: codes.map((c) => decodeChar(c) ?? ".").join("") });
    } else {
      return this.fail(`SVC ${code} は定義されていない（使えるのは ${SVC_IN}: 入力、${SVC_OUT}: 出力）`);
    }
    record.notes.push("仕様上、SVC の後の GR と FR は不定。この処理系ではたまたま変わらないだけなので、当てにしない");
    return true;
  }
};

// src/core/object.ts
var HEADER = /^;\s*origin=([0-9A-F]{4})\s+start=([0-9A-F]{4})\s*$/im;
function readHeader(text) {
  const match = HEADER.exec(text);
  return match && { origin: Number.parseInt(match[1], 16), start: Number.parseInt(match[2], 16) };
}
function parseWords(text, origin) {
  const tokens = text.replace(/;.*$/gm, "").split(/\s+/).filter(Boolean);
  const bad = tokens.find((t) => !/^[0-9a-f]{4}$/i.test(t));
  if (bad !== void 0) {
    throw new Error(`「${bad}」は 16進 4 桁ではない。1 語はいつも 16 ビットなので、3 なら 0003 と書く`);
  }
  if (tokens.length === 0) throw new Error("語が 1 つもない");
  if (origin + tokens.length > PROGRAM_LIMIT) {
    throw new Error(`${hex4(PROGRAM_LIMIT)} 番地以降はスタックと OS が使うので書けない`);
  }
  return tokens.map((t) => Number.parseInt(t, 16));
}
function parseObject(text) {
  const { origin, start: start2 } = readHeader(text) ?? { origin: DEFAULT_ORIGIN, start: DEFAULT_ORIGIN };
  return { origin, start: start2, words: parseWords(text, origin) };
}

// src/ui/format.ts
function visibleRows(m, listing) {
  const rows = new Uint8Array(8192);
  m.written.forEach((w, a) => {
    if (w) rows[a >> 3] = 1;
  });
  for (const l of listing) if (l.address !== null && l.reserved > 0) rows[l.address >> 3] = 1;
  rows[m.pr >> 3] = 1;
  rows[m.sp >> 3] = 1;
  return rows;
}
function dumpLines(rows, perLine) {
  const lines = [];
  for (let r = 0; r < rows.length; ) {
    if (rows[r]) {
      for (let a = r * 8; a < (r + 1) * 8; a += perLine) lines.push({ address: a, omittedTo: null });
      r++;
    } else {
      const from = r;
      while (r < rows.length && !rows[r]) r++;
      lines.push({ address: from * 8, omittedTo: r * 8 - 1 });
    }
  }
  return lines;
}

// src/cli/common.ts
import { readFileSync } from "node:fs";
import { basename } from "node:path";
var CliError = class extends Error {
};
function read(path) {
  try {
    return new TextDecoder().decode(readFileSync(path));
  } catch (e) {
    const missing = e.code === "ENOENT";
    throw new CliError(missing ? `${path} が見つからない` : `${path} を読めない（${e.message}）`);
  }
}
function readObject(path) {
  if (/\.cas$/i.test(path)) {
    const hex = basename(path).replace(/\.cas$/i, ".hex");
    throw new CliError(`${path} はソースで、機械語ではない。先に casl2 asm で ${hex} を作る`);
  }
  try {
    return parseObject(read(path));
  } catch (e) {
    throw e instanceof CliError ? e : new CliError(`${path}: ${e.message}`);
  }
}
async function start(main) {
  try {
    await main(process.argv.slice(2));
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    console.error(e.message);
    process.exitCode = 1;
  }
}

// src/cli/comet2.ts
var USAGE = `使い方:
  comet2 run 機械語.hex           機械語のファイルをメモリに置いて実行する
  comet2 run 機械語.hex --dump    実行した後のメモリも 16 進で表示する
  comet2 run 機械語.hex --trace   1 命令ごとに、実行した命令と変わった値を表示する
  comet2 run 機械語.hex --max 50  50 命令で打ち切る（--trace だけなら 1000 命令）
  comet2 run 機械語.hex --raw     OUT の文字をそのまま端末へ送る（エスケープシーケンスが効く）
  comet2 run 機械語.hex --wait 100  OUT のたびに 100 ミリ秒待つ
  comet2 dump 機械語.hex          実行せず、メモリに置いた直後を 16 進で表示する
機械語のファイルは casl2 で作る。`;
var load = ({ origin, start: start2, words }) => new Machine({ start: start2, memory: words.map((w, i) => [origin + i, w]) });
function dump(m) {
  const lines = dumpLines(visibleRows(m, []), 8).map(({ address, omittedTo }) => {
    if (omittedTo !== null) return "*";
    const words = Array.from(m.mem.subarray(address, address + 8));
    const hex = [words.slice(0, 4), words.slice(4)].map((half) => half.map(hex4).join(" ")).join("  ");
    const text = words.map((w) => decodeChar(w) ?? ".").join("");
    const marks = [["PR", m.pr], ["SP", m.sp]].flatMap(([name, at]) => at >= address && at < address + 8 ? [`${name}=${hex4(at)}`] : []);
    return `${hex4(address)}  ${hex}  |${text}|  ${marks.join(" ")}`.trimEnd();
  });
  const head = [0, 4].map((from) => [0, 1, 2, 3].map((i) => `+${from + i}`.padStart(4)).join(" ")).join("  ");
  return [`番地  ${head}`, ...lines].join("\n");
}
var flagsText = (fr) => `OF=${fr >> 2} SF=${fr >> 1 & 1} ZF=${fr & 1}`;
function traceLine(steps, r) {
  const MAX_CHANGES = 6;
  const words = r.fetched.map((f) => f.value);
  const read2 = decode(words[0], words[1]);
  const text = `${(read2?.name ?? r.def.name).padEnd(5)} ${read2?.operand ?? ""}`;
  const changes = r.changes.flatMap(({ place, before, after }) => {
    if (place.kind === "fr") return before === after && r.changes.length > 1 ? [] : [flagsText(after)];
    const name = place.kind === "gr" ? `GR${place.n}` : "address" in place ? `${hex4(place.address)} 番地` : place.kind.toUpperCase();
    return [`${name} ${hex4(before)} → ${hex4(after)}`];
  });
  if (r.branch && !r.branch.taken) changes.push("飛ばずに次へ");
  const rest = changes.length - MAX_CHANGES;
  const shown = rest > 0 ? [...changes.slice(0, MAX_CHANGES), `ほか ${rest} 箇所`] : changes;
  return `${String(steps).padStart(4)}  ${hex4(r.address)}  ${words.map(hex4).join(" ").padEnd(9)}  ${text.padEnd(22)}  ${shown.join("、")}`.trimEnd();
}
var rawText = (codes) => codes.map((c) => decodeChar(c) ?? (c < 32 || c === 127 ? String.fromCharCode(c) : ".")).join("");
var RESTORE = "\x1B[0m\x1B[?25h";
async function run(path, options) {
  const object = readObject(path);
  const machine = load(object);
  const reader = createInterface({ input: process.stdin, terminal: false });
  const lines = reader[Symbol.asyncIterator]();
  let shown = 0;
  const screen = options.raw && process.stdout.isTTY;
  const interrupted = () => {
    process.stdout.write(`${RESTORE}
`);
    process.exit(130);
  };
  if (screen) process.once("SIGINT", interrupted);
  if (options.trace) console.log("命令  番地  機械語     読み直した命令          変わった値");
  try {
    for (; ; ) {
      if (options.trace) {
        if (machine.step()) console.log(traceLine(machine.steps, machine.record));
      } else {
        const end = Math.min(machine.steps + 1e4, options.max);
        while (machine.steps < end && machine.output.length === shown && machine.step()) ;
      }
      const printed = machine.output.length > shown;
      for (; shown < machine.output.length; shown++) {
        const { codes, text } = machine.output[shown];
        if (options.raw) process.stdout.write(rawText(codes));
        else console.log(`${options.trace ? "出力> " : ""}${text}`);
      }
      if (printed && options.wait > 0) await sleep(options.wait);
      else if (screen) await setImmediate();
      if (machine.finished || machine.steps >= options.max) break;
      if (machine.status.kind !== "waiting-input") continue;
      if (process.stdin.isTTY && !options.raw) process.stdout.write("> ");
      const next = await lines.next();
      if (next.done) {
        if (process.stdin.isTTY && !options.raw) console.log();
        machine.provideEof();
        continue;
      }
      const invalid = machine.provideInput(next.value);
      if (invalid === null) {
        if (options.trace && !process.stdin.isTTY) console.log(`入力> ${next.value}`);
        continue;
      }
      const message = `「${invalid}」は文字の符号表にないので入力できない`;
      if (!process.stdin.isTTY) throw new CliError(message);
      console.log(message);
    }
  } finally {
    reader.close();
    process.off("SIGINT", interrupted);
    if (screen) process.stdout.write(RESTORE);
  }
  if (!options.raw) report(machine, object, options.dump);
  if (machine.status.kind === "error") throw new CliError(`停止: ${machine.status.message}（${machine.steps} 命令）`);
  if (!machine.finished) throw new CliError(`${machine.steps} 命令で打ち切った。プログラムはまだ終わっていない（--max で数を変えられる）`);
  if (!options.raw) console.log(`終了（${machine.steps} 命令）`);
}
function report(machine, { origin, words }, withDump) {
  const { of, sf, zf } = machine.flags;
  console.log("----");
  console.log(Array.from(machine.gr, (v, n) => `GR${n} ${hex4(v)}`).join("  "));
  console.log(`SP  ${hex4(machine.sp)}  PR  ${hex4(machine.pr)}  OF ${of}  SF ${sf}  ZF ${zf}`);
  const changed = words.flatMap((before, i) => {
    const after = machine.mem[origin + i];
    return before === after ? [] : [`${hex4(origin + i)} 番地  ${hex4(before)} → ${hex4(after)}`];
  });
  const LIMIT = 16;
  for (const line of changed.slice(0, LIMIT)) console.log(line);
  if (changed.length > LIMIT) console.log(`ほか ${changed.length - LIMIT} 箇所`);
  if (withDump) console.log(`
${dump(machine)}
`);
}
await start(async ([command, ...rest]) => {
  if (command === void 0 || command === "help" || command === "--help" || command === "-h") return console.log(USAGE);
  if (command === "asm" || command === "disasm") throw new CliError(`${command} は casl2 のコマンド。casl2 ${command} ${command === "asm" ? "ソース.cas" : "機械語.hex"} と打つ`);
  const known = new Set(command === "run" ? ["--dump", "--trace", "--max", "--raw", "--wait"] : []);
  const paths = [];
  const given = /* @__PURE__ */ new Set();
  let max = null;
  let wait = 0;
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (!arg.startsWith("--")) {
      paths.push(arg);
      continue;
    }
    if (!known.has(arg)) throw new CliError(USAGE);
    given.add(arg);
    if (arg !== "--max" && arg !== "--wait") continue;
    const value = rest[++i] ?? "";
    if (arg === "--wait") {
      if (!/^\d{1,5}$/.test(value)) throw new CliError("--wait の後ろには、待つ長さをミリ秒で書く。例: --wait 100");
      wait = Number(value);
      continue;
    }
    if (!/^[1-9]\d{0,14}$/.test(value)) throw new CliError("--max の後ろには、命令の数を 1 以上の整数で書く。例: --max 50");
    max = Number(value);
  }
  const [path] = paths;
  if (path === void 0 || paths.length > 1) throw new CliError(USAGE);
  if (command === "run") {
    const trace = given.has("--trace");
    const raw = given.has("--raw");
    if (raw && (trace || given.has("--dump"))) throw new CliError("--raw は画面をプログラムに任せるので、--trace や --dump と一緒には使えない");
    return run(path, { dump: given.has("--dump"), trace, raw, wait, max: max ?? (trace ? 1e3 : Infinity) });
  }
  if (command === "dump") return console.log(dump(load(readObject(path))));
  throw new CliError(USAGE);
});
