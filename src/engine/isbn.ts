// Pure-JS mirror of engine/isbn.go. Keep both sides in lockstep: the parity
// vectors in isbn.test.ts are the contract.

export function normalizeISBN(raw: string): string {
  let out = ''
  for (const ch of raw) {
    if (ch >= '0' && ch <= '9') out += ch
    else if (ch === 'x' || ch === 'X') out += 'X'
  }
  return out
}

export function validISBN10(s: string): boolean {
  if (s.length !== 10) return false
  let sum = 0
  for (let i = 0; i < 10; i++) {
    const c = s[i]
    let v: number
    if (c === 'X' && i === 9) v = 10
    else if (c >= '0' && c <= '9') v = Number(c)
    else return false
    sum += (10 - i) * v
  }
  return sum % 11 === 0
}

export function validISBN13(s: string): boolean {
  if (s.length !== 13) return false
  let sum = 0
  for (let i = 0; i < 13; i++) {
    const c = s[i]
    if (c < '0' || c > '9') return false
    sum += Number(c) * (i % 2 === 1 ? 3 : 1)
  }
  return sum % 10 === 0
}

function checkDigit13(first12: string): string {
  let sum = 0
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 1 ? 3 : 1)
  return String((10 - (sum % 10)) % 10)
}

export function isbn10to13(s: string): string | null {
  if (s.length !== 10 || !validISBN10(s)) return null
  const body = `978${s.slice(0, 9)}`
  return body + checkDigit13(body)
}

export function isbn13to10(s: string): string | null {
  if (s.length !== 13 || !validISBN13(s) || !s.startsWith('978')) return null
  const body = s.slice(3, 12)
  let sum = 0
  for (let i = 0; i < 9; i++) sum += (10 - i) * Number(body[i])
  const check = (11 - (sum % 11)) % 11
  return body + (check === 10 ? 'X' : String(check))
}
