/**
 * Server clock. Demo users can have their clock shifted forward (POST /v1/demo/advance, docs/13).
 * Every computation for a user goes through nowFor(userId).
 */
export class Clock {
  private readonly offsets = new Map<string, number>()

  constructor(private readonly base: () => Date = () => new Date()) {}

  realNow(): Date {
    return this.base()
  }

  nowFor(userId: string): Date {
    return new Date(this.base().getTime() + (this.offsets.get(userId) ?? 0))
  }

  advanceDays(userId: string, days: number): void {
    this.offsets.set(userId, (this.offsets.get(userId) ?? 0) + days * 86_400_000)
  }

  offsetDays(userId: string): number {
    return Math.round((this.offsets.get(userId) ?? 0) / 86_400_000)
  }

  reset(userId: string): void {
    this.offsets.delete(userId)
  }
}
