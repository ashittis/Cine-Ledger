// Lite Excel-style expression evaluator. Hand-rolled recursive-descent
// parser, no dependency. Supports:
//   - numbers, percents (18% → 0.18)
//   - cell refs (A1, B12, AA3, …)
//   - range refs only as function arguments (A1:A10)
//   - operators + - * / ^ and parentheses
//   - functions: SUM, AVG/AVERAGE, MIN, MAX, IF, ROUND, ABS
// Returns { value } on success, { error } on parse / eval failure.

export type CellResolver = (ref: string) => number | null;
export type Result = { value: number | null; error?: string };

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  SUM:     (...a) => a.reduce((s, x) => s + (x || 0), 0),
  AVG:     (...a) => a.length ? a.reduce((s, x) => s + (x || 0), 0) / a.length : 0,
  AVERAGE: (...a) => a.length ? a.reduce((s, x) => s + (x || 0), 0) / a.length : 0,
  MIN:     (...a) => Math.min(...a.map((x) => x || 0)),
  MAX:     (...a) => Math.max(...a.map((x) => x || 0)),
  IF:      (c, t, f) => (c ? t : f),
  ROUND:   (x, d = 0) => { const p = Math.pow(10, d); return Math.round((x || 0) * p) / p; },
  ABS:     (x) => Math.abs(x || 0),
};

type Token =
  | { t: "num"; v: number }
  | { t: "ref"; v: string }
  | { t: "fn"; v: string }
  | { t: "op"; v: string }
  | { t: "lp" } | { t: "rp" } | { t: "comma" } | { t: "colon" }
  | { t: "eof" };

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "\t") { i++; continue; }
    if (c === "(") { out.push({ t: "lp" }); i++; continue; }
    if (c === ")") { out.push({ t: "rp" }); i++; continue; }
    if (c === ",") { out.push({ t: "comma" }); i++; continue; }
    if (c === ":") { out.push({ t: "colon" }); i++; continue; }
    if ("+-*/^".includes(c)) { out.push({ t: "op", v: c }); i++; continue; }
    // number / percent
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      let v = parseFloat(src.slice(i, j));
      if (src[j] === "%") { v = v / 100; j++; }
      if (Number.isNaN(v)) throw new Error("bad number");
      out.push({ t: "num", v }); i = j; continue;
    }
    // identifier: ref (e.g. A1) or function name
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z_]/.test(src[j])) j++;
      const name = src.slice(i, j).toUpperCase();
      // ref like A1, AA12
      if (/^[A-Z]+$/.test(name) && j < src.length && /[0-9]/.test(src[j])) {
        let k = j;
        while (k < src.length && /[0-9]/.test(src[k])) k++;
        out.push({ t: "ref", v: name + src.slice(j, k) });
        i = k; continue;
      }
      // function call?
      if (j < src.length && src[j] === "(") { out.push({ t: "fn", v: name }); i = j; continue; }
      // bare column letter (e.g. "I" in =I*18%) — treat as a marker:
      // column-letter without row → resolve via per-row context (Phase A
      // column formulas substitute current-row's number).
      if (/^[A-Z]+$/.test(name)) { out.push({ t: "ref", v: name }); i = j; continue; }
      throw new Error(`unknown identifier "${name}"`);
    }
    throw new Error(`unexpected "${c}"`);
  }
  out.push({ t: "eof" });
  return out;
}

class Parser {
  constructor(private toks: Token[], private cells: CellResolver) {}
  pos = 0;
  peek() { return this.toks[this.pos]; }
  eat() { return this.toks[this.pos++]; }
  expect(type: Token["t"]) {
    const t = this.eat();
    if (t.t !== type) throw new Error(`expected ${type}`);
    return t;
  }

