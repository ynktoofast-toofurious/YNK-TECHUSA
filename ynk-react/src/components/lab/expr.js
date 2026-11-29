// Safe formula language for Scenario Lab models. Never uses eval or Function (the CSP forbids both).
// Shared by the React app and scripts/intelligence.mjs, so the validator and the page compute the same numbers.
//
// Grammar:  expr   := term (('+' | '-') term)*
//           term   := unary (('*' | '/') unary)*
//           unary  := '-' unary | power
//           power  := atom ('^' unary)?
//           atom   := number | name | name '(' expr (',' expr)* ')' | '(' expr ')'
// Names are input ids or earlier output ids. Functions: min, max, abs, round(x, digits?).

export const FUNCTIONS = {
  min: { arity: [1, 8], fn: (...a) => Math.min(...a) },
  max: { arity: [1, 8], fn: (...a) => Math.max(...a) },
  abs: { arity: [1, 1], fn: (x) => Math.abs(x) },
  round: { arity: [1, 2], fn: (x, d = 0) => { const k = 10 ** Math.round(d); return Math.round(x * k) / k } },
}

const MAX_LENGTH = 400
const MAX_DEPTH = 24
const NAME_RE = /[a-z_][a-z0-9_]*/y
const NUMBER_RE = /(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/iy

function tokenize(src) {
  const tokens = []
  let i = 0
  while (i < src.length) {
    const ch = src[i]
    if (/\s/.test(ch)) { i++; continue }
    NUMBER_RE.lastIndex = i
    const num = NUMBER_RE.exec(src)
    if (num) { tokens.push({ t: 'num', v: Number(num[0]), at: i }); i += num[0].length; continue }
    NAME_RE.lastIndex = i
    const name = NAME_RE.exec(src)
    if (name) { tokens.push({ t: 'name', v: name[0], at: i }); i += name[0].length; continue }
    if ('+-*/^(),'.includes(ch)) { tokens.push({ t: ch, at: i }); i++; continue }
    throw new Error(`unexpected character "${ch}" at position ${i + 1}`)
  }
  return tokens
}

// Returns an AST: { k: 'num', v } | { k: 'ref', name } | { k: 'neg', a } | { k: 'op', op, a, b } | { k: 'call', fn, args }.
export function parseFormula(src) {
  if (typeof src !== 'string' || !src.trim()) throw new Error('formula is empty')
  if (src.length > MAX_LENGTH) throw new Error(`formula is longer than ${MAX_LENGTH} characters`)
  const tokens = tokenize(src)
  let pos = 0
  const peek = () => tokens[pos]
  const take = (t) => {
    const tok = tokens[pos]
    if (!tok || tok.t !== t) throw new Error(`expected "${t}" ${tok ? `at position ${tok.at + 1}` : 'at the end'}`)
    pos++
    return tok
  }
  const guard = (depth) => { if (depth > MAX_DEPTH) throw new Error('formula is nested too deeply') }

  function expr(d) {
    guard(d)
    let node = term(d + 1)
    while (peek() && (peek().t === '+' || peek().t === '-')) {
      const op = tokens[pos++].t
      node = { k: 'op', op, a: node, b: term(d + 1) }
    }
    return node
  }
  function term(d) {
    guard(d)
    let node = unary(d + 1)
    while (peek() && (peek().t === '*' || peek().t === '/')) {
      const op = tokens[pos++].t
      node = { k: 'op', op, a: node, b: unary(d + 1) }
    }
    return node
  }
  function unary(d) {
    guard(d)
    if (peek()?.t === '-') { pos++; return { k: 'neg', a: unary(d + 1) } }
    return power(d + 1)
  }
  function power(d) {
    guard(d)
    const base = atom(d + 1)
    if (peek()?.t === '^') { pos++; return { k: 'op', op: '^', a: base, b: unary(d + 1) } }
    return base
  }
  function atom(d) {
    guard(d)
    const tok = peek()
    if (!tok) throw new Error('formula ends too early')
    if (tok.t === 'num') { pos++; return { k: 'num', v: tok.v } }
    if (tok.t === '(') { pos++; const inner = expr(d + 1); take(')'); return inner }
    if (tok.t === 'name') {
      pos++
      if (peek()?.t !== '(') return { k: 'ref', name: tok.v }
      const f = Object.prototype.hasOwnProperty.call(FUNCTIONS, tok.v) ? FUNCTIONS[tok.v] : null
      if (!f) throw new Error(`unknown function "${tok.v}"`)
      pos++
      const args = [expr(d + 1)]
      while (peek()?.t === ',') { pos++; args.push(expr(d + 1)) }
      take(')')
      if (args.length < f.arity[0] || args.length > f.arity[1]) throw new Error(`${tok.v}() takes ${f.arity.join(' to ')} arguments`)
      return { k: 'call', fn: tok.v, args }
    }
    throw new Error(`unexpected "${tok.t}" at position ${tok.at + 1}`)
  }

  const ast = expr(0)
  if (pos < tokens.length) throw new Error(`unexpected "${tokens[pos].v ?? tokens[pos].t}" at position ${tokens[pos].at + 1}`)
  return ast
}

export function formulaRefs(ast, out = new Set()) {
  if (ast.k === 'ref') out.add(ast.name)
  else if (ast.k === 'neg') formulaRefs(ast.a, out)
  else if (ast.k === 'op') { formulaRefs(ast.a, out); formulaRefs(ast.b, out) }
  else if (ast.k === 'call') ast.args.forEach((a) => formulaRefs(a, out))
  return out
}

export function evaluate(ast, scope) {
  switch (ast.k) {
    case 'num': return ast.v
    case 'ref': {
      if (!Object.prototype.hasOwnProperty.call(scope, ast.name)) throw new Error(`unknown name "${ast.name}"`)
      return scope[ast.name]
    }
    case 'neg': return -evaluate(ast.a, scope)
    case 'call': return FUNCTIONS[ast.fn].fn(...ast.args.map((a) => evaluate(a, scope)))
    default: {
      const a = evaluate(ast.a, scope)
      const b = evaluate(ast.b, scope)
      if (ast.op === '+') return a + b
      if (ast.op === '-') return a - b
      if (ast.op === '*') return a * b
      if (ast.op === '/') return a / b
      return a ** b
    }
  }
}

const PREC = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 3 }
const SHOW_OP = { '+': '+', '-': '−', '*': '×', '/': '÷', '^': '^' }

