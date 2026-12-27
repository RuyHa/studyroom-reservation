import tokens from './tokens.json' with { type: 'json' }
import { writeFileSync } from 'node:fs'

const kebab = (key) => key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())

function declarations(group, path = '') {
  return Object.entries(group).flatMap(([key, value]) => {
    const name = path + kebab(key)
    if (typeof value === 'object') return declarations(value, name + '-')
    if (path === 'color-') {
      if (!Object.hasOwn(tokens.palette, value)) throw new Error('Unknown palette entry ' + value)
      return '  --' + name + ': var(--palette-' + kebab(value) + ');'
    }
    if (path.startsWith('type-') && key !== 'weight')
      return '  --' + name + ': ' + value / 16 + 'rem;'
    const unit = typeof value === 'number' && key !== 'weight' ? 'px' : ''
    return '  --' + name + ': ' + value + unit + ';'
  })
}
export const css = [
  '/* Generated from design/tokens.json */',
  ':root {',
  ...declarations(tokens),
  '}',
  '',
].join('\n')
if (import.meta.main) writeFileSync(new URL('../src/tokens.css', import.meta.url), css)
