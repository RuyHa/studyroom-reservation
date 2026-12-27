import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import tokens from '../design/tokens.json' with { type: 'json' }
import { css } from '../design/generate.mjs'

test('웹 CSS가 플랫폼 공통 토큰과 일치하고 터치와 행간이 규격에 맞는다', () => {
  assert.equal(readFileSync(new URL('../src/tokens.css', import.meta.url), 'utf8'), css)
  assert.deepEqual(Object.values(tokens.space), [8, 16, 24, 32, 40, 48, 56, 64, 80, 96])
  assert.deepEqual(tokens.layout, { mobile: 16, web: 32, card: 16, item: 16 })
  assert.deepEqual(tokens.size, { control: 48, large: 56, touch: 48 })
  assert.deepEqual(tokens.radius, { small: 8, control: 8, card: 16 })
  assert.equal(tokens.type.label.weight, 500)
  assert.equal(tokens.type.section.weight, 600)
  assert(Object.values(tokens.type).every(({ weight }) => weight >= 400 && weight <= 600))
  assert.deepEqual(Object.values(tokens.icon), [16, 24, 32])
  for (const [name, size, line] of [
    ['body', 16, 24],
    ['caption', 13, 20],
    ['secondary', 14, 21],
    ['section', 20, 24],
    ['title', 24, 29],
    ['display', 32, 38],
  ]) {
    assert.equal(tokens.type[name].size, size)
    assert.equal(tokens.type[name].line, line)
  }
})

function luminance(hex) {
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)
    .map((str) => {
      const v = parseInt(str, 16) / 255
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    })
  return r * 0.2126 + g * 0.7152 + b * 0.0722
}
test('주요 텍스트 대비 4.5 이상, 포커스와 입력선 대비 3 이상', () => {
  for (const [a, b, minimum = 4.5] of [
    ['surface', 'text'],
    ['canvas', 'muted'],
    ['surface', 'link'],
    ['subtle', 'secondary'],
    ['secondaryHover', 'secondary'],
    ['passSurface', 'text'],
    ['passTint', 'text'],
    ['pointSurface', 'text'],
    ['pointTint', 'text'],
    ['passSurface', 'neutralStrong2'],
    ['pointSurface', 'neutralStrong2'],
    ['passTint', 'neutralStrong2'],
    ['pointTint', 'neutralStrong2'],
    ['passSurface', 'focus', 3],
    ['pointSurface', 'focus', 3],
    ['onAction', 'action'],
    ['onDanger', 'danger'],
    ['selected', 'success'],
    ['disabledSurface', 'disabled'],
    ['errorSurface', 'error'],
    ['selected', 'action'],
    ['neutralWeak1', 'disabled'],
    ['warningWeak', 'warning'],
    ['surface', 'danger'],
    ['surface', 'focus', 3],
    ['surface', 'control', 3],
  ]) {
    const ratio =
      (luminance(tokens.palette[tokens.color[a] || a]) + 0.05) /
      (luminance(tokens.palette[tokens.color[b] || b]) + 0.05)
    assert(ratio >= minimum, a + '/' + b + ' ' + ratio)
  }
})

test('스터디룸 주색과 선택 단계, 경고 및 위험 토큰을 유지한다', () => {
  const p = tokens.palette
  assert.deepEqual(
    [
      p.primaryMain,
      p.primaryPresshoverStrong3,
      p.primaryWeak,
      p.primaryWeak1,
      p.primaryWeak2,
      p.primaryWeak3,
      p.primaryWeak4,
    ],
    ['#137A4B', '#0C5A36', '#EAF6EF', '#CDEAD8', '#A2D5B5', '#6FBE8D', '#359F65'],
  )
  assert.deepEqual(
    [p.dangerMain, p.dangerWeak, p.warningMain, p.warningWeak],
    ['#E5000F', '#FEF5F5', '#CC4100', '#FEF8F2'],
  )
  assert.equal(tokens.color.focus, 'primaryMain')
  assert.equal(tokens.color.canvas, 'staticWhite')
  assert.equal(tokens.font.family, "Pretendard, 'Apple SD Gothic Neo', Roboto, Arial, sans-serif")
})
