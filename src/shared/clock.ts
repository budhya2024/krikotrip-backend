export interface Clock {
  now: () => Date
}

export const systemClock: Clock = {
  now: () => new Date(),
}

export const businessTimeZone = 'Asia/Kolkata'

export const datePartsInZone = (date: Date, timeZone = businessTimeZone) => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date)
  const valueOf = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ''
  return { year: valueOf('year'), month: valueOf('month'), day: valueOf('day') }
}
