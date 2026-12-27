import test from 'node:test'
import assert from 'node:assert/strict'
import { mapLinks } from '../src/model.ts'

test('map and Google Maps link share the exact public latitude and longitude', () => {
  const links = mapLinks(37.5, 127.03)
  assert.equal(links.google, 'https://www.google.com/maps/search/?api=1&query=37.5%2C127.03')
  assert.equal(new URL(links.embed).searchParams.get('q'), '37.5,127.03')
  assert.equal(new URL(links.embed).searchParams.get('output'), 'embed')
  assert.equal(new URL(mapLinks(0, -180).embed).searchParams.get('q'), '0,-180')
  assert.equal(new URL(mapLinks(-90, 180).google).searchParams.get('query'), '-90,180')
})

test('missing, non-numeric, swapped Korean or invalid coordinates never receive a made-up pin', () => {
  for (const [lat, lng] of [
    [null, 127.03],
    [37.5, undefined],
    ['37.5', 127.03],
    [NaN, 127],
    [37, Infinity],
    [127.03, 37.5],
    [-91, 0],
    [0, 181],
    [0, -181],
  ])
    assert.equal(mapLinks(lat, lng), null)
})
