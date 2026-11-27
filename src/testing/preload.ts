const protectedBranches = new Set(['production', 'main'])

const assertIsolatedTestDatabase = () => {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('Tests must run with NODE_ENV=test. Use `bun run test`, which loads .env.test.')
  }
  const branch = process.env.NEON_BRANCH ?? ''
  if (protectedBranches.has(branch)) {
    throw new Error(`Refusing to run tests against the "${branch}" Neon branch. Point .env.test at the "test" branch.`)
  }
}

assertIsolatedTestDatabase()