  parse(): number {
    const v = this.expr();
    if (this.peek().t !== "eof") throw new Error("trailing input");
    return v;
  }
  expr(): number {
    let v = this.term();
    while (this.peek().t === "op" && (this.peek() as any).v === "+" || (this.peek() as any).v === "-") {
      const op = (this.eat() as any).v;
      const rhs = this.term();
      v = op === "+" ? v + rhs : v - rhs;
    }
    return v;
  }
  term(): number {
    let v = this.factor();
    while (this.peek().t === "op" && ((this.peek() as any).v === "*" || (this.peek() as any).v === "/")) {
      const op = (this.eat() as any).v;
      const rhs = this.factor();
      v = op === "*" ? v * rhs : v / rhs;
    }
    return v;
  }
  factor(): number {
    if (this.peek().t === "op" && (this.peek() as any).v === "-") {
      this.eat();
      return -this.factor();
    }
    return this.power();
  }
  power(): number {
    const v = this.atom();
    if (this.peek().t === "op" && (this.peek() as any).v === "^") {
      this.eat();
      const e = this.factor();
      return Math.pow(v, e);
    }
    return v;
  }
  atom(): number {
    const t = this.peek();
    if (t.t === "num") { this.eat(); return t.v; }
    if (t.t === "ref") { this.eat(); return this.cells(t.v) ?? 0; }
    if (t.t === "lp")  { this.eat(); const v = this.expr(); this.expect("rp"); return v; }
    if (t.t === "fn")  return this.fnCall();
    throw new Error("unexpected token");
  }
  fnCall(): number {
    const fnTok = this.expect("fn") as Extract<Token, { t: "fn" }>;
    const fn = FUNCTIONS[fnTok.v];
    if (!fn) throw new Error(`unknown function ${fnTok.v}`);
    this.expect("lp");
    const args: number[] = [];
    if (this.peek().t !== "rp") {
      args.push(...this.argValues());
      while (this.peek().t === "comma") { this.eat(); args.push(...this.argValues()); }
    }
    this.expect("rp");
    return fn(...args);
  }
  argValues(): number[] {
    // Look-ahead: ref ':' ref → range
    if (this.peek().t === "ref" && this.toks[this.pos + 1]?.t === "colon") {
      const a = (this.eat() as any).v as string; this.eat();
      const b = (this.expect("ref") as any).v as string;
      return expandRange(a, b).map((r) => this.cells(r) ?? 0);
    }
    return [this.expr()];
  }
}

function expandRange(a: string, b: string): string[] {
  const ma = a.match(/^([A-Z]+)([0-9]+)$/);
  const mb = b.match(/^([A-Z]+)([0-9]+)$/);
  if (!ma || !mb) throw new Error("bad range");
  const c0 = letterIdx(ma[1]), r0 = parseInt(ma[2], 10);
  const c1 = letterIdx(mb[1]), r1 = parseInt(mb[2], 10);
  const cLo = Math.min(c0, c1), cHi = Math.max(c0, c1);
  const rLo = Math.min(r0, r1), rHi = Math.max(r0, r1);
  const out: string[] = [];
  for (let c = cLo; c <= cHi; c++) for (let r = rLo; r <= rHi; r++) out.push(idxLetter(c) + r);
  return out;
}

function letterIdx(s: string): number {
  let n = 0;
  for (const ch of s) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
function idxLetter(n: number): string {
  let s = "", i = n;
  do { s = String.fromCharCode(65 + (i % 26)) + s; i = Math.floor(i / 26) - 1; } while (i >= 0);
  return s;
}

/** Strip an optional leading "=" and evaluate. */
export function evaluate(formula: string, cells: CellResolver): Result {
  try {
    const body = formula.startsWith("=") ? formula.slice(1) : formula;
    const toks = tokenize(body);
    const v = new Parser(toks, cells).parse();
    if (!Number.isFinite(v)) return { value: null, error: "#NUM" };
    return { value: v };
  } catch (e: any) {
    return { value: null, error: e?.message ? `#ERR: ${e.message}` : "#ERR" };
  }
}
