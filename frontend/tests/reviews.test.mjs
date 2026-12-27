import assert from 'node:assert/strict'
import test from 'node:test'
import { canReview, mergeReviews, reviewIssues } from '../src/review-model.ts'
import { guideText, locationText } from '../src/model.ts'

test('only available completed bookings can open the editor', () => {
  for (const status of ['SCHEDULED','IN_USE','COMPLETED','ENDED','CANCELLED']) {
    for (const reviewStatus of ['AVAILABLE','UNAVAILABLE','WRITTEN',undefined]) {
      assert.equal(canReview({ status, reviewStatus }),status === 'COMPLETED' && reviewStatus === 'AVAILABLE')
    }
  }
})
test('review score, allowed options and trimmed Unicode length', () => {
  const options = ['A','B','C','D']
  const check = data => reviewIssues({ rating:1, keywords:[], body:'ok', ...data },options)
  for (const rating of [0,6,NaN,1.2]) assert(check({rating}).rating)
  for (const rating of [1,2,3,4,5]) assert(!check({rating}).rating)
  for (const keywords of [['A','A'],options,['E']]) assert(check({keywords}).keywords)
  for (const keywords of [[],['C','B','A']]) assert(!check({keywords}).keywords)
  assert(check({body:'  \n '}).body)
  assert(!check({body:'  ' + '🌿'.repeat(1000) + '\n'}).body)
  assert(check({body:'가'.repeat(1001)}).body)
})
test('refresh first page, append later pages once per ID', () => {
  const recent = [{id:'old'}]
  const first = [{id:'a'},{id:'b'}]
  assert.deepEqual(mergeReviews(recent,first),first)
  assert.deepEqual(mergeReviews(first,[{id:'b'},{id:'c'}],'after'),[...first,{id:'c'}])
})
test('legacy fields fall back to the received region and keep facility restrictions', () => {
  assert.equal(locationText({region:'서울',address:'서울 강남 예시로 1 (가상 지점)'}),'서울')
  assert.equal(locationText({region:'서울',address:'안내한 위치'}),'안내한 위치')
  assert.equal(guideText('가상 독서실입니다. 컴퓨터는 제공하지 않습니다.'),'컴퓨터는 제공하지 않습니다.')
})
