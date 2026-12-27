import type { MemberBooking, Review, ReviewInput } from './contract'

export function canReview(b: Pick<MemberBooking, 'status' | 'reviewStatus'>) {
  return b.status === 'COMPLETED' && b.reviewStatus === 'AVAILABLE'
}

export function reviewIssues({ rating, keywords, body }: ReviewInput, choices: string[]) {
  const length = [...body.trim()].length
  return {
    rating: !Number.isInteger(rating) || rating < 1 || rating > 5,
    keywords: keywords.length > 3 || new Set(keywords).size !== keywords.length ||
      keywords.some(k => !choices.includes(k)),
    body: length < 1 || length > 1000,
    length,
  }
}

export function mergeReviews(previous: Review[], incoming: Review[], cursor?: string) {
  // The first B03 page supersedes the B02 preview, even if the newest three changed.
  const byId = new Map((cursor ? previous : []).map(r => [r.id, r]))
  for (const review of incoming) byId.set(review.id, review)
  return Array.from(byId.values())
}