// Renders an AST as readable parts for the formula panel: [{ text } | { ref }]. Adds only the parentheses needed.
// side: 'l' or 'r' for an operand of parentOp; same-precedence operands keep parentheses where order matters.
export function formulaParts(ast, parentPrec = 0, parentOp = null, side = null) {
  if (ast.k === 'num') return [{ text: String(ast.v) }]
  if (ast.k === 'ref') return [{ ref: ast.name }]
  if (ast.k === 'neg') return [{ text: '−' }, ...formulaParts(ast.a, 4)]
  if (ast.k === 'call') {
    const parts = [{ text: `${ast.fn}(` }]
    ast.args.forEach((a, i) => { if (i) parts.push({ text: ', ' }); parts.push(...formulaParts(a)) })
    parts.push({ text: ')' })
    return parts
  }
  const p = PREC[ast.op]
  const inner = [...formulaParts(ast.a, p, ast.op, 'l'), { text: ` ${SHOW_OP[ast.op]} ` }, ...formulaParts(ast.b, p, ast.op, 'r')]
  const wrap = p < parentPrec || (p === parentPrec && (
    (side === 'r' && (parentOp === '-' || parentOp === '/')) || (side === 'l' && parentOp === '^')))
  return wrap ? [{ text: '(' }, ...inner, { text: ')' }] : inner
}

// Computes every output in order. Later outputs may use earlier ones. Non-finite results come back as null.
export function runModel(compiled, values) {
  const scope = { ...values }
  const results = {}
  for (const o of compiled) {
    let v
    try { v = evaluate(o.ast, scope) } catch { v = NaN }
    scope[o.id] = v
    results[o.id] = Number.isFinite(v) ? v : null
  }
  return results
}

export const compileOutputs = (outputs) => outputs.map((o) => ({ id: o.id, ast: parseFormula(o.formula) }))
