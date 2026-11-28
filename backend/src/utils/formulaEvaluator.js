/**
 * Safe recursive-descent formula parser & evaluator for per-cell Excel-like expressions.
 * Zero eval/Function usage. Supports arithmetic, percentages, functions (SUM, AVG, MIN, MAX, ROUND, ABS, CEIL, FLOOR),
 * and same-row column references ([Column Name], {Column Name}, or unbracketed Column Name).
 */

const FUNCTIONS = new Set([
  'SUM',
  'AVG',
  'AVERAGE',
  'MIN',
  'MAX',
  'ROUND',
  'ABS',
  'CEIL',
  'ROUNDUP',
  'FLOOR',
  'ROUNDDOWN',
]);

const WORD_UNITS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const WORD_TENS = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const WORD_SCALES = {
  thousand: 1000,
  k: 1000,
  lakh: 100000,
  lakhs: 100000,
  lac: 100000,
  lacs: 100000,
  million: 1000000,
  millions: 1000000,
  crore: 10000000,
  crores: 10000000,
  cr: 10000000,
  billion: 1000000000,
  billions: 1000000000,
};

function parseNumberWords(rawStr) {
  const cleaned = String(rawStr || '')
    .toLowerCase()
    .replace(/₹|\/-|[,]/g, ' ')
    .replace(/\b(rs\.?|inr|rupees?|only)\b/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return null;

  const words = cleaned.split(' ');
  let sign = 1;
  let idx = 0;
  if (words[0] === 'minus' || words[0] === 'negative') {
    sign = -1;
    idx = 1;
  } else if (words[0] === 'plus') {
    idx = 1;
  }

  let total = 0;
  let current = 0;
  let sawValueWord = false;
  let decimalPart = null;

  for (; idx < words.length; idx++) {
    const w = words[idx];
    if (!w || w === 'and') continue;

    if (w === 'point' || w === 'dot') {
      if (!sawValueWord) return null;
      const decDigits = [];
      for (let j = idx + 1; j < words.length; j++) {
        const dw = words[j];
        if (WORD_UNITS[dw] !== undefined && WORD_UNITS[dw] < 10) {
          decDigits.push(String(WORD_UNITS[dw]));
        } else {
          return null;
        }
      }
      if (!decDigits.length) return null;
      decimalPart = Number(`0.${decDigits.join('')}`);
      break;
    }

    if (WORD_UNITS[w] !== undefined) {
      current += WORD_UNITS[w];
      sawValueWord = true;
    } else if (WORD_TENS[w] !== undefined) {
      current += WORD_TENS[w];
      sawValueWord = true;
    } else if (w === 'hundred') {
      if (!sawValueWord && idx === 0) current = 1;
      else if (current === 0) current = 1;
      current *= 100;
      sawValueWord = true;
    } else if (WORD_SCALES[w] !== undefined) {
      if (!sawValueWord && current === 0) return null;
      total += (current || 1) * WORD_SCALES[w];
      current = 0;
      sawValueWord = true;
    } else {
      return null;
    }
  }

  if (!sawValueWord) return null;
  const result = (total + current + (decimalPart || 0)) * sign;
  return Number.isFinite(result) ? result : null;
}

export function hasCurrencyMarker(raw) {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  return /₹|\/-|\b(rs\.?|inr|rupees?)\b/i.test(s);
}

export function parseNumeric(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'boolean') return null;

  const str = String(raw).trim();
  if (!str || str.startsWith('=')) return null;

  // Reject dates (YYYY-MM-DD or DD/MM/YYYY), international phones (+91 ...), and space-separated digit pairs ("98310 98211")
  if (
    /^\d{4}-\d{1,2}-\d{1,2}/.test(str) ||
    /^\d{1,2}\/\d{1,2}\/\d{2,4}/.test(str) ||
    /^\+\d{1,3}[\s-]\d/.test(str) ||
    /^\d+\s+\d+$/.test(str)
  ) {
    return null;
  }

  // Strip currency symbols / labels cleanly from edges
  const stripped = str
    .replace(/^(?:₹|rs\.?|inr)\s*/i, '')
    .replace(/\s*(?:\/-|rs\.?|inr|rupees?|only)+$/i, '')
    .trim();

  if (!stripped) return null;

  // Formatted number with optional commas and shorthand scale suffix (k, L/lakh, Cr/crore)
  const numMatch = stripped.match(
    /^([+-]?(?:\d+(?:,\d+)*|\d+)(?:\.\d+)?|[+-]?\.\d+)\s*(k|l|lac|lacs|lakh|lakhs|cr|crore|crores)?$/i
  );
  if (numMatch) {
    const base = Number(numMatch[1].replace(/,/g, ''));
    if (!Number.isFinite(base)) return null;
    const suffix = (numMatch[2] || '').toLowerCase();
    let mult = 1;
    if (suffix === 'k') mult = 1000;
    else if (suffix === 'l' || suffix === 'lac' || suffix === 'lacs' || suffix === 'lakh' || suffix === 'lakhs') mult = 100000;
    else if (suffix === 'cr' || suffix === 'crore' || suffix === 'crores') mult = 10000000;
    const val = base * mult;
    return Number.isFinite(val) ? val : null;
  }

  // Fallback: English number words (e.g. "five hundred", "two thousand five hundred", "twenty-five")
  return parseNumberWords(str);
}

