export type MeasureText = (text: string) => number

const ellipsis = '...'

const combiningMarks = /\p{M}/gu

export const toEncodableText = (text: string, supportedCodePoints: ReadonlySet<number>): string => {
  const isSupported = (char: string) => supportedCodePoints.has(char.codePointAt(0) ?? -1)
  const fallbackOf = (char: string) => {
    const base = char.normalize('NFKD').replace(combiningMarks, '')
    return base.length > 0 && [...base].every(isSupported) ? base : '?'
  }
  return [...text.normalize('NFC').replace(/\s+/g, ' ').trim()]
    .map((char) => (isSupported(char) ? char : fallbackOf(char)))
    .join('')
}

const splitToWidth = (word: string, fits: (text: string) => boolean): string[] => {
  const chunks: string[] = []
  let chunk = ''
  for (const char of word) {
    if (chunk && !fits(chunk + char)) {
      chunks.push(chunk)
      chunk = char
    } else {
      chunk += char
    }
  }
  return chunk ? [...chunks, chunk] : chunks
}

const withEllipsis = (line: string, fits: (text: string) => boolean): string => {
  let kept = line
  while (kept && !fits(`${kept}${ellipsis}`)) {
    kept = kept.slice(0, -1)
  }
  return `${kept.trimEnd()}${ellipsis}`
}

export const wrapText = (text: string, maxWidth: number, maxLines: number, measure: MeasureText): string[] => {
  const fits = (candidate: string) => measure(candidate) <= maxWidth
  const words = text
    .split(' ')
    .filter((word) => word.length > 0)
    .flatMap((word) => (fits(word) ? [word] : splitToWidth(word, fits)))

  const lines: string[] = []
  let current = ''
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (current && !fits(candidate)) {
      lines.push(current)
      current = word
    } else {
      current = candidate
    }
  }
  if (current) lines.push(current)

  if (lines.length <= maxLines) return lines
  const kept = lines.slice(0, maxLines)
  const lastLine = kept.pop() ?? ''
  return [...kept, withEllipsis(lastLine, fits)]
}
