const legacySslModes = new Set(['prefer', 'require', 'verify-ca'])

export const withVerifiedSsl = (connectionString: string) => {
  const url = new URL(connectionString)
  const sslMode = url.searchParams.get('sslmode')
  if (sslMode && legacySslModes.has(sslMode)) {
    url.searchParams.set('sslmode', 'verify-full')
  }
  return url.toString()
}