export function isCellFormula(raw) {
  return typeof raw === 'string' && raw.trim().startsWith('=');
}

const DELIM_RE = /[\s+\-*/×÷^%(),\]}]/;

function tokenizeFormula(body, fields = []) {
  const tokens = [];
  const sortedFields = [...fields]
    .filter((f) => f && f.name && String(f.name).trim())
    .sort((a, b) => String(b.name).trim().length - String(a.name).trim().length);

  const findFieldByName = (candidate) => {
    const target = String(candidate || '').trim().toLowerCase();
    if (!target) return null;
    return sortedFields.find((f) => String(f.name).trim().toLowerCase() === target) || null;
  };

  let i = 0;
  const n = body.length;

  while (i < n) {
    const ch = body[i];

    // Skip whitespace
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Bracketed column reference: [Column Name] or {Column Name}
    if (ch === '[' || ch === '{') {
      const closeCh = ch === '[' ? ']' : '}';
      const closeIdx = body.indexOf(closeCh, i + 1);
      if (closeIdx === -1) {
        return { error: `Unclosed "${ch}" in column reference` };
      }
      const refName = body.slice(i + 1, closeIdx).trim();
      const field = findFieldByName(refName);
      if (!field) {
        return { error: `Unknown column "${refName}"` };
      }
      tokens.push({ type: 'FIELD', field });
      i = closeIdx + 1;
      continue;
    }

    // Number literal (e.g. 123, 12.5, .5)
    if (/\d/.test(ch) || (ch === '.' && i + 1 < n && /\d/.test(body[i + 1]))) {
      let j = i;
      let dotSeen = false;
      while (j < n) {
        const c = body[j];
        if (/\d/.test(c)) {
          j++;
        } else if (c === '.' && !dotSeen) {
          dotSeen = true;
          j++;
        } else {
          break;
        }
      }
      const numVal = Number(body.slice(i, j));
      if (!Number.isFinite(numVal)) {
        return { error: `Invalid number "${body.slice(i, j)}"` };
      }
      tokens.push({ type: 'NUM', value: numVal });
      i = j;
      continue;
    }

    // Function call check (e.g. SUM(, AVG(, ROUND()
    const fnMatch = body.slice(i).match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
    if (fnMatch) {
      const fnUpper = fnMatch[1].toUpperCase();
      if (FUNCTIONS.has(fnUpper)) {
        tokens.push({ type: 'FUNC', name: fnUpper });
        i += fnMatch[1].length;
        continue;
      }
    }

    // Unbracketed column name match (longest first, checking word/delimiter boundary)
    let matchedField = null;
    let matchedLen = 0;
    for (const f of sortedFields) {
      const fName = String(f.name).trim();
      if (!fName) continue;
      if (body.slice(i, i + fName.length).toLowerCase() === fName.toLowerCase()) {
        const nextIdx = i + fName.length;
        if (nextIdx >= n || DELIM_RE.test(body[nextIdx])) {
          matchedField = f;
          matchedLen = fName.length;
          break;
        }
      }
    }
    if (matchedField) {
      tokens.push({ type: 'FIELD', field: matchedField });
      i += matchedLen;
      continue;
    }

    // Single-character operators and punctuation
    if (ch === '+' || ch === '-' || ch === '−') {
      tokens.push({ type: 'OP', value: ch === '−' ? '-' : ch });
      i++;
      continue;
    }
    if (ch === '*' || ch === '×') {
      tokens.push({ type: 'OP', value: '*' });
      i++;
      continue;
    }
    if (ch === '/' || ch === '÷') {
      tokens.push({ type: 'OP', value: '/' });
      i++;
      continue;
    }
    if (ch === '^' || ch === '%') {
      tokens.push({ type: 'OP', value: ch });
      i++;
      continue;
    }
    if (ch === '(' || ch === ')' || ch === ',') {
      tokens.push({ type: ch });
      i++;
      continue;
    }

    // Unknown identifier word (nice error message)
    const identMatch = body.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
    if (identMatch) {
      return { error: `Unknown column or function "${identMatch[0]}"` };
    }

    return { error: `Unexpected character "${ch}"` };
  }

  return { tokens };
}

