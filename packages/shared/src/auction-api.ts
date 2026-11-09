import { z } from 'zod';
import {
  AUCTION_STATUSES,
  LISTING_CATEGORIES,
  LISTING_CONDITIONS,
  listingPhotoSchema,
} from './auctions.js';

const objectIdSchema = z.string().regex(/^[\da-f]{24}$/i);

export const auctionListFiltersSchema = z
  .object({
    category: z.enum(LISTING_CATEGORIES).optional(),
    status: z.enum(AUCTION_STATUSES).optional(),
    q: z.string().trim().min(1).max(100).optional(),
    minPricePaise: z.number().int().safe().nonnegative().optional(),
    maxPricePaise: z.number().int().safe().nonnegative().optional(),
    sort: z.enum(['endingSoon', 'newest', 'priceLow', 'priceHigh']).optional(),
    cursor: z.string().max(512).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict()
  .refine(
    (filters) =>
      filters.minPricePaise === undefined ||
      filters.maxPricePaise === undefined ||
      filters.minPricePaise <= filters.maxPricePaise,
    'Minimum price must not exceed maximum price',
  );
export type AuctionListFilters = z.infer<typeof auctionListFiltersSchema>;

export const createAuctionInputSchema = z
  .object({
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().min(5).max(5_000),
    category: z.enum(LISTING_CATEGORIES),
    condition: z.enum(LISTING_CONDITIONS),
    photos: z.array(listingPhotoSchema).max(6),
    startPricePaise: z.number().int().safe().nonnegative(),
    minIncrementPaise: z.number().int().safe().min(1),
    reservePricePaise: z.number().int().safe().nonnegative().optional(),
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type CreateAuctionInput = z.infer<typeof createAuctionInputSchema>;

export const placeBidInputSchema = z
  .object({ amountPaise: z.number().int().safe().nonnegative() })
  .strict();
export type PlaceBidInput = z.infer<typeof placeBidInputSchema>;

export const placeBidFailureCodeSchema = z.enum([
  'OUTBID',
  'TOO_LOW',
  'ENDED',
  'NOT_ACTIVE',
  'NOT_FOUND',
  'SELF_BID',
  'WRONG_COLLEGE',
  'IDEMPOTENCY_CONFLICT',
]);

export const placeBidFailureSchema = z
  .object({
    ok: z.literal(false),
    code: placeBidFailureCodeSchema,
    currentPricePaise: z.number().int().nonnegative(),
    version: z.number().int().nonnegative(),
  })
  .strict();
export type PlaceBidFailure = z.infer<typeof placeBidFailureSchema>;

const bidAuctionSnapshotSchema = z
  .object({
    _id: objectIdSchema,
    collegeId: objectIdSchema,
    sellerId: objectIdSchema,
    listingId: objectIdSchema,
    status: z.enum(AUCTION_STATUSES),
    startPricePaise: z.number().int().nonnegative(),
    currentPricePaise: z.number().int().nonnegative(),
    minIncrementPaise: z.number().int().positive(),
    reservePricePaise: z.number().int().nonnegative().optional(),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
    version: z.number().int().nonnegative(),
    currentBidId: objectIdSchema.nullable(),
    winnerBidId: objectIdSchema.nullable(),
    extensionCount: z.number().int().nonnegative(),
  })
  .strict();

const bidReceiptSchema = z
  .object({
    _id: objectIdSchema,
    auctionId: objectIdSchema,
    collegeId: objectIdSchema,
    bidderId: objectIdSchema,
    amountPaise: z.number().int().nonnegative(),
    idemKey: z.string(),
    createdAt: z.string().datetime(),
  })
  .strict();

export const placeBidSuccessSchema = z
  .object({
    ok: z.literal(true),
    auction: bidAuctionSnapshotSchema,
    bid: bidReceiptSchema,
  })
  .strict();

export const placeBidResultSchema = z.discriminatedUnion('ok', [
  placeBidSuccessSchema,
  placeBidFailureSchema,
]);
export type PlaceBidResult = z.infer<typeof placeBidResultSchema>;

export const handoverInputSchema = z
  .object({ code: z.string().regex(/^\d{6}$/) })
  .strict();
export type HandoverInput = z.infer<typeof handoverInputSchema>;

export const cloudinaryUploadResultSchema = z
  .object({
    secure_url: z.string().url(),
    public_id: z.string().min(1),
  })
  .passthrough();
export type CloudinaryUploadResult = z.infer<
  typeof cloudinaryUploadResultSchema
>;
