/** Patterns that look like real credentials. Docs that merely name a prefix (e.g. `sk-ant-`) do not match. */
export const SECRET_PATTERNS: { name: string; re: RegExp }[] = [
  { name: 'anthropic key', re: /sk-ant-[A-Za-z0-9_-]{20,}/ },
  { name: 'google oauth secret', re: /GOCSPX-[A-Za-z0-9_-]{10,}/ },
  { name: 'google api key', re: /AIza[0-9A-Za-z_-]{30,}/ },
  { name: 'deepgram token header', re: /Token [0-9a-f]{32,}/ },
  { name: 'bearer token', re: /Bearer [A-Za-z0-9._~+/=-]{30,}/ },
  { name: 'notion token', re: /\b(?:secret|ntn)_[A-Za-z0-9]{30,}/ },
  { name: 'private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
]

export function findSecrets(text: string): { name: string; line: number }[] {
  const hits: { name: string; line: number }[] = []
  text.split('\n').forEach((line, i) => {
    for (const p of SECRET_PATTERNS) if (p.re.test(line)) hits.push({ name: p.name, line: i + 1 })
  })
  return hits
}
