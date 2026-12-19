import { z } from 'zod'
import { enquiryPaymentStatusEnum } from '@/db/schema/enquiries'
import {
  enquiryPaymentEntryStatusEnum,
  enquiryPaymentKindEnum,
  paymentDueOnEnum,
  paymentMethodEnum,
  paymentPartyEnum,
} from '@/db/schema/payments'

export const paymentKindSchema = z.enum(enquiryPaymentKindEnum.enumValues)
export const paymentMethodSchema = z.enum(paymentMethodEnum.enumValues)
export const paymentPartySchema = z.enum(paymentPartyEnum.enumValues)
export const paymentEntryStatusSchema = z.enum(enquiryPaymentEntryStatusEnum.enumValues)
export const paymentDueOnSchema = z.enum(paymentDueOnEnum.enumValues)
export const planItemStatusSchema = z.enum(['paid', 'partly_paid', 'overdue', 'due', 'upcoming'])
export const bookingPaymentStatusSchema = z.enum(enquiryPaymentStatusEnum.enumValues)

export const customerPaymentsSchema = z.object({
  finalPricePaise: z.number().int().nullable(),
  receivedPaise: z.number().int(),
  balancePaise: z.number().int().nullable(),
  paymentStatus: bookingPaymentStatusSchema,
  plan: z.array(
    z.object({
      label: z.string(),
      amountPaise: z.number().int(),
      paidPaise: z.number().int(),
      dueOn: paymentDueOnSchema,
      dueDate: z.string().nullable(),
      status: planItemStatusSchema,
    }),
  ),
  receipts: z.array(
    z.object({
      receiptNumber: z.string(),
      kind: paymentKindSchema,
      amountPaise: z.number().int(),
      method: paymentMethodSchema,
      receivedAt: z.string(),
      receivedBy: z.string(),
    }),
  ),
})
