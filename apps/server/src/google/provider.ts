import type { User } from '../db/schema.ts'
import type { DemoRegistry } from '../demo/registry.ts'
import { Errors } from '../lib/errors.ts'
import type { GoogleWorkspace } from './types.ts'

/** Builds the real googleapis workspace for a linked user. Injected so tests never hit Google. */
export type RealWorkspaceFactory = (user: User) => GoogleWorkspace

/** Picks the DemoGoogleAdapter for demo users and the real adapter for linked users. */
export class GoogleProvider {
  constructor(
    private readonly demo: DemoRegistry,
    private readonly real: RealWorkspaceFactory | undefined,
  ) {}

  forUser(user: User): GoogleWorkspace {
    if (user.demo) return this.demo.world(user.id)
    if (!this.real) throw Errors.notConfigured('Google')
    return this.real(user)
  }
}
