import type { Clock } from '../lib/clock.ts'
import { DemoWorld } from './world.ts'

/** In-memory DemoGoogleAdapter instances, one per demo user. Re-seeded on demand after a restart. */
export class DemoRegistry {
  private readonly worlds = new Map<string, DemoWorld>()

  constructor(private readonly clock: Clock) {}

  world(userId: string): DemoWorld {
    let w = this.worlds.get(userId)
    if (!w) {
      w = new DemoWorld(this.clock.nowFor(userId), () => this.clock.nowFor(userId))
      this.worlds.set(userId, w)
    }
    return w
  }

  reset(userId: string): DemoWorld {
    this.worlds.delete(userId)
    return this.world(userId)
  }

  drop(userId: string): void {
    this.worlds.delete(userId)
  }
}
