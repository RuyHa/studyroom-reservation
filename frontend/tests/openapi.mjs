import ts from 'typescript'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { operations } from '../src/contract.ts'

// Expected error sets from the integrated specification §§2, 5 and 10.
const common = {
  400: 'INVALID_INPUT',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR',
  503: 'UNAVAILABLE',
}
const expected = {
  H01: { 403: 'FORBIDDEN', 415: 'UNSUPPORTED_MEDIA', 422: 'CONSENT_REQUIRED,WEAK_PASSWORD' },
  H02: { 403: 'FORBIDDEN', 410: 'LINK_INVALID', 415: 'UNSUPPORTED_MEDIA' },
  H03: { 403: 'FORBIDDEN', 415: 'UNSUPPORTED_MEDIA' },
  H04: { 403: 'FORBIDDEN', 410: 'LINK_INVALID', 415: 'UNSUPPORTED_MEDIA' },
  H05: { 401: 'BAD_CREDENTIALS', 403: 'EMAIL_UNVERIFIED,FORBIDDEN', 415: 'UNSUPPORTED_MEDIA' },
  H06: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN' },
  H07: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN' },
  H08: { 403: 'FORBIDDEN', 415: 'UNSUPPORTED_MEDIA' },
  H09: { 403: 'FORBIDDEN', 410: 'LINK_INVALID', 415: 'UNSUPPORTED_MEDIA', 422: 'WEAK_PASSWORD' },
  B01: {},
  B02: { 404: 'NOT_FOUND' },
  B03: { 404: 'NOT_FOUND' },
  R01: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'CLOSED',
    422: 'INVALID_TIME,OUTSIDE_WINDOW,TOO_LONG',
  },
  R02: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'CLOSED,MEMBER_CONFLICT,PASS_CONFLICT,SEAT_CONFLICT,SEAT_STOPPED',
    415: 'UNSUPPORTED_MEDIA',
    422: 'INVALID_TIME,OUTSIDE_WINDOW,TOO_LONG',
  },
  R03: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'CLOSED,INSUFFICIENT_POINTS,IN_PROGRESS,KEY_EXPIRED,KEY_REUSED,MEMBER_CONFLICT,PASS_CONFLICT,SEAT_CONFLICT,SEAT_STOPPED,STALE',
    415: 'UNSUPPORTED_MEDIA',
    422: 'INVALID_TIME,OUTSIDE_WINDOW,TOO_LONG',
  },
  R04: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND' },
  R05: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND' },
  R06: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'IN_PROGRESS,KEY_EXPIRED,KEY_REUSED,NOT_CANCELLABLE,PASS_CONFLICT,STALE',
    415: 'UNSUPPORTED_MEDIA',
  },
  R07: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'IN_PROGRESS,KEY_EXPIRED,KEY_REUSED,REVIEW_ALREADY_EXISTS,REVIEW_NOT_ELIGIBLE',
    415: 'UNSUPPORTED_MEDIA',
    422: 'INVALID_REVIEW',
  },
  W01: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN' },
  W02: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    409: 'IN_PROGRESS,KEY_EXPIRED,KEY_REUSED',
    415: 'UNSUPPORTED_MEDIA',
    422: 'INVALID_AMOUNT',
  },
  P01: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND' },
  P02: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND' },
  P03: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'INSUFFICIENT_POINTS,IN_PROGRESS,KEY_EXPIRED,KEY_REUSED,STALE',
    415: 'UNSUPPORTED_MEDIA',
  },
  P04: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN' },
  P05: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'NOT_CANCELLABLE' },
  P06: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'IN_PROGRESS,KEY_EXPIRED,KEY_REUSED,NOT_CANCELLABLE,PASS_CONFLICT,STALE',
    415: 'UNSUPPORTED_MEDIA',
  },
  G01: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN' },
  G02: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    409: 'IN_PROGRESS,KEY_EXPIRED,KEY_REUSED',
    415: 'UNSUPPORTED_MEDIA',
    422: 'INVALID_BRANCH',
  },
  G03: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'IN_PROGRESS,KEY_EXPIRED,KEY_REUSED',
    413: 'FILE_TOO_LARGE',
    415: 'UNSUPPORTED_MEDIA',
    422: 'INVALID_PHOTO',
  },
  G04: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'EXISTING_BOOKINGS,IN_PROGRESS,KEY_EXPIRED,KEY_REUSED,STALE',
    415: 'UNSUPPORTED_MEDIA',
    422: 'INVALID_BRANCH,INVALID_PHOTO',
  },
  G05: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND' },
  G06: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'EXISTING_BOOKINGS,IN_PROGRESS,KEY_EXPIRED,KEY_REUSED,STALE',
    415: 'UNSUPPORTED_MEDIA',
    422: 'INVALID_HOURS',
  },
  G07: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'EXISTING_BOOKINGS,IN_PROGRESS,KEY_EXPIRED,KEY_REUSED,STALE',
    415: 'UNSUPPORTED_MEDIA',
    422: 'DUPLICATE_LABEL,INVALID_LAYOUT',
  },
  X01: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'ALREADY_BLOCKED',
    415: 'UNSUPPORTED_MEDIA',
    422: 'INVALID_TIME,REASON_REQUIRED',
  },
  X02: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'ACTIVE_EXISTS,ALREADY_BLOCKED,IN_PROGRESS,KEY_EXPIRED,KEY_REUSED,PASS_CONFLICT,STALE',
    415: 'UNSUPPORTED_MEDIA',
  },
  X03: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'ALREADY_BLOCKED',
    415: 'UNSUPPORTED_MEDIA',
    422: 'INVALID_TIME',
  },
  X04: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'ACTIVE_EXISTS,ALREADY_BLOCKED,IN_PROGRESS,KEY_EXPIRED,KEY_REUSED,PASS_CONFLICT,STALE',
    415: 'UNSUPPORTED_MEDIA',
  },
  M01: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND' },
  M02: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND' },
  M03: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CLOSED,NOT_ACTIVE' },
  M04: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'CLOSED,IN_PROGRESS,KEY_EXPIRED,KEY_REUSED,NOT_ACTIVE,SEAT_CONFLICT,SEAT_STOPPED,STALE',
    415: 'UNSUPPORTED_MEDIA',
    422: 'CONSULT_REQUIRED,INVALID_TARGET,REASON_REQUIRED',
  },
  M05: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'IN_PROGRESS,KEY_EXPIRED,KEY_REUSED,NOT_ACTIVE,REFUND_LIMIT,STALE,WRONG_PAYMENT',
    415: 'UNSUPPORTED_MEDIA',
    422: 'INVALID_AMOUNT,REASON_REQUIRED',
  },
  M06: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND' },
  M07: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'ALTERNATIVE_EXISTS,CLOSED,IN_PROGRESS,KEY_EXPIRED,KEY_REUSED,NOT_ACTIVE,STALE,WRONG_PAYMENT',
    415: 'UNSUPPORTED_MEDIA',
    422: 'FAULT_REQUIRED,REASON_REQUIRED',
  },
  S01: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND' },
  S02: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND' },
  S03: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND' },
  S04: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND' },
  S05: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND' },
  S06: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND' },
  N01: { 401: 'SESSION_REQUIRED', 403: 'FORBIDDEN' },
  N02: {
    401: 'SESSION_REQUIRED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'IN_PROGRESS,KEY_EXPIRED,KEY_REUSED,NOT_RESENDABLE,STALE',
    415: 'UNSUPPORTED_MEDIA',
  },
}
const base = 'http://127.0.0.1:3000'
assert.equal((await fetch(base + '/docs')).status, 200)
const spec = await (await fetch(base + '/openapi.json')).json()
const ui = readFileSync('src/ui.tsx', 'utf8')
const contract = readFileSync('src/contract.ts', 'utf8')
const checks = []
const warnings = new Set()
function type(s) {
  if (!s) return 'undefined'
  if (s.anyOf) return s.anyOf.map(type).join('|')
  if (s.enum) return s.enum.map((x) => JSON.stringify(x)).join('|')
  if (s.type === 'object')
    return (
      '{' +
      Object.entries(s.properties)
        .map(([k, v]) => k + (s.required?.includes(k) ? '' : '?') + ':' + type(v))
        .join(',') +
      '}'
    )
  if (s.type === 'array') return 'Array<' + type(s.items) + '>'
  if (s.format === 'binary') return 'File'
  return s.type === 'integer' ? 'number' : s.type
}
const total = Object.values(spec.paths).reduce((n, p) => n + Object.keys(p).length, 0)
assert.equal(total, Object.keys(operations).length)
let examples = 0
for (const [key, [method, path, needsKey, success]] of Object.entries(operations)) {
  const op = spec.paths['/api/v1' + path][method.toLowerCase()]
  assert.equal(op.operationId, key)
  const params = op.parameters
  assert.equal(
    params.some((p) => p.name === 'Idempotency-Key' && p.in === 'header' && p.required),
    needsKey,
  )
  const q = params.filter((p) => p.in === 'query')
  const form = op.requestBody?.content[key === 'G03' ? 'multipart/form-data' : 'application/json']
  const input = form
    ? type(form.schema)
    : q.length
      ? '{' + q.map((p) => p.name + (p.required ? '' : '?') + ':' + type(p.schema)).join(',') + '}'
      : 'undefined'
  const response = op.responses[success]
  assert(response, key)
  const body = response.content?.['application/json']
  checks.push(
    'type ' +
      key +
      ' = Assert<Same<Flat<Contract["' +
      key +
      '"]>,Flat<[' +
      (body ? type(body.schema) : 'void') +
      ',' +
      input +
      ']>>>',
  )
  for (const [kind, part] of [
    ['request', form],
    ['response', body],
  ]) {
    if (part?.example) {
      checks.push(
        'const ' +
          key +
          '_' +
          kind +
          ':Contract["' +
          key +
          '"][' +
          (kind === 'response' ? 0 : 1) +
          ']=' +
          JSON.stringify(part.example),
      )
      examples++
    }
  }
  const actual = {}
  for (const [status, r] of Object.entries(op.responses)) {
    assert(r.headers['X-Request-Id'] && r.headers['X-Server-Time'])
    if (+status === success) continue
    actual[status] = r.description.split(/,\s*/).sort().join(',')
    for (const code of actual[status].split(',')) if (!ui.includes(code)) warnings.add(code)
    const err = r.content['application/json'].schema
    assert.equal(err.properties.code.enum.slice().sort().join(','), actual[status])
    checks.push(
      'type ' + key + '_' + status + ' = Assert<' + type(err) + ' extends Error?true:false>',
    )
  }
  const wanted = { ...common, ...expected[key] }
  assert.deepEqual(actual, wanted, key)
}
const source =
  contract +
  '\ntype Flat<T> = T extends object ? {[K in keyof T]:Flat<T[K]>}:T\ntype Same<A,B>=(<T>()=>T extends A?1:2) extends (<T>()=>T extends B?1:2)?true:false\ntype Assert<T extends true>=T\n' +
  checks.join('\n')
const options = {
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  types: [],
}
const file = resolve('src/swagger-check.ts')
const host = ts.createCompilerHost(options)
const read = host.readFile
host.readFile = (f) => (f === file ? source : read(f))
const program = ts.createProgram([file], options, host)
const diagnostics = ts.getPreEmitDiagnostics(program)
for (const e of diagnostics.slice(0, 10)) {
  const n = e.file.getLineAndCharacterOfPosition(e.start).line
  console.log(source.split('\n')[n].slice(0, 35), e.code)
}
console.log(
  total,
  'operations,',
  examples,
  'examples,',
  diagnostics.length,
  'type differences, unmapped codes:',
  [...warnings],
)
assert.equal(diagnostics.length, 0)
assert.equal(warnings.size, 0)
