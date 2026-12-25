import { z } from 'zod'

const paisePerRupee = 100

export const paiseSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)

export const percentSchema = z.number().min(0).max(100).multipleOf(0.01)

export const rupeesToPaise = (rupees: number) => Math.round(rupees * paisePerRupee)

export const paiseToRupees = (paise: number) => paise / paisePerRupee

export const percentOfPaise = (amountPaise: number, percent: number) => Math.round((amountPaise * percent) / 100)

export const clampPaise = (paise: number, maxPaise = Number.MAX_SAFE_INTEGER) => Math.min(Math.max(0, Math.round(paise)), maxPaise)

const inrFormatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })

export const formatInr = (paise: number) => inrFormatter.format(paiseToRupees(paise))

const wholeRupeeFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })

const fractionalRupeeFormatter = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const formatInrCode = (paise: number) => {
  const formatter = paise % paisePerRupee === 0 ? wholeRupeeFormatter : fractionalRupeeFormatter
  return `INR ${formatter.format(paiseToRupees(paise))}`
}
