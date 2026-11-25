import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { Card, LiveClientMsg, LiveServerMsg, PairStatusRes, ReportScheduling, ReviewItem } from './index.ts'

describe('shared contracts', () => {
  it('parses a conflict card', () => {
    const card = Card.parse({
      type: 'conflict',
      cardId: 'c1',
      slotStart: '2026-12-01T15:00:00+04:00',
      slotLabel: 'Tue 3:00 PM',
      busyLine: 'Busy: Sara - Acme sync 2:30-3:30',
      options: [
        { id: 'o1', kind: 'book_free', label: 'Free: 4:00 PM', startAt: '2026-12-01T16:00:00+04:00' },
        { id: 'o4', kind: 'keep', label: 'Keep Sara, skip', startAt: null },
      ],
      defaultIndex: 0,
      timeoutMs: 20000,
    })
    expect(card.type).toBe('conflict')
  })

  it('rejects unknown live messages', () => {
    expect(LiveClientMsg.safeParse({ type: 'nope' }).success).toBe(false)
    expect(LiveServerMsg.safeParse({ type: 'transcript', text: 'hi', final: true }).success).toBe(true)
  })

  it('pair status carries a token only when claimed', () => {
    expect(PairStatusRes.safeParse({ status: 'claimed' }).success).toBe(false)
    expect(PairStatusRes.parse({ status: 'pending' }).status).toBe('pending')
  })

  it('review items are a discriminated union', () => {
    const item = ReviewItem.parse({
      kind: 'promise',
      id: 'i1',
      direction: 'user_owes',
      action: 'send',
      object: 'deck',
      dueAt: null,
      dueLabel: null,
      confidence: 0.9,
      quote: "I'll send you the deck by Thursday.",
      keep: true,
      uncertain: false,
    })
    expect(item.kind).toBe('promise')
  })

  it('tool schemas convert to JSON Schema for Claude', () => {
    const js = z.toJSONSchema(ReportScheduling) as { type: string; required: string[] }
    expect(js.type).toBe('object')
    expect(js.required).toEqual(expect.arrayContaining(['status', 'start_iso', 'quote']))
  })
})
