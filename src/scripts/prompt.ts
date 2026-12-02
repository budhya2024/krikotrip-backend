import readline from 'readline'

let pipedLines: AsyncIterator<string> | null = null

const readPipedLine = async (query: string): Promise<string> => {
  process.stdout.write(query)
  pipedLines ??= readline.createInterface({ input: process.stdin, terminal: false })[Symbol.asyncIterator]()
  const next = await pipedLines.next()
  process.stdout.write('\n')
  return next.done ? '' : next.value.trim()
}

const readHiddenFromTerminal = (query: string): Promise<string> =>
  new Promise((resolve) => {
    const stdin = process.stdin
    let input = ''
    process.stdout.write(query)
    stdin.setRawMode(true)
    stdin.resume()

    const finish = () => {
      stdin.setRawMode(false)
      stdin.pause()
      stdin.removeListener('data', onData)
      process.stdout.write('\n')
      resolve(input)
    }

    const onData = (chunk: Buffer) => {
      for (const char of chunk.toString()) {
        if (char === '\n' || char === '\r' || char === '\u0004') {
          finish()
          return
        }
        if (char === '\u0003') {
          process.exit(1)
        }
        if (char === '\u0008' || char === '\x7f') {
          if (input.length > 0) {
            input = input.slice(0, -1)
            process.stdout.write('\b \b')
          }
          continue
        }
        input += char
        process.stdout.write('*')
      }
    }

    stdin.on('data', onData)
  })

const readLineFromTerminal = (query: string): Promise<string> =>
  new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
    rl.question(query, (answer) => {
      rl.close()
      resolve(answer.trim())
    })
  })

export const promptHidden = (query: string): Promise<string> =>
  process.stdin.isTTY ? readHiddenFromTerminal(query) : readPipedLine(query)

export const promptLine = (query: string): Promise<string> =>
  process.stdin.isTTY ? readLineFromTerminal(query) : readPipedLine(query)
