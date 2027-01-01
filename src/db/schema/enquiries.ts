import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { createdAtColumn, idColumn, softDelete, timestamps } from './_columns'
import { users } from './auth'
import { destinations, tourPackages } from './catalog'
import { homeOffers } from './content'
import { vendors } from './vendors'

export const enquirySourceEnum = pgEnum('enquiry_source', [
  'package_booking',
  'callback_request',
  'hero_search',
  'admin',
  'chatbot',
])

export const enquiryStatusEnum = pgEnum('enquiry_status', [
  'new',
  'pending',
  'in_progress',
  'confirmed',
  'completed',
  'cancelled',
])

export const enquiryPaymentStatusEnum = pgEnum('enquiry_payment_status', [
  'unpaid',
  'partially_paid',
  'paid',
  'refunded',
])

export const enquiryVendorLeadStatusEnum = pgEnum('enquiry_vendor_lead_status', [
  'unassigned',
  'sent_to_vendor',
  'accepted',
  'declined',
])

export const enquiryVendorOfferStatusEnum = pgEnum('enquiry_vendor_offer_status', [
  'open',
  'declined',
  'accepted',
  'closed',
  'cancelled',
  'removed',
])

export const enquiryActorTypeEnum = pgEnum('enquiry_actor_type', [
  'customer',
  'super_admin',
  'system',
  'vendor',
])

export const enquiryDurationPreferenceEnum = pgEnum('enquiry_duration_preference', [
  '3_4_days',
  '5_6_days',
  '7_8_days',
  '8_10_days',
])

export const enquiryTravelModeEnum = pgEnum('enquiry_travel_mode', ['flights', 'train'])

export const enquiryItineraryStyleEnum = pgEnum('enquiry_itinerary_style', ['relaxed', 'easy', 'balanced', 'packed'])

export const enquiries = pgTable(
  'enquiries',
  {
    id: idColumn(),
    reference: text('reference').notNull().unique(),
    source: enquirySourceEnum('source').default('package_booking').notNull(),
    packageId: uuid('package_id').references(() => tourPackages.id, {
      onDelete: 'set null',
    }),
    packageTitleSnapshot: text('package_title_snapshot'),
    destinationId: uuid('destination_id').references(() => destinations.id, {
      onDelete: 'set null',
    }),
    customerUserId: uuid('customer_user_id'),
    customerName: text('customer_name').notNull(),
    customerEmail: text('customer_email'),
    phoneCountryCode: text('phone_country_code').default('+91').notNull(),
    phone: text('phone').notNull(),
    travelDate: text('travel_date'),
    travellers: integer('travellers').default(1).notNull(),
    adults: integer('adults'),
    children: integer('children'),
    infants: integer('infants'),
    seniors: integer('seniors'),
    durationPreference: enquiryDurationPreferenceEnum('duration_preference'),
    travelMode: enquiryTravelModeEnum('travel_mode'),
    itineraryStyle: enquiryItineraryStyleEnum('itinerary_style'),
    returnDate: text('return_date'),
    originCity: text('origin_city'),
    budgetPaise: integer('budget_paise'),
    message: text('message'),
    pagePath: text('page_path'),
    offerId: uuid('offer_id').references(() => homeOffers.id, { onDelete: 'set null' }),
    offerTitleSnapshot: text('offer_title_snapshot'),
    offerBadgeSnapshot: text('offer_badge_snapshot'),
    status: enquiryStatusEnum('status').default('new').notNull(),
    unitPricePaise: integer('unit_price_paise'),
    estimatePaise: integer('estimate_paise'),
    couponDiscountPaise: integer('coupon_discount_paise').default(0).notNull(),
    loyaltyPointsReserved: integer('loyalty_points_reserved').default(0).notNull(),
    loyaltyDiscountPaise: integer('loyalty_discount_paise').default(0).notNull(),
    baseCostPaise: integer('base_cost_paise'),
    markupPercent: numeric('markup_percent'),
    taxPercent: numeric('tax_percent'),
    discountPaise: integer('discount_paise').default(0).notNull(),
    finalPricePaise: integer('final_price_paise'),
    vendorPayoutPaise: integer('vendor_payout_paise'),
    agencyMarginPaise: integer('agency_margin_paise'),
    paymentStatus: enquiryPaymentStatusEnum('payment_status').default('unpaid').notNull(),
    amountPaidPaise: integer('amount_paid_paise').default(0).notNull(),
    vendorCollectionAllowed: boolean('vendor_collection_allowed').default(false).notNull(),
    hotelCategory: text('hotel_category'),
    mealPlan: text('meal_plan'),
    pickupPoint: text('pickup_point'),
    inclusionsSnapshot: text('inclusions_snapshot').array(),
    assignedVendorId: uuid('assigned_vendor_id'),
    vendorLeadStatus: enquiryVendorLeadStatusEnum('vendor_lead_status')
      .default('unassigned')
      .notNull(),
    vendorRespondedAt: timestamp('vendor_responded_at', { withTimezone: true, mode: 'date' }),
    vendorResponseNote: text('vendor_response_note'),
    vendorAssignedAt: timestamp('vendor_assigned_at', { withTimezone: true, mode: 'date' }),
    tripStartedAt: timestamp('trip_started_at', { withTimezone: true, mode: 'date' }),
    vendorCoordinatorName: text('vendor_coordinator_name'),
    vendorCoordinatorPhone: text('vendor_coordinator_phone'),
    adminNotes: text('admin_notes'),
    cancelReason: text('cancel_reason'),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true, mode: 'date' }),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true, mode: 'date' }),
    ipHash: text('ip_hash'),
    ...softDelete(),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex('enquiries_reference_idx').on(table.reference),
    index('enquiries_status_idx').on(table.status),
    index('enquiries_source_idx').on(table.source),
    index('enquiries_customer_user_id_idx').on(table.customerUserId),
    index('enquiries_package_id_idx').on(table.packageId),
    index('enquiries_destination_id_idx').on(table.destinationId),
    index('enquiries_created_at_idx').on(table.createdAt),
    index('enquiries_deleted_at_idx').on(table.deletedAt),
    index('enquiries_assigned_vendor_id_idx').on(table.assignedVendorId),
    check(
      'enquiries_traveller_split_check',
      sql`${table.adults} IS NULL OR ${table.children} IS NULL OR ${table.adults} + ${table.children} + COALESCE(${table.infants}, 0) + COALESCE(${table.seniors}, 0) = ${table.travellers}`,
    ),
    check('enquiries_adults_check', sql`${table.adults} IS NULL OR ${table.adults} >= 0`),
    check('enquiries_children_check', sql`${table.children} IS NULL OR ${table.children} >= 0`),
    check('enquiries_infants_check', sql`${table.infants} IS NULL OR ${table.infants} >= 0`),
    check('enquiries_seniors_check', sql`${table.seniors} IS NULL OR ${table.seniors} >= 0`),
    check('enquiries_budget_paise_check', sql`${table.budgetPaise} IS NULL OR ${table.budgetPaise} >= 0`),
  ],
)