/**
 * Evaluates a formula string starting with `=` safely.
 * @param {string} expr - Formula string e.g. "=Hours * Rate + 500"
 * @param {Object} rowData - Map of String(fieldId) -> raw value
 * @param {Array} sectionFields - All fields in this section
 * @param {Function} resolveFieldValue - (field, rowData, visited) => number | null
 * @param {number|string|null} currentFieldId - Guard self-reference
 * @param {Set} visited - Cycle guard
 * @returns {{ ok: boolean, value: number|null, error: string|null }}
 */
export function evaluateCellFormulaDetailed(
  expr,
  rowData = {},
  sectionFields = [],
  resolveFieldValue = null,
  currentFieldId = null,
  visited = new Set(),
  options = {}
) {
  if (!isCellFormula(expr)) {
    return { ok: false, value: null, error: 'Not a formula' };
  }

  const body = expr.trim().slice(1).trim();
  if (!body) {
    return { ok: false, value: null, error: 'Empty formula' };
  }

  const nextVisited = new Set(visited);
  if (currentFieldId !== null && currentFieldId !== undefined) {
    nextVisited.add(Number(currentFieldId));
  }

  const tokResult = tokenizeFormula(body, sectionFields);
  if (tokResult.error) {
    return { ok: false, value: null, error: tokResult.error };
  }

  const tokens = tokResult.tokens;
  if (!tokens.length) {
    return { ok: false, value: null, error: 'Empty formula' };
  }

  if (options?.blankRefsAsNull) {
    const fieldTokens = tokens.filter((t) => t.type === 'FIELD');
    if (fieldTokens.length > 0) {
      const anyNonEmpty = fieldTokens.some((t) => {
        const f = t.field;
        const fId = Number(f.id);
        if (nextVisited.has(fId)) return true;
        if (resolveFieldValue) {
          try {
            const v = resolveFieldValue(f, rowData, nextVisited);
            return v !== null && v !== undefined && String(v).trim() !== '';
          } catch {
            return true;
          }
        }
        const raw = rowData?.[String(f.id)];
        return raw !== undefined && raw !== null && String(raw).trim() !== '';
      });
      if (!anyNonEmpty) {
        return { ok: true, value: null, error: null };
      }
    }
  }

  let pos = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++] || null;

  const getRefNumeric = (field) => {
    const fId = Number(field.id);
    if (nextVisited.has(fId)) {
      throw new Error(`Circular reference to "${field.name}"`);
    }
    if (resolveFieldValue) {
      const val = resolveFieldValue(field, rowData, nextVisited);
      if (val === null || val === undefined) return { empty: true, num: 0 };
      return { empty: false, num: val };
    }
    const raw = rowData?.[String(field.id)];
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      return { empty: true, num: 0 };
    }
    const n = parseNumeric(raw);
    if (n === null) {
      throw new Error(`"${field.name}" is not a valid number`);
    }
    return { empty: false, num: n };
  };

  function parseExpression() {
    let left = parseTerm();
    while (peek()?.type === 'OP' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm() {
    let left = parsePower();
    while (peek()?.type === 'OP' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const right = parsePower();
      if (op === '/') {
        if (right === 0) throw new Error('Division by zero');
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  }

  function parsePower() {
    let base = parseUnary();
    if (peek()?.type === 'OP' && peek().value === '^') {
      consume();
      const exp = parsePower();
      base = Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary() {
    if (peek()?.type === 'OP' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const val = parseUnary();
      return op === '-' ? -val : val;
    }
    return parsePostfix();
  }

  function parsePostfix() {
    let val = parsePrimary();
    while (peek()?.type === 'OP' && peek().value === '%') {
      consume();
      val = val / 100;
    }
    return val;
  }

  function parseFunctionCall(fnName) {
    if (peek()?.type !== '(') {
      throw new Error(`Expected "(" after ${fnName}`);
    }
    consume(); // '('
    const args = [];
    if (peek()?.type !== ')') {
      while (true) {
        // Check if arg is a single FIELD ref that happens to be empty (for AVG/MIN/MAX skipping)
        if (
          peek()?.type === 'FIELD' &&
          (tokens[pos + 1]?.type === ',' || tokens[pos + 1]?.type === ')')
        ) {
          const fieldTok = consume();
          const ref = getRefNumeric(fieldTok.field);
          if (!ref.empty) args.push(ref.num);
        } else {
          args.push(parseExpression());
        }

        if (peek()?.type === ',') {
          consume();
          continue;
        }
        break;
      }
    }
    if (peek()?.type !== ')') {
      throw new Error(`Missing closing ")" for ${fnName}`);
    }
    consume(); // ')'

    switch (fnName) {
      case 'SUM':
        return args.reduce((acc, v) => acc + v, 0);
      case 'AVG':
      case 'AVERAGE':
        return args.length ? args.reduce((acc, v) => acc + v, 0) / args.length : 0;
      case 'MIN':
        return args.length ? Math.min(...args) : 0;
      case 'MAX':
        return args.length ? Math.max(...args) : 0;
      case 'ABS':
        if (args.length !== 1) throw new Error('ABS expects 1 argument');
        return Math.abs(args[0]);
      case 'CEIL':
      case 'ROUNDUP':
        if (args.length !== 1) throw new Error(`${fnName} expects 1 argument`);
        return Math.ceil(args[0]);
      case 'FLOOR':
      case 'ROUNDDOWN':
        if (args.length !== 1) throw new Error(`${fnName} expects 1 argument`);
        return Math.floor(args[0]);
      case 'ROUND': {
        if (args.length < 1 || args.length > 2) throw new Error('ROUND expects 1 or 2 arguments');
        const digits = args.length === 2 ? Math.trunc(args[1]) : 0;
        const factor = Math.pow(10, digits);
        return Math.round(args[0] * factor) / factor;
      }
      default:
        throw new Error(`Unsupported function ${fnName}`);
    }
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) {
      throw new Error('Unexpected end of formula');
    }
    if (tok.type === 'NUM') {
      consume();
      return tok.value;
    }
    if (tok.type === 'FIELD') {
      consume();
      return getRefNumeric(tok.field).num;
    }
    if (tok.type === 'FUNC') {
      consume();
      return parseFunctionCall(tok.name);
    }
    if (tok.type === '(') {
      consume();
      const val = parseExpression();
      if (peek()?.type !== ')') {
        throw new Error('Missing closing ")"');
      }
      consume();
      return val;
    }
    throw new Error(`Unexpected token "${tok.value || tok.type}"`);
  }

  try {
    const result = parseExpression();
    if (pos < tokens.length) {
      const rem = tokens[pos];
      return {
        ok: false,
        value: null,
        error: `Unexpected "${rem.value || rem.type}" in formula`,
      };
    }
    if (!Number.isFinite(result)) {
      return { ok: false, value: null, error: 'Invalid numeric result' };
    }
    return { ok: true, value: result, error: null };
  } catch (err) {
    return { ok: false, value: null, error: err.message || 'Invalid formula' };
  }
}
