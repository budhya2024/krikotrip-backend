import { and, count, desc, eq, sql, type SQL } from 'drizzle-orm'
import { db } from '@/db/client'
import { destinations, enquiries, vendorPayouts, type VendorPayoutStatus } from '@/db/schema'
import { buildPageMeta, toOffset, type PaginationQuery } from '@/shared/pagination'

export interface ListVendorPayoutsQuery extends PaginationQuery {
  status?: VendorPayoutStatus | undefined
}

const sumByStatus = (status: VendorPayoutStatus) =>
  sql<number>`coalesce(sum(${vendorPayouts.amountPaise}) filter (where ${vendorPayouts.status} = ${status}), 0)::int`

export const summarizeVendorPayouts = async (vendorId: string, extraCondition?: SQL) => {
  const [summary] = await db
    .select({
      pendingPaise: sumByStatus('pending'),
      processingPaise: sumByStatus('processing'),
      paidPaise: sumByStatus('paid'),
    })
    .from(vendorPayouts)
    .where(and(eq(vendorPayouts.vendorId, vendorId), extraCondition))
  return {
    pendingPaise: summary?.pendingPaise ?? 0,
    processingPaise: summary?.processingPaise ?? 0,
    paidPaise: summary?.paidPaise ?? 0,
  }
}

export const listVendorPortalPayouts = async (vendorId: string, query: ListVendorPayoutsQuery) => {
  const where = and(eq(vendorPayouts.vendorId, vendorId), query.status ? eq(vendorPayouts.status, query.status) : undefined)
  const [[totalRow], rows, summary] = await Promise.all([
    db.select({ total: count() }).from(vendorPayouts).where(where),
    db
      .select({
        payout: vendorPayouts,
        enquiryReference: enquiries.reference,
        customerName: enquiries.customerName,
        destination: destinations.name,
      })
      .from(vendorPayouts)
      .leftJoin(enquiries, eq(enquiries.id, vendorPayouts.enquiryId))
      .leftJoin(destinations, eq(destinations.id, enquiries.destinationId))
      .where(where)
      .orderBy(desc(vendorPayouts.createdAt))
      .limit(query.limit)
      .offset(toOffset(query)),
    summarizeVendorPayouts(vendorId),
  ])
  return {
    data: rows.map((row) => ({
      id: row.payout.id,
      enquiryId: row.payout.enquiryId,
      enquiryReference: row.enquiryReference,
      customerName: row.customerName,
      destination: row.destination,
      amountPaise: row.payout.amountPaise,
      status: row.payout.status,
      reference: row.payout.reference,
      paidAt: row.payout.paidAt ? row.payout.paidAt.toISOString() : null,
      createdAt: row.payout.createdAt.toISOString(),
    })),
    meta: { ...buildPageMeta(query, Number(totalRow?.total ?? 0)), summary },
  }
}
