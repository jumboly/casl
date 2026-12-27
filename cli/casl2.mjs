#!/usr/bin/env node

// src/cli/casl2.ts
import { writeFileSync } from "node:fs";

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
function hex4(value) {
  return (value & 65535).toString(16).toUpperCase().padStart(4, "0");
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
    let start2 = this.origin;
    if (this.startLabel !== null) {
      const address = this.labels.get(this.startLabel);
      if (address === void 0) {
        this.errors.push({ line: this.startLine, message: `実行開始番地 ${this.startLabel} が定義されていない` });
      } else {
        start2 = address;
      }
    }
    if (this.name !== "") this.labels.set(this.name, start2);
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
    return { ok: true, program: { name: this.name, origin: this.origin, start: start2, image, labels, listing } };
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
function disassemble({ origin, start: start2, words }) {
  const entry = start2 > origin && start2 < origin + words.length ? start2 - origin : null;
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
  const { origin, start: start2 } = readHeader(text) ?? { origin: DEFAULT_ORIGIN, start: DEFAULT_ORIGIN };
  return { origin, start: start2, words: parseWords(text, origin) };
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

// src/cli/casl2.ts
var USAGE = `使い方:
  casl2 asm ソース.cas       ソースを機械語のファイル（ソース.hex）にする
  casl2 disasm 機械語.hex    機械語のファイルを CASL II の行に読み直して表示する（逆アセンブル）
機械語の実行は comet2 で行う。`;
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
function disasm(path) {
  for (const { address, words, text } of disassemble(readObject(path))) {
    const left = address === null ? "" : `${hex4(address)}  ${words.map(hex4).join(" ")}`;
    console.log(`${left.padEnd(17)}${text}`);
  }
}
await start(([command, path, ...rest]) => {
  if (command === void 0 || command === "help" || command === "--help" || command === "-h") return console.log(USAGE);
  if (command === "run" || command === "dump") throw new CliError(`${command} は comet2 のコマンド。comet2 ${command} 機械語.hex と打つ`);
  if (path === void 0 || rest.length > 0 || path.startsWith("--")) throw new CliError(USAGE);
  if (command === "asm") return asm(path);
  if (command === "disasm") return disasm(path);
  throw new CliError(USAGE);
});
