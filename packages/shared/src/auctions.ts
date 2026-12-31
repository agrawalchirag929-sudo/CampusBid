import { z } from 'zod';

export const LISTING_CATEGORIES = [
  'textbooks',
  'electronics',
  'lab-equipment',
  'calculators',
  'cycles',
  'other',
] as const;
export type ListingCategory = (typeof LISTING_CATEGORIES)[number];

export const LISTING_CONDITIONS = [
  'new',
  'like-new',
  'good',
  'fair',
  'poor',
] as const;
export type ListingCondition = (typeof LISTING_CONDITIONS)[number];

export const AUCTION_STATUSES = [
  'draft',
  'scheduled',
  'active',
  'ended',
  'paid',
  'unsold',
  'cancelled',
] as const;
export type AuctionStatus = (typeof AUCTION_STATUSES)[number];

export const listingPhotoSchema = z
  .object({
    url: z.string().url().max(2_048),
    publicId: z.string().trim().min(1).max(255),
  })
  .strict();
export type ListingPhoto = z.infer<typeof listingPhotoSchema>;

export const publicListingSchema = z
  .object({
    title: z.string(),
    description: z.string(),
    category: z.enum(LISTING_CATEGORIES),
    condition: z.enum(LISTING_CONDITIONS),
    photos: z.array(listingPhotoSchema).max(6),
    createdAt: z.string().datetime(),
  })
  .strict();
export type PublicListing = z.infer<typeof publicListingSchema>;

export const auctionListItemSchema = z
  .object({
    id: z.string(),
    status: z.enum(AUCTION_STATUSES),
    startPricePaise: z.number().int().nonnegative(),
    currentPricePaise: z.number().int().nonnegative(),
    minIncrementPaise: z.number().int().positive(),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
    version: z.number().int().nonnegative(),
    listing: publicListingSchema,
  })
  .strict();
export type AuctionListItem = z.infer<typeof auctionListItemSchema>;

export const auctionPageSchema = z
  .object({
    items: z.array(auctionListItemSchema),
    pageInfo: z
      .object({ nextCursor: z.string().nullable(), hasMore: z.boolean() })
      .strict(),
  })
  .strict();
export type AuctionPage = z.infer<typeof auctionPageSchema>;

export const auctionDetailSchema = z
  .object({
    id: z.string(),
    status: z.enum(AUCTION_STATUSES),
    startPricePaise: z.number().int().nonnegative(),
    currentPricePaise: z.number().int().nonnegative(),
    minIncrementPaise: z.number().int().positive(),
    reservePricePaise: z.number().int().nonnegative().optional(),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
    version: z.number().int().nonnegative(),
    serverTime: z.string().datetime(),
    sellerName: z.string(),
    listing: publicListingSchema,
    bids: z
      .array(
        z
          .object({
            amountPaise: z.number().int().nonnegative(),
            createdAt: z.string().datetime(),
            bidderLabel: z.string(),
          })
          .strict(),
      )
      .max(20),
  })
  .strict();
export type AuctionDetail = z.infer<typeof auctionDetailSchema>;

export const myAuctionSchema = auctionListItemSchema;
export type MyAuction = z.infer<typeof myAuctionSchema>;
export const myAuctionsResponseSchema = z.array(myAuctionSchema);
export type MyAuctionsResponse = z.infer<typeof myAuctionsResponseSchema>;

export const myBidSchema = z
  .object({
    amountPaise: z.number().int().nonnegative(),
    createdAt: z.string().datetime(),
    handoverCode: z
      .string()
      .regex(/^\d{6}$/)
      .optional(),
    auction: z
      .object({
        id: z.string(),
        status: z.enum(AUCTION_STATUSES),
        currentPricePaise: z.number().int().nonnegative(),
        endsAt: z.string().datetime(),
        listing: publicListingSchema,
      })
      .strict(),
  })
  .strict();
export type MyBid = z.infer<typeof myBidSchema>;
export const myBidsResponseSchema = z.array(myBidSchema);
export type MyBidsResponse = z.infer<typeof myBidsResponseSchema>;

export const auctionHandoverResponseSchema = z
  .object({
    id: z.string(),
    status: z.literal('paid'),
    version: z.number().int().nonnegative(),
  })
  .strict();
export type AuctionHandoverResponse = z.infer<
  typeof auctionHandoverResponseSchema
>;

export const signedUploadParamsSchema = z
  .object({
    cloudName: z.string(),
    apiKey: z.string(),
    timestamp: z.number().int(),
    folder: z.string(),
    allowedFormats: z.string(),
    maxFileSize: z.number().int().positive(),
    signature: z.string(),
  })
  .strict();
export type SignedUploadParams = z.infer<typeof signedUploadParamsSchema>;

export const createAuctionResponseSchema = z
  .object({
    id: z.string(),
    status: z.enum(AUCTION_STATUSES),
    listing: publicListingSchema,
    startPricePaise: z.number().int().nonnegative(),
    currentPricePaise: z.number().int().nonnegative(),
    minIncrementPaise: z.number().int().positive(),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
    version: z.number().int().nonnegative(),
  })
  .strict();
export type CreateAuctionResponse = z.infer<typeof createAuctionResponseSchema>;

export const cancelAuctionResponseSchema = z
  .object({
    id: z.string(),
    status: z.literal('cancelled'),
    version: z.number().int().nonnegative(),
  })
  .strict();
export type CancelAuctionResponse = z.infer<typeof cancelAuctionResponseSchema>;

export const apiErrorResponseSchema = z.object({ error: z.string() }).strict();
export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;

export const ratingInputSchema = z
  .object({ score: z.number().int().min(1).max(5) })
  .strict();
export const ratingResultSchema = z
  .object({
    given: ratingInputSchema.shape.score.nullable(),
    received: ratingInputSchema.shape.score.nullable(),
  })
  .strict();

const messageId = z.string().uuid();
export const chatActionSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('send'),
      id: messageId,
      text: z.string().trim().min(1).max(500),
    })
    .strict(),
  z
    .object({
      action: z.literal('read'),
      ids: z.array(messageId).min(1).max(200),
    })
    .strict(),
  z.object({ action: z.literal('report'), id: messageId }).strict(),
]);
export type ChatAction = z.infer<typeof chatActionSchema>;
export const threadSchema = z.array(
  z
    .object({
      id: messageId,
      text: z.string(),
      mine: z.boolean(),
      sentAt: z.string().datetime(),
      reported: z.boolean(),
      unread: z.boolean(),
    })
    .strict(),
);
export const unreadSchema = z.array(z.string());

export const sellerProfileSchema = z
  .object({
    name: z.string(),
    verified: z.boolean(),
    joined: z.string().datetime(),
    sales: z.number().int().nonnegative(),
  })
  .strict();
export const reportsSchema = z.array(
  z
    .object({
      auction: z.string(),
      id: z.string().uuid(),
      text: z.string(),
      sentAt: z.string().datetime(),
      sender: z.string(),
      name: z.string(),
      suspended: z.boolean(),
      protectedAccount: z.boolean(),
    })
    .strict(),
);
export const resolveReportSchema = z
  .object({
    auction: z.string().regex(/^[a-f0-9]{24}$/),
    id: z.string().uuid(),
  })
  .strict();