export const enquiryStatusHistory = pgTable(
  'enquiry_status_history',
  {
    id: idColumn(),
    enquiryId: uuid('enquiry_id')
      .notNull()
      .references(() => enquiries.id, { onDelete: 'cascade' }),
    fromStatus: enquiryStatusEnum('from_status'),
    toStatus: enquiryStatusEnum('to_status').notNull(),
    actorType: enquiryActorTypeEnum('actor_type').default('system').notNull(),
    actorUserId: text('actor_user_id'),
    note: text('note'),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index('enquiry_status_history_enquiry_id_idx').on(table.enquiryId, table.createdAt),
  ],
)

export const enquiryVendorOffers = pgTable(
  'enquiry_vendor_offers',
  {
    id: idColumn(),
    enquiryId: uuid('enquiry_id')
      .notNull()
      .references(() => enquiries.id, { onDelete: 'cascade' }),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    status: enquiryVendorOfferStatusEnum('status').default('open').notNull(),
    note: text('note'),
    sentAt: timestamp('sent_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    respondedAt: timestamp('responded_at', { withTimezone: true, mode: 'date' }),
    assignedByAdmin: boolean('assigned_by_admin').default(false).notNull(),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex('enquiry_vendor_offers_enquiry_vendor_idx').on(table.enquiryId, table.vendorId),
    index('enquiry_vendor_offers_vendor_status_idx').on(table.vendorId, table.status),
  ],
)

export const enquiryNoteAuthorRoleEnum = pgEnum('enquiry_note_author_role', [
  'operations',
  'vendor',
])

export const enquiryNotes = pgTable(
  'enquiry_notes',
  {
    id: idColumn(),
    enquiryId: uuid('enquiry_id')
      .notNull()
      .references(() => enquiries.id, { onDelete: 'cascade' }),
    authorUserId: uuid('author_user_id').references(() => users.id, { onDelete: 'set null' }),
    authorRole: enquiryNoteAuthorRoleEnum('author_role').notNull(),
    authorName: text('author_name').notNull(),
    vendorId: uuid('vendor_id'),
    body: text('body').notNull(),
    visibleToVendor: boolean('visible_to_vendor').default(true).notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index('enquiry_notes_enquiry_id_created_at_idx').on(table.enquiryId, table.createdAt),
    check('enquiry_notes_body_length_check', sql`char_length(${table.body}) BETWEEN 1 AND 2000`),
  ],
)

export type Enquiry = typeof enquiries.$inferSelect
export type InsertEnquiry = typeof enquiries.$inferInsert
export type EnquiryStatus = (typeof enquiryStatusEnum.enumValues)[number]
export type EnquirySource = (typeof enquirySourceEnum.enumValues)[number]
export type EnquiryPaymentStatus = (typeof enquiryPaymentStatusEnum.enumValues)[number]
export type EnquiryVendorLeadStatus = (typeof enquiryVendorLeadStatusEnum.enumValues)[number]
export type EnquiryActorType = (typeof enquiryActorTypeEnum.enumValues)[number]
export type EnquiryVendorOfferStatus = (typeof enquiryVendorOfferStatusEnum.enumValues)[number]
export type EnquiryVendorOffer = typeof enquiryVendorOffers.$inferSelect
export type InsertEnquiryVendorOffer = typeof enquiryVendorOffers.$inferInsert

export type EnquiryNoteAuthorRole = (typeof enquiryNoteAuthorRoleEnum.enumValues)[number]
export type EnquiryNote = typeof enquiryNotes.$inferSelect
export type InsertEnquiryNote = typeof enquiryNotes.$inferInsert

export type EnquiryStatusHistoryItem = typeof enquiryStatusHistory.$inferSelect
export type InsertEnquiryStatusHistoryItem = typeof enquiryStatusHistory.$inferInsert
