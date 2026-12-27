#!/usr/bin/env node

// src/cli/casl.ts
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { createInterface } from "node:readline";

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
function findByName(name) {
  return INSTRUCTIONS.filter((d) => d.name === name);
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

// src/core/assembler.ts
var LABEL = /^[A-Z][A-Z0-9]{0,7}$/;
var REGISTER = /^GR[0-7]$/;
var DECIMAL = /^-?[0-9]+$/;
var HEX = /^#[0-9A-F]{4}$/;
var NO_OPERAND = /* @__PURE__ */ new Set(["END", "RPUSH", "RPOP", "NOP", "RET"]);
var LineError = class extends Error {
};
function isBlank(ch) {
  return ch === " " || ch === "	";
}
function checkLabel(label) {
  if (REGISTER.test(label)) throw new LineError(`${label} は予約語なのでラベルに使えない`);
  if (!LABEL.test(label)) {
    throw new LineError(`ラベル「${label}」が不正。英大文字で始まる英大文字・数字の 1〜8 文字で書く`);
  }
}
function scanOperands(text) {
  const parts = [];
  let current = "";
  let quoted = false;
  for (const ch of text) {
    if (ch === "'") quoted = !quoted;
    if (!quoted && isBlank(ch)) break;
    if (!quoted && ch === ",") {
      parts.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  if (quoted) throw new LineError("文字定数のアポストロフィが閉じていない");
  parts.push(current);
  if (parts.some((p) => p === "")) {
    throw new LineError("オペランドが空。コンマの前後に空白は書けない（空白から後ろはコメントになる）");
  }
  return parts;
}
function parseLine(text) {
  const trimmed = text.replace(/^[ \t]+/, "");
  if (trimmed === "") return "blank";
  if (trimmed.startsWith(";")) return "comment";
  let pos = 0;
  const word = () => {
    const from = pos;
    while (pos < text.length && !isBlank(text[pos])) pos++;
    return text.slice(from, pos);
  };
  const skip = () => {
    while (isBlank(text[pos])) pos++;
  };
  const label = isBlank(text[0]) ? null : word();
  skip();
  const code = word();
  skip();
  const rest = text.slice(pos);
  if (`${label ?? ""}${code}`.includes("　")) throw new LineError("全角の空白がある。半角の空白で区切る");
  if (label !== null) checkLabel(label);
  if (code === "" || code.startsWith(";")) {
    throw new LineError("命令コードがない。ラベルだけの行は書けない（番地に名前だけ付けるなら DS 0 を使う）");
  }
  if (NO_OPERAND.has(code)) {
    if (rest !== "" && !rest.startsWith(";")) {
      throw new LineError(`${code} はオペランドをとらない。コメントは ; から書く`);
    }
    return { label, code, operands: [] };
  }
  const operands = rest === "" || rest.startsWith(";") ? [] : scanOperands(rest);
  return { label, code, operands };
}
function parseString(text) {
  const body = text.slice(1, -1);
  if (text.length < 2 || !text.endsWith("'") || /'/.test(body.replaceAll("''", ""))) {
    throw new LineError(`文字定数 ${text} が不正。アポストロフィ自体は 2 個続けて書く`);
  }
  const encoded = encodeText(body.replaceAll("''", "'"));
  if ("invalid" in encoded) {
    throw new LineError(`「${encoded.invalid}」は文字の符号表（JIS X 0201）にない`);
  }
  if (encoded.codes.length === 0) throw new LineError("文字定数は 1 文字以上必要");
  return encoded.codes;
}
function parseDecimal(text) {
  return Number(BigInt.asUintN(16, BigInt(text)));
}
function parseHex(text) {
  if (!HEX.test(text)) throw new LineError(`16進定数 ${text} が不正。# に続けて 4 桁（0〜9、A〜F）で書く`);
  return Number.parseInt(text.slice(1), 16);
}
function parseConstant(text, allowLabel) {
  if (text.startsWith("'")) return parseString(text);
  if (text.startsWith("#")) return [parseHex(text)];
  if (DECIMAL.test(text)) return [parseDecimal(text)];
  if (!allowLabel) throw new LineError(`リテラル =${text} が不正。10進・16進・文字定数だけを書ける`);
  checkLabel(text);
  return [{ label: text }];
}
var NOTHING = "メモリには何も残らない";
var Assembler = class {
  origin;
  errors = [];
  labels = /* @__PURE__ */ new Map();
  items = [];
  literals = [];
  location;
  name = "";
  startLabel = null;
  startLine = 0;
  ended = false;
  constructor(origin) {
    this.origin = origin;
    this.location = origin;
  }
  emit(line2, text, kind, words = [], reserved = 0, note = "") {
    this.items.push({ line: line2, text, kind, words, reserved, note, address: this.location });
    this.location += words.length + reserved;
  }
  define(label) {
    if (label === null) return;
    if (this.labels.has(label) || label === this.name) throw new LineError(`ラベル ${label} が二重に定義されている`);
    this.labels.set(label, this.location);
  }
  address(line2, text) {
    if (text.startsWith("=")) {
      const constant = text.slice(1);
      const words = parseConstant(constant, false);
      const key = `=${this.literals.length}`;
      this.literals.push({ line: line2, text: constant, words, key });
      return { label: key };
    }
    if (text.startsWith("'")) throw new LineError("アドレスに文字定数は書けない（リテラルなら = を付ける）");
    if (REGISTER.test(text)) throw new LineError(`${text} の位置にはアドレスが必要`);
    if (DECIMAL.test(text) && (Number(text) < -32768 || Number(text) > 65535)) {
      throw new LineError(`アドレス ${text} は 16 ビットに収まらない（0〜65535）`);
    }
    return parseConstant(text, true)[0];
  }
  register(text) {
    if (text === void 0 || !REGISTER.test(text)) {
      throw new LineError(`「${text ?? ""}」の位置には GR0〜GR7 が必要`);
    }
    return Number(text[2]);
  }
  index(text) {
    if (text === void 0) return 0;
    const n = this.register(text);
    if (n === 0) throw new LineError("GR0 は指標レジスタに使えない（GR1〜GR7）");
    return n;
  }
  machine(line2, code, ops) {
    const candidates = findByName(code);
    if (candidates.length === 0) throw new LineError(`命令コード「${code}」は存在しない`);
    const pick = (form) => candidates.find((d) => d.form === form);
    const count = (min, max) => {
      if (ops.length < min || ops.length > max) {
        throw new LineError(`${code} のオペランドの数が合わない（${ops.length} 個）`);
      }
    };
    const first = (d, high, low) => d.op << 8 | high << 4 | low;
    const none = pick("none");
    if (none) return [first(none, 0, 0)];
    const single = pick("r");
    if (single) {
      count(1, 1);
      return [first(single, this.register(ops[0]), 0)];
    }
    const jump = pick("adr,x");
    if (jump) {
      count(1, 2);
      return [first(jump, 0, this.index(ops[1])), this.address(line2, ops[0])];
    }
    count(2, 3);
    const r = this.register(ops[0]);
    const registers = pick("r1,r2");
    if (registers && ops.length === 2 && REGISTER.test(ops[1])) {
      return [first(registers, r, this.register(ops[1]))];
    }
    const memory = pick("r,adr,x");
    return [first(memory, r, this.index(ops[2])), this.address(line2, ops[1])];
  }
  macro(line2, code, ops, text) {
    let lines;
    if (code === "IN" || code === "OUT") {
      if (ops.length !== 2) throw new LineError(`${code} は「領域,文字長領域」の 2 つのラベルが必要`);
      ops.forEach(checkLabel);
      lines = [
        "PUSH 0,GR1",
        "PUSH 0,GR2",
        `LAD GR1,${ops[0]}`,
        `LAD GR2,${ops[1]}`,
        `SVC ${code === "IN" ? SVC_IN : SVC_OUT}`,
        "POP GR2",
        "POP GR1"
      ];
    } else if (code === "RPUSH") {
      lines = [1, 2, 3, 4, 5, 6, 7].map((n) => `PUSH 0,GR${n}`);
    } else if (code === "RPOP") {
      lines = [7, 6, 5, 4, 3, 2, 1].map((n) => `POP GR${n}`);
    } else {
      return false;
    }
    this.emit(line2, text, "macro", [], 0, `この行自体は残らない。下の ${lines.length} 命令に展開される`);
    for (const expanded of lines) {
      const [name, operand] = expanded.split(" ");
      this.emit(line2, expanded, "expansion", this.machine(line2, name, operand.split(",")), 0, `${code} の展開`);
    }
    return true;
  }
  literalPool() {
    for (const lit of this.literals) {
      this.labels.set(lit.key, this.location);
      this.emit(lit.line, `DC ${lit.text}`, "literal", lit.words, 0, `${lit.line} 行目の =${lit.text} から生成`);
    }
  }
  statement(line2, text) {
    const parsed = parseLine(text);
    if (parsed === "blank" || parsed === "comment") {
      this.emit(line2, text, parsed, [], 0, parsed === "comment" ? NOTHING : "");
      return;
    }
    const { label, code, operands } = parsed;
    if (this.ended) throw new LineError("END より後ろに命令は書けない（1 つのソースに 1 プログラム）");
    if (code === "START") {
      if (this.startLine !== 0) throw new LineError("START が 2 つある（1 つのソースに 1 プログラム）");
      this.startLine = line2;
      if (label === null) throw new LineError("START にはラベル（プログラムの入口名）が必要");
      if (operands.length > 1) throw new LineError("START のオペランドは実行開始番地のラベル 1 つだけ");
      this.name = label;
      if (operands[0] !== void 0) {
        checkLabel(operands[0]);
        this.startLabel = operands[0];
      }
      this.emit(line2, text, "start", [], 0, NOTHING);
      return;
    }
    if (this.startLine === 0) {
      this.startLine = line2;
      this.errors.push({ line: line2, message: "プログラムの先頭に START がない" });
    }
    if (code === "END") {
      if (label !== null) throw new LineError("END にラベルは付けられない");
      this.literalPool();
      this.ended = true;
      this.emit(line2, text, "end", [], 0, NOTHING);
      return;
    }
    this.define(label);
    if (code === "DS") {
      if (operands.length !== 1 || !/^[0-9]+$/.test(operands[0])) {
        throw new LineError("DS には語数を 0 以上の 10 進数で書く");
      }
      const size = Number(operands[0]);
      if (size > 65536) throw new LineError("DS の語数が主記憶の容量（65536 語）を超えている");
      const note = size === 0 ? `領域も確保しない。${NOTHING}${label ? "（ラベルは有効）" : ""}` : `${size} 語の場所を空けるだけ。値は書かない`;
      this.emit(line2, text, "ds", [], size, note);
      return;
    }
    if (code === "DC") {
      if (operands.length === 0) throw new LineError("DC には定数が必要");
      const words = operands.flatMap((o) => parseConstant(o, true));
      this.emit(line2, text, "dc", words, 0, "命令ではない。値をここに置くだけ");
      return;
    }
    if (this.macro(line2, code, operands, text)) return;
    this.emit(line2, text, "machine", this.machine(line2, code, operands));
  }
  guard(line2, action) {
    try {
      action();
    } catch (e) {
      if (!(e instanceof LineError)) throw e;
      this.errors.push({ line: line2, message: e.message });
    }
  }
  assemble(source) {
    const lines = source.replace(/\r\n?/g, "\n").split("\n");
    lines.forEach((text, i) => this.guard(i + 1, () => this.statement(i + 1, text)));
    if (this.startLine === 0) this.errors.push({ line: 1, message: "START がない" });
    if (!this.ended) this.errors.push({ line: lines.length, message: "END がない" });
    if (this.location > PROGRAM_LIMIT) {
      this.errors.push({ line: lines.length, message: "プログラムが大きすぎて主記憶のプログラム用の範囲に収まらない" });
    }
    let start = this.origin;
    if (this.startLabel !== null) {
      const address = this.labels.get(this.startLabel);
      if (address === void 0) {
        this.errors.push({ line: this.startLine, message: `実行開始番地 ${this.startLabel} が定義されていない` });
      } else {
        start = address;
      }
    }
    if (this.name !== "") this.labels.set(this.name, start);
    const image = [];
    const listing = [];
    for (const item of this.items) {
      const words = item.words.map((w) => {
        if (typeof w === "number") return w;
        const address = this.labels.get(w.label);
        if (address === void 0) {
          this.errors.push({ line: item.line, message: `ラベル ${w.label} が定義されていない（別プログラムとの連係は未対応）` });
          return 0;
        }
        return address;
      });
      for (const w of words) image.push(w);
      for (let i = 0; i < item.reserved; i++) image.push(null);
      const occupies = words.length + item.reserved > 0;
      listing.push({
        line: item.line,
        text: item.text,
        kind: item.kind,
        words,
        reserved: item.reserved,
        note: item.note,
        // リテラルの番地は名前を持たないので、ラベルには数えない。
        fromLabel: item.words.map((w) => typeof w !== "number" && !w.label.startsWith("=")),
        address: occupies ? item.address : null
      });
    }
    if (this.errors.length > 0) {
      return { ok: false, errors: this.errors.toSorted((a, b) => a.line - b.line) };
    }
    const labels = new Map([...this.labels].filter(([name]) => !name.startsWith("=")));
    return { ok: true, program: { name: this.name, origin: this.origin, start, image, labels, listing } };
  }
};
function assemble(source, options = {}) {
  return new Assembler(options.origin ?? DEFAULT_ORIGIN).assemble(source);
}

// src/core/disassemble.ts
var line = (label, code, operand) => `${label.padEnd(8)}${code.padEnd(6)}${operand}`.trimEnd();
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
function disassemble({ origin, start, words }) {
  const entry = start > origin && start < origin + words.length ? start - origin : null;
  const rows = [{ address: null, words: [], text: line("MAIN", "START", entry === null ? "" : "BEGIN") }];
  for (let i = 0; i < words.length; ) {
    const word = words[i];
    const found = decode(word, i + 1 === entry ? void 0 : words[i + 1]);
    const { name, operand, length } = found ?? { name: "DC", operand: `#${hex4(word)}`, length: 1 };
    rows.push({ address: origin + i, words: words.slice(i, i + length), text: line(i === entry ? "BEGIN" : "", name, operand) });
    i += length;
  }
  return [...rows, { address: null, words: [], text: line("", "END", "") }];
}

// src/core/machine.ts
var EOF = /* @__PURE__ */ Symbol("eof");
function arithmetic(value) {
  return { value: value & 65535, of: value < -32768 || value > 32767 ? 1 : 0 };
}
function logical(value) {
  return { value: value & 65535, of: value < 0 || value > 65535 ? 1 : 0 };
}
function shift(name, start, count) {
  const out = [];
  let v = start;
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
  constructor(init) {
    for (const [address, value] of init.memory ?? []) this.store(address, value);
    for (const [n, value] of Object.entries(init.gr ?? {})) this.gr[Number(n)] = value;
    for (const line2 of init.input ?? []) {
      const invalid = this.provideInput(line2);
      if (invalid !== null) throw new Error(`入力の「${invalid}」は文字の符号表にない`);
    }
    this.sp = OS_ADDRESS - 1;
    this.store(this.sp, OS_ADDRESS);
    this.pr = init.start;
  }
  store(address, value) {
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
  provideInput(line2) {
    const encoded = encodeText(line2);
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
  /** 終了・入力待ち・上限のいずれかまで実行する。上限に達したら false。 */
  run(maxSteps) {
    for (let i = 0; i < maxSteps; i++) if (!this.step()) return true;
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
  write(record, place, value, by = "cpu") {
    const before = this.current(place);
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
        record.writes.push({ address: place.address, value, by });
    }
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
      const line2 = this.input.shift();
      if (line2 === void 0) {
        this.status = { kind: "waiting-input" };
        return false;
      }
      if (line2 === EOF) {
        this.write(record, { kind: "mem", address: lengthAt }, 65535, "os");
      } else {
        const stored = line2.slice(0, IN_BUFFER_WORDS);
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
var WORDS_PER_LINE = 8;
function formatObject(program) {
  const lines = [`; origin=${hex4(program.origin)} start=${hex4(program.start)}`];
  const words = program.image.map((w) => hex4(w ?? UNWRITTEN));
  for (let i = 0; i < words.length; i += WORDS_PER_LINE) lines.push(words.slice(i, i + WORDS_PER_LINE).join(" "));
  return `${lines.join("\n")}
`;
}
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
  const { origin, start } = readHeader(text) ?? { origin: DEFAULT_ORIGIN, start: DEFAULT_ORIGIN };
  return { origin, start, words: parseWords(text, origin) };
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

// src/cli/casl.ts
var USAGE = `使い方:
  casl asm ソース.cas           ソースを機械語のファイル（ソース.hex）にする
  casl run 機械語.hex           機械語のファイルをメモリに置いて実行する
  casl run 機械語.hex --dump    実行した後のメモリも 16 進で表示する
  casl dump 機械語.hex          実行せず、メモリに置いた直後を 16 進で表示する
  casl disasm 機械語.hex        機械語のファイルを CASL II の行に読み直して表示する（逆アセンブル）`;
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
function listingLines(row) {
  const text = row.kind === "expansion" || row.kind === "literal" ? `          ${row.text}` : row.text;
  if (row.kind === "blank") return [""];
  if (row.address === null) return [`----  語なし     ${text}`];
  if (row.words.length === 0) return [`${hex4(row.address)}  (${row.reserved})`.padEnd(17) + text];
  const lines = [];
  for (let i = 0; i < row.words.length; i += 2) {
    const words = row.words.slice(i, i + 2).map(hex4).join(" ").padEnd(9);
    lines.push(`${hex4(row.address + i)}  ${words}  ${i === 0 ? text : ""}`.trimEnd());
  }
  return lines;
}
function asm(path) {
  if (/\.hex$/i.test(path)) throw new CliError(`${path} は機械語のファイル。asm にはソース（.cas）を渡す`);
  const result = assemble(read(path));
  if (!result.ok) {
    throw new CliError(result.errors.map((e) => `${path}:${e.line}: ${e.message}`).join("\n"));
  }
  const { program } = result;
  const out = `${path.replace(/\.[^./\\]*$/, "")}.hex`;
  writeFileSync(out, formatObject(program));
  const rows = program.listing.at(-1)?.kind === "blank" ? program.listing.slice(0, -1) : program.listing;
  console.log(rows.flatMap(listingLines).join("\n"));
  console.log(`
${out} に ${program.image.length} 語を書いた`);
}
function readObject(path) {
  if (/\.cas$/i.test(path)) {
    const hex = basename(path).replace(/\.cas$/i, ".hex");
    throw new CliError(`${path} はソースで、機械語ではない。先に casl asm で ${hex} を作る`);
  }
  try {
    return parseObject(read(path));
  } catch (e) {
    throw e instanceof CliError ? e : new CliError(`${path}: ${e.message}`);
  }
}
var load = ({ origin, start, words }) => new Machine({ start, memory: words.map((w, i) => [origin + i, w]) });
function disasm(path) {
  for (const { address, words, text } of disassemble(readObject(path))) {
    const left = address === null ? "" : `${hex4(address)}  ${words.map(hex4).join(" ")}`;
    console.log(`${left.padEnd(17)}${text}`);
  }
}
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
async function run(path, withDump) {
  const object = readObject(path);
  const { origin, words } = object;
  const machine = load(object);
  const reader = createInterface({ input: process.stdin, terminal: false });
  const lines = reader[Symbol.asyncIterator]();
  let shown = 0;
  try {
    for (; ; ) {
      machine.run(1e4);
      for (; shown < machine.output.length; shown++) console.log(machine.output[shown].text);
      if (machine.finished) break;
      if (machine.status.kind !== "waiting-input") continue;
      if (process.stdin.isTTY) process.stdout.write("> ");
      const next = await lines.next();
      if (next.done) {
        if (process.stdin.isTTY) console.log();
        machine.provideEof();
        continue;
      }
      const invalid = machine.provideInput(next.value);
      if (invalid === null) continue;
      const message = `「${invalid}」は文字の符号表にないので入力できない`;
      if (!process.stdin.isTTY) throw new CliError(message);
      console.log(message);
    }
  } finally {
    reader.close();
  }
  const { of, sf, zf } = machine.flags;
  console.log("----");
  console.log(Array.from(machine.gr, (v, n) => `GR${n} ${hex4(v)}`).join("  "));
  console.log(`SP  ${hex4(machine.sp)}  PR  ${hex4(machine.pr)}  OF ${of}  SF ${sf}  ZF ${zf}`);
  const changed = words.flatMap((before, i) => {
    const after = machine.mem[origin + i];
    return before === after ? [] : [`${hex4(origin + i)} 番地  ${hex4(before)} → ${hex4(after)}`];
  });
  const LIMIT = 16;
  for (const line2 of changed.slice(0, LIMIT)) console.log(line2);
  if (changed.length > LIMIT) console.log(`ほか ${changed.length - LIMIT} 箇所`);
  if (withDump) console.log(`
${dump(machine)}
`);
  if (machine.status.kind === "error") throw new CliError(`停止: ${machine.status.message}（${machine.steps} 命令）`);
  console.log(`終了（${machine.steps} 命令）`);
}
async function main(args) {
  const [command, ...rest] = args;
  const withDump = command === "run" && rest.includes("--dump");
  const paths = withDump ? rest.filter((a) => a !== "--dump") : rest;
  const path = paths[0];
  if (command === void 0 || command === "help" || command === "--help" || command === "-h") {
    console.log(USAGE);
  } else if (path === void 0 || paths.length > 1 || path.startsWith("--")) {
    throw new CliError(USAGE);
  } else if (command === "asm") {
    asm(path);
  } else if (command === "run") {
    await run(path, withDump);
  } else if (command === "disasm") {
    disasm(path);
  } else if (command === "dump") {
    console.log(dump(load(readObject(path))));
  } else {
    throw new CliError(USAGE);
  }
}
try {
  await main(process.argv.slice(2));
} catch (e) {
  if (!(e instanceof CliError)) throw e;
  console.error(e.message);
  process.exitCode = 1;
}
