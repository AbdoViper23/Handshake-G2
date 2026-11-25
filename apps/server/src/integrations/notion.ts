import { withTimeout } from '../lib/errors.ts'

export const NOTION_VERSION = '2022-06-28'
const NOTION_API = 'https://api.notion.com/v1'
const TIMEOUT_MS = 8000

export interface MirrorPromise {
  id: string
  direction: string
  object: string
  dueAt: Date | null
  personLabel: string
}

/**
 * Notion mirror of confirmed promises (S4, docs/06). Database properties: Name (title), Direction (select),
 * Due (date), Status (select), Person (rich text), Handshake ID (rich text, used to find the page on keep).
 * Failures never block the app: the ledger in our database is the source of truth.
 */
export class NotionMirror {
  constructor(
    private readonly token: string,
    private readonly databaseId: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private call(path: string, method: string, body: unknown): Promise<unknown> {
    return withTimeout(
      TIMEOUT_MS,
      async signal => {
        const res = await this.fetchImpl(`${NOTION_API}${path}`, {
          method,
          headers: { Authorization: `Bearer ${this.token}`, 'Notion-Version': NOTION_VERSION, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal,
        })
        if (!res.ok) throw new Error(`notion ${res.status}`)
        return res.json()
      },
      () => new Error('notion timeout'),
    )
  }

  async created(p: MirrorPromise): Promise<void> {
    const who = p.personLabel.split(' ')[0] ?? p.personLabel
    await this.call('/pages', 'POST', {
      parent: { database_id: this.databaseId },
      properties: {
        Name: { title: [{ text: { content: p.direction === 'user_owes' ? `${p.object} to ${who}` : `${who}: ${p.object}` } }] },
        Direction: { select: { name: p.direction === 'user_owes' ? 'You owe' : 'They owe' } },
        ...(p.dueAt ? { Due: { date: { start: p.dueAt.toISOString().slice(0, 10) } } } : {}),
        Status: { select: { name: 'Open' } },
        Person: { rich_text: [{ text: { content: p.personLabel } }] },
        'Handshake ID': { rich_text: [{ text: { content: p.id } }] },
      },
    })
  }

  async kept(promiseId: string): Promise<void> {
    const found = (await this.call(`/databases/${this.databaseId}/query`, 'POST', {
      filter: { property: 'Handshake ID', rich_text: { equals: promiseId } },
      page_size: 1,
    })) as { results?: { id: string }[] }
    const page = found.results?.[0]
    if (!page) return
    await this.call(`/pages/${page.id}`, 'PATCH', { properties: { Status: { select: { name: 'Kept' } } } })
  }
}
