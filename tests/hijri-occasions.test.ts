import assert from 'node:assert/strict'
import { test } from 'node:test'
import { detectOccasions, getNextUpcomingOccasion } from '../src/lib/hijri'

test('the homepage leads with the occasion that falls on the day', (t) => {
  // Umm al-Qura dates for 1447 and 1448.
  const days: [string, string[]][] = [
    ['2026-02-17', []], // 29 Shaban, a Tuesday
    ['2026-02-18', ['ramadan']], // 1 Ramadan
    ['2026-03-17', ['ramadan', 'laylatul-qadr']], // 28 Ramadan
    ['2026-03-20', ['eid-al-fitr', 'friday']], // 1 Shawwal
    ['2026-05-26', ['hajj-season', 'day-of-arafah']], // 9 Dhul-Hijjah
    ['2026-05-27', ['hajj-season', 'eid-al-adha']], // 10 Dhul-Hijjah
    ['2026-06-25', ['ashura', 'thursday-fasting']], // 10 Muharram
  ]
  for (const [day, expected] of days) {
    t.mock.timers.enable({ apis: ['Date'], now: new Date(`${day}T12:00:00`) })
    const types = detectOccasions().map((occasion) => occasion.type)
    assert.deepEqual(types, expected, day)
    t.mock.timers.reset()
  }

  // With nothing on, the next big occasion is counted down, also over the new year.
  const next = (month: number, day: number) => {
    const { type, daysUntil } = getNextUpcomingOccasion({ year: 1448, month, day }) ?? {}
    return [type, daysUntil]
  }
  assert.deepEqual(next(8, 29), ['ramadan', 2])
  assert.deepEqual(next(9, 15), ['hajj-season', 82])
  assert.deepEqual(next(12, 14), ['ashura', 25])
})
