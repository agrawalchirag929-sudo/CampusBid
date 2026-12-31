import {
  Types,
  type Connection,
  type QueryFilter,
  type PipelineStage,
} from 'mongoose';
import type {
  AuctionEngine,
  AuctionFields,
  AuctionSnapshot,
  BidFields,
  AuctionStatus,
} from '@campusbid/auction-engine';
import { assertAuctionTransition } from '@campusbid/auction-engine';
import type {
  ChatAction,
  AuctionDetail,
  AuctionHandoverResponse,
  AuctionListItem,
  AuctionPage,
  CreateAuctionResponse,
  ListingPhoto,
  MyAuction,
  MyBid,
  PublicListing,
} from '@campusbid/shared';
import type { AuthContext } from '@campusbid/shared';
import {
  AuthorizationError,
  assertRole,
} from '../../middleware/require-role.js';
import type { AppConfig } from '../../config.js';
import {
  collegeScopedFilter,
  ScopedResourceNotFoundError,
} from '../colleges/scope.js';
import { assertOwner } from '../users/ownership.js';
import { createUserModel, type UserFields } from '../users/model.js';
import {
  createListingModel,
  type ListingFields,
  type ListingPhoto as StoredListingPhoto,
} from '../listings/model.js';
import { AuctionRequestError, InvalidAuctionCursorError } from './errors.js';
import type {
  AuctionListQuery,
  CreateAuctionInput,
  PatchAuctionInput,
} from './schemas.js';
import { createHandoverSecretModel } from './handover-secret.js';
import { decryptHandoverCode, hashHandoverCode } from './handover-code.js';

const MIN_AUCTION_DURATION_MS = 10 * 60 * 1_000;
const MAX_AUCTION_DURATION_MS = 14 * 24 * 60 * 60 * 1_000;
const DEFAULT_LIST_STATUSES = ['active', 'scheduled'] as const;

type CursorSort = AuctionListQuery['sort'];
interface CursorPayload {
  sort: CursorSort;
  value: string | number;
  id: string;
}
interface AuctionListRow extends AuctionFields {
  _id: Types.ObjectId;
  listing: ListingFields & { _id: Types.ObjectId };
}
interface FirstBidderRow {
  _id: Types.ObjectId;
  firstBidAt: Date;
}

function toPublicListing(
  listing: ListingFields & { _id: Types.ObjectId },
): PublicListing {
  return {
    title: listing.title,
    description: listing.description,
    category: listing.category,
    condition: listing.condition,
    photos: listing.photos.map((photo) => ({
      url: photo.url,
      publicId: photo.publicId,
    })),
    createdAt: listing.createdAt.toISOString(),
  };
}

function toAuctionListItem(
  auction: AuctionFields & { _id: Types.ObjectId },
  listing: ListingFields & { _id: Types.ObjectId },
): AuctionListItem {
  return {
    id: auction._id.toString(),
    status: auction.status,
    startPricePaise: auction.startPricePaise,
    currentPricePaise: auction.currentPricePaise,
    minIncrementPaise: auction.minIncrementPaise,
    startsAt: auction.startsAt.toISOString(),
    endsAt: auction.endsAt.toISOString(),
    version: auction.version,
    listing: toPublicListing(listing),
  };
}

function toCreateAuctionResponse(
  auction: AuctionFields & { _id: Types.ObjectId },
  listing: ListingFields & { _id: Types.ObjectId },
): CreateAuctionResponse {
  return {
    ...toAuctionListItem(auction, listing),
  };
}

function validateAuctionDates(startsAt: Date, endsAt: Date, now: Date): void {
  if (startsAt.getTime() < now.getTime()) {
    throw new AuctionRequestError(
      400,
      'Auction start time must be in the future',
    );
  }
  const duration = endsAt.getTime() - startsAt.getTime();
  if (
    duration < MIN_AUCTION_DURATION_MS ||
    duration > MAX_AUCTION_DURATION_MS
  ) {
    throw new AuctionRequestError(
      400,
      'Auction duration must be between 10 minutes and 14 days',
    );
  }
}

function validatePhotos(
  photos: readonly ListingPhoto[],
  auth: AuthContext,
  config: AppConfig,
): void {
  if (photos.length === 0) return;
  const cloudName = config.CLOUDINARY_CLOUD_NAME;
  if (
    !cloudName ||
    !config.CLOUDINARY_API_KEY ||
    !config.CLOUDINARY_API_SECRET
  ) {
    throw new AuctionRequestError(503, 'Photo uploads are not configured');
  }
  const fixedFolder = 'campusbid/' + auth.collegeId + '/';
  for (const photo of photos) {
    let parsed: URL;
    try {
      parsed = new URL(photo.url);
    } catch {
      throw new AuctionRequestError(400, 'Photo URL is invalid');
    }
    const uploadPrefix = '/' + cloudName + '/image/upload/';
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== 'res.cloudinary.com' ||
      !parsed.pathname.startsWith(uploadPrefix) ||
      !photo.publicId.startsWith(fixedFolder)
    ) {
      throw new AuctionRequestError(
        400,
        'Photos must be uploaded to this college’s Cloudinary folder',
      );
    }
    const pathAfterUpload = decodeURIComponent(
      parsed.pathname.slice(uploadPrefix.length),
    ).replace(/^v\d+\//, '');
    if (
      !pathAfterUpload.startsWith(fixedFolder) ||
      (pathAfterUpload !== photo.publicId &&
        !pathAfterUpload.startsWith(photo.publicId + '.'))
    ) {
      throw new AuctionRequestError(
        400,
        'Photo URL and public ID must refer to the same college upload',
      );
    }
  }
}

function encodeCursor(
  sort: CursorSort,
  value: string | number,
  id: string,
): string {
  return Buffer.from(JSON.stringify({ sort, value, id }), 'utf8').toString(
    'base64url',
  );
}

function decodeCursor(
  raw: string | undefined,
  expectedSort: CursorSort,
): { value: Date | number; id: Types.ObjectId } | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(
      Buffer.from(raw, 'base64url').toString('utf8'),
    ) as Partial<CursorPayload> | null;
    if (
      !parsed ||
      parsed.sort !== expectedSort ||
      typeof parsed.id !== 'string' ||
      !/^[\da-f]{24}$/i.test(parsed.id)
    ) {
      throw new InvalidAuctionCursorError();
    }
    if (expectedSort === 'endingSoon' || expectedSort === 'newest') {
      if (typeof parsed.value !== 'string')
        throw new InvalidAuctionCursorError();
      const date = new Date(parsed.value);
      if (Number.isNaN(date.getTime())) throw new InvalidAuctionCursorError();
      return { value: date, id: new Types.ObjectId(parsed.id) };
    }
    if (
      typeof parsed.value !== 'number' ||
      !Number.isSafeInteger(parsed.value) ||
      parsed.value < 0
    ) {
      throw new InvalidAuctionCursorError();
    }
    return { value: parsed.value, id: new Types.ObjectId(parsed.id) };
  } catch (error) {
    if (error instanceof InvalidAuctionCursorError) throw error;
    throw new InvalidAuctionCursorError();
  }
}

function cursorSortField(sort: CursorSort): string {
  if (sort === 'endingSoon') return 'endsAt';
  if (sort === 'newest') return 'listing.createdAt';
  return 'currentPricePaise';
}

function cursorValueFromRow(
  sort: CursorSort,
  row: AuctionListRow,
): string | number {
  if (sort === 'endingSoon') return row.endsAt.toISOString();
  if (sort === 'newest') return row.listing.createdAt.toISOString();
  return row.currentPricePaise;
}

function dateFromInput(value: string | Date): Date {
  return value instanceof Date ? value : new Date(value);
}

export class AuctionsService {
  private readonly Listing;
  private readonly User;
  private readonly Auction;
  private readonly Bid;
  private readonly HandoverSecret;

  constructor(
    private readonly connection: Connection,
    private readonly engine: AuctionEngine,
    private readonly config: AppConfig,
    private readonly clock: () => Date = () => new Date(),
  ) {
    this.Listing = createListingModel(connection);
    this.User = createUserModel(connection);
    this.Auction = engine.models.Auction;
    this.Bid = engine.models.Bid;
    this.HandoverSecret = createHandoverSecretModel(connection);
  }

  async create(
    auth: AuthContext,
    input: CreateAuctionInput,
  ): Promise<CreateAuctionResponse> {
    assertRole(auth.roles, 'SELLER');
    const startsAt = dateFromInput(input.startsAt);
    const endsAt = dateFromInput(input.endsAt);
    validateAuctionDates(startsAt, endsAt, this.clock());
    validatePhotos(input.photos, auth, this.config);

    const session = await this.connection.startSession();
    let result: CreateAuctionResponse | undefined;
    try {
      await session.withTransaction(async () => {
        const [listing] = await this.Listing.create(
          [
            {
              collegeId: new Types.ObjectId(auth.collegeId),
              sellerId: new Types.ObjectId(auth.userId),
              title: input.title,
              description: input.description,
              category: input.category,
              condition: input.condition,
              photos: input.photos,
            } satisfies Omit<ListingFields, 'createdAt'>,
          ],
          { session },
        );
        if (!listing)
          throw new Error('Listing creation did not return a document');
        const [auction] = await this.Auction.create(
          [
            {
              collegeId: new Types.ObjectId(auth.collegeId),
              sellerId: new Types.ObjectId(auth.userId),
              listingId: listing._id,
              status: 'scheduled',
              startPricePaise: input.startPricePaise,
              currentPricePaise: input.startPricePaise,
              minIncrementPaise: input.minIncrementPaise,
              ...(input.reservePricePaise === undefined
                ? {}
                : { reservePricePaise: input.reservePricePaise }),
              startsAt,
              endsAt,
              version: 0,
              currentBidId: null,
              winnerBidId: null,
              extensionCount: 0,
            } satisfies AuctionFields,
          ],
          { session },
        );
        if (!auction)
          throw new Error('Auction creation did not return a document');
        result = toCreateAuctionResponse(auction, listing);
      });
    } finally {
      await session.endSession();
    }
    if (!result) throw new Error('Auction transaction returned no result');
    return result;
  }

  async list(auth: AuthContext, query: AuctionListQuery): Promise<AuctionPage> {
    const cursor = decodeCursor(query.cursor, query.sort);
    const statuses = query.status ? [query.status] : [...DEFAULT_LIST_STATUSES];
    const match: QueryFilter<AuctionFields> =
      collegeScopedFilter<AuctionFields>(auth, { status: { $in: statuses } });
    const priceRange: Record<string, number> = {};
    if (query.minPricePaise !== undefined)
      priceRange.$gte = query.minPricePaise;
    if (query.maxPricePaise !== undefined)
      priceRange.$lte = query.maxPricePaise;
    if (Object.keys(priceRange).length > 0)
      match.currentPricePaise = priceRange;

    if (query.q) {
      const listingFilter: QueryFilter<ListingFields> =
        collegeScopedFilter<ListingFields>(auth, {
          $text: { $search: query.q },
        });
      if (query.category) listingFilter.category = query.category;
      const matches = await this.Listing.find(listingFilter)
        .select({ _id: 1 })
        .lean()
        .exec();
      if (matches.length === 0) {
        return { items: [], pageInfo: { nextCursor: null, hasMore: false } };
      }
      match.listingId = { $in: matches.map((listing) => listing._id) };
    }

    const field = cursorSortField(query.sort);
    const direction =
      query.sort === 'newest' || query.sort === 'priceHigh' ? -1 : 1;
    const pipeline: PipelineStage[] = [
      { $match: match as PipelineStage.Match['$match'] },
      {
        $lookup: {
          from: this.Listing.collection.name,
          let: { listingId: '$listingId', auctionCollegeId: '$collegeId' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$_id', '$$listingId'] },
                    { $eq: ['$collegeId', '$$auctionCollegeId'] },
                  ],
                },
              },
            },
          ],
          as: 'listing',
        },
      },
      { $unwind: '$listing' },
    ];
    if (query.category)
      pipeline.push({ $match: { 'listing.category': query.category } });
    if (cursor) {
      const cursorValue = cursor.value;
      const comparison = direction === 1 ? '$gt' : '$lt';
      pipeline.push({
        $match: {
          $or: [
            { [field]: { [comparison]: cursorValue } },
            { [field]: cursorValue, _id: { [comparison]: cursor.id } },
          ],
        },
      });
    }
    pipeline.push(
      { $sort: { [field]: direction, _id: direction } },
      { $limit: query.limit + 1 },
    );

    const rows = await this.Auction.aggregate<AuctionListRow>(pipeline).exec();
    const hasMore = rows.length > query.limit;
    const pageRows = rows.slice(0, query.limit);
    const items = pageRows.map((row) => toAuctionListItem(row, row.listing));
    const last = pageRows.at(-1);
    const nextCursor =
      hasMore && last
        ? encodeCursor(
            query.sort,
            cursorValueFromRow(query.sort, last),
            last._id.toString(),
          )
        : null;
    return { items, pageInfo: { nextCursor, hasMore } };
  }

  async detail(auth: AuthContext, auctionId: string): Promise<AuctionDetail> {
    return this.loadDetail(auctionId, auth.collegeId, auth.userId);
  }

  async realtimeState(
    auctionId: string,
    collegeId: string,
  ): Promise<AuctionDetail> {
    return this.loadDetail(auctionId, collegeId);
  }

  private async loadDetail(
    auctionId: string,
    collegeId: string,
    viewerUserId?: string,
  ): Promise<AuctionDetail> {
    const scope = { collegeId };
    const auction = await this.Auction.findOne(
      collegeScopedFilter<AuctionFields>(scope, {
        _id: new Types.ObjectId(auctionId),
      }),
    )
      .lean()
      .exec();
    if (!auction) throw new ScopedResourceNotFoundError();

    const [listing, seller, bidders, latestBids] = await Promise.all([
      this.Listing.findOne(
        collegeScopedFilter<ListingFields>(scope, { _id: auction.listingId }),
      )
        .lean()
        .exec(),
      this.User.findOne(
        collegeScopedFilter<UserFields>(scope, { _id: auction.sellerId }),
      )
        .select({ name: 1 })
        .lean()
        .exec(),
      this.Bid.aggregate<FirstBidderRow>([
        { $match: { auctionId: auction._id, collegeId: auction.collegeId } },
        { $sort: { createdAt: 1, _id: 1 } },
        { $group: { _id: '$bidderId', firstBidAt: { $first: '$createdAt' } } },
        { $sort: { firstBidAt: 1, _id: 1 } },
      ]).exec(),
      this.Bid.find({ auctionId: auction._id, collegeId: auction.collegeId })
        .sort({ createdAt: -1, _id: -1 })
        .limit(20)
        .lean()
        .exec(),
    ]);
    if (!listing || !seller) throw new ScopedResourceNotFoundError();

    const bidderLabels = new Map<string, string>();
    bidders.forEach((bidder, index) => {
      bidderLabels.set(bidder._id.toString(), 'Bidder ' + String(index + 1));
    });
    const bids = latestBids.reverse().map((bid) => ({
      amountPaise: bid.amountPaise,
      createdAt: bid.createdAt.toISOString(),
      bidderLabel:
        viewerUserId !== undefined && bid.bidderId.toString() === viewerUserId
          ? 'You'
          : (bidderLabels.get(bid.bidderId.toString()) ?? 'Bidder'),
    }));

    return {
      id: auction._id.toString(),
      status: auction.status,
      startPricePaise: auction.startPricePaise,
      currentPricePaise: auction.currentPricePaise,
      minIncrementPaise: auction.minIncrementPaise,
      ...(auction.reservePricePaise === undefined
        ? {}
        : { reservePricePaise: auction.reservePricePaise }),
      startsAt: auction.startsAt.toISOString(),
      endsAt: auction.endsAt.toISOString(),
      version: auction.version,
      serverTime: this.clock().toISOString(),
      sellerName: seller.name,
      listing: toPublicListing(listing),
      bids,
    };
  }

  async ownAuctions(auth: AuthContext): Promise<MyAuction[]> {
    const auctions = await this.Auction.find(
      collegeScopedFilter<AuctionFields>(auth, {
        sellerId: new Types.ObjectId(auth.userId),
      }),
    )
      .sort({ startsAt: 1, _id: 1 })
      .lean()
      .exec();
    const listings = await this.Listing.find(
      collegeScopedFilter<ListingFields>(auth, {
        _id: { $in: auctions.map((auction) => auction.listingId) },
        sellerId: new Types.ObjectId(auth.userId),
      }),
    )
      .lean()
      .exec();
    const byId = new Map(
      listings.map((listing) => [listing._id.toString(), listing]),
    );
    return auctions.flatMap((auction) => {
      const listing = byId.get(auction.listingId.toString());
      return listing ? [toAuctionListItem(auction, listing)] : [];
    });
  }

  async ownBids(auth: AuthContext): Promise<MyBid[]> {
    const bids = await this.Bid.find(
      collegeScopedFilter<BidFields>(auth, {
        bidderId: new Types.ObjectId(auth.userId),
      }),
    )
      .sort({ createdAt: -1, _id: -1 })
      .lean()
      .exec();
    const auctions = await this.Auction.find(
      collegeScopedFilter<AuctionFields>(auth, {
        _id: { $in: bids.map((bid) => bid.auctionId) },
      }),
    )
      .lean()
      .exec();
    const auctionById = new Map(
      auctions.map((auction) => [auction._id.toString(), auction]),
    );
    const listings = await this.Listing.find(
      collegeScopedFilter<ListingFields>(auth, {
        _id: { $in: auctions.map((auction) => auction.listingId) },
      }),
    )
      .lean()
      .exec();
    const listingById = new Map(
      listings.map((listing) => [listing._id.toString(), listing]),
    );
    const winningBids = bids.filter((bid) => {
      const auction = auctionById.get(bid.auctionId.toString());
      return (
        auction?.status === 'ended' &&
        auction.winnerBidId?.toString() === bid._id.toString()
      );
    });
    const handoverSecrets = winningBids.length
      ? await this.HandoverSecret.find({
          collegeId: new Types.ObjectId(auth.collegeId),
          winnerId: new Types.ObjectId(auth.userId),
          winnerBidId: { $in: winningBids.map((bid) => bid._id) },
          consumedAt: null,
          encryptedCode: { $ne: null },
        })
          .select('+encryptedCode')
          .lean()
          .exec()
      : [];
    const handoverCodeByBidId = new Map(
      handoverSecrets.flatMap((secret) =>
        secret.encryptedCode
          ? [
              [
                secret.winnerBidId.toString(),
                decryptHandoverCode(
                  secret.encryptedCode,
                  this.config.MAIL_OUTBOX_KEY,
                ),
              ] as const,
            ]
          : [],
      ),
    );
    return bids.flatMap((bid) => {
      const auction = auctionById.get(bid.auctionId.toString());
      const listing = auction
        ? listingById.get(auction.listingId.toString())
        : undefined;
      if (!auction || !listing) return [];
      return [
        {
          ...(handoverCodeByBidId.has(bid._id.toString())
            ? { handoverCode: handoverCodeByBidId.get(bid._id.toString()) }
            : {}),
          amountPaise: bid.amountPaise,
          createdAt: bid.createdAt.toISOString(),
          auction: {
            id: auction._id.toString(),
            status: auction.status,
            currentPricePaise: auction.currentPricePaise,
            endsAt: auction.endsAt.toISOString(),
            listing: toPublicListing(listing),
          },
        },
      ];
    });
  }

  private async exchange(
    auth: AuthContext,
    auctionId: string,
    completed: boolean,
  ) {
    const auction = await this.Auction.findOne(
      collegeScopedFilter<AuctionFields>(auth, {
        _id: new Types.ObjectId(auctionId),
        ...(completed
          ? { status: 'paid' as const, handoverConfirmedAt: { $ne: null } }
          : { status: { $in: ['ended', 'paid'] } }),
      }),
    )
      .lean()
      .exec();
    if (!auction?.winnerBidId) throw new ScopedResourceNotFoundError();
    const winner = await this.Bid.findOne(
      collegeScopedFilter<BidFields>(auth, {
        _id: auction.winnerBidId,
        auctionId: auction._id,
      }),
    )
      .lean()
      .exec();
    if (!winner || winner.bidderId.equals(auction.sellerId))
      throw new ScopedResourceNotFoundError();
    const seller = auction.sellerId.toString() === auth.userId;
    if (!seller && winner.bidderId.toString() !== auth.userId)
      throw new ScopedResourceNotFoundError();
    assertRole(auth.roles, seller ? 'SELLER' : 'BUYER');
    const recipient = seller ? winner.bidderId : auction.sellerId;
    return { auction, recipient };
  }

  private threads() {
    return this.connection.collection<{
      _id: string;
      college: string;
      members: string[];
      messages: {
        id: string;
        sender: string;
        to: string;
        text: string;
        sentAt: Date;
        read: boolean;
        reported: boolean;
        reviewedAt?: Date;
        reviewedBy?: string;
      }[];
    }>('exchange_threads');
  }

  async sellerProfile(auth: AuthContext, id: string) {
    const auction = await this.Auction.findOne(
      collegeScopedFilter<AuctionFields>(auth, { _id: new Types.ObjectId(id) }),
    )
      .lean()
      .exec();
    if (!auction) throw new ScopedResourceNotFoundError();
    const [seller, sales] = await Promise.all([
      this.User.findOne(
        collegeScopedFilter<UserFields>(auth, { _id: auction.sellerId }),
      )
        .select('name createdAt emailVerifiedAt status')
        .lean()
        .exec(),
      this.Auction.countDocuments(
        collegeScopedFilter<AuctionFields>(auth, {
          sellerId: auction.sellerId,
          status: 'paid',
          handoverConfirmedAt: { $ne: null },
        }),
      ).exec(),
    ]);
    if (!seller) throw new ScopedResourceNotFoundError();
    return {
      name: seller.name,
      joined: seller.createdAt.toISOString(),
      verified: !!seller.emailVerifiedAt && seller.status === 'active',
      sales,
    };
  }

  async reports(auth: AuthContext) {
    assertRole(auth.roles, 'ADMIN');
    const flags = await this.threads()
      .aggregate<{
        auction: string;
        id: string;
        text: string;
        sentAt: Date;
        sender: string;
      }>([
        {
          $match: {
            college: auth.collegeId,
            messages: {
              $elemMatch: { reported: true, reviewedAt: { $exists: false } },
            },
          },
        },
        { $unwind: '$messages' },
        {
          $match: {
            'messages.reported': true,
            'messages.reviewedAt': { $exists: false },
          },
        },
        { $sort: { 'messages.sentAt': 1, _id: 1 } },
        { $limit: 50 },
        {
          $project: {
            _id: 0,
            auction: '$_id',
            id: '$messages.id',
            text: '$messages.text',
            sentAt: '$messages.sentAt',
            sender: '$messages.sender',
          },
        },
      ])
      .toArray();
    const people = await this.User.find(
      collegeScopedFilter<UserFields>(auth, {
        _id: { $in: flags.map((f) => new Types.ObjectId(f.sender)) },
      }),
    )
      .select('name status roles')
      .lean()
      .exec();
    const byId = new Map(people.map((u) => [u._id.toString(), u]));
    return flags.map((f) => {
      const user = byId.get(f.sender);
      return {
        ...f,
        name: user?.name ?? 'Unavailable account',
        suspended: user?.status === 'banned',
        protectedAccount: !user || user.roles.includes('ADMIN'),
      };
    });
  }

  async resolveReport(auth: AuthContext, auction: string, id: string) {
    assertRole(auth.roles, 'ADMIN');
    const result = await this.threads().updateOne(
      {
        _id: auction,
        college: auth.collegeId,
        messages: {
          $elemMatch: { id, reported: true, reviewedAt: { $exists: false } },
        },
      },
      {
        $set: {
          'messages.$.reviewedAt': new Date(),
          'messages.$.reviewedBy': auth.userId,
        },
      },
    );
    if (!result.matchedCount) throw new ScopedResourceNotFoundError();
    return { message: 'Report reviewed' };
  }

  async unread(auth: AuthContext) {
    const rows = await this.threads()
      .find(
        {
          college: auth.collegeId,
          members: auth.userId,
          messages: { $elemMatch: { to: auth.userId, read: false } },
        },
        { projection: { _id: 1 } },
      )
      .toArray();
    return rows.map((row) => row._id);
  }

  async chat(auth: AuthContext, auctionId: string, action?: ChatAction) {
    const { auction, recipient } = await this.exchange(auth, auctionId, false);
    const to = recipient.toString(),
      sender = auth.userId;
    const threads = this.threads();
    const scope = { _id: auction._id.toString(), college: auth.collegeId };
    if (action?.action === 'send') {
      await threads.updateOne(
        scope,
        { $setOnInsert: { members: [sender, to], messages: [] } },
        { upsert: true },
      );
      const result = await threads.updateOne(
        {
          ...scope,
          'messages.id': { $ne: action.id },
          'messages.199': { $exists: false },
        },
        {
          $push: {
            messages: {
              id: action.id,
              sender,
              to,
              text: action.text,
              sentAt: new Date(),
              read: false,
              reported: false,
            },
          },
        },
      );
      if (!result.modifiedCount) {
        const duplicate = await threads.findOne({
          ...scope,
          messages: {
            $elemMatch: { id: action.id, sender, text: action.text },
          },
        });
        if (!duplicate)
          throw new AuctionRequestError(
            409,
            'Message conflict or conversation full',
          );
      }
      this.connection.emit('exchange.changed', to);
      this.connection.emit('exchange.changed', sender);
    } else if (action?.action === 'read') {
      await threads.updateOne(
        scope,
        { $set: { 'messages.$[item].read': true } },
        {
          arrayFilters: [{ 'item.to': sender, 'item.id': { $in: action.ids } }],
        },
      );
    } else if (action?.action === 'report') {
      const result = await threads.updateOne(
        { ...scope, messages: { $elemMatch: { id: action.id, to: sender } } },
        { $set: { 'messages.$.reported': true } },
      );
      if (!result.matchedCount) throw new ScopedResourceNotFoundError();
    }
    const row = await threads.findOne(scope);
    return (row?.messages ?? []).map((m) => ({
      id: m.id,
      text: m.text,
      mine: m.sender === sender,
      sentAt: m.sentAt.toISOString(),
      reported: m.to === sender && m.reported,
      unread: m.to === sender && !m.read,
    }));
  }

  async rating(auth: AuthContext, auctionId: string, score?: number) {
    const { auction, recipient } = await this.exchange(auth, auctionId, true);
    const ratings = this.connection.collection<{
      _id: string;
      score: number;
      recipient: Types.ObjectId;
      createdAt: Date;
    }>('exchange_ratings');
    const key = (user: string) => auction._id.toString() + ':' + user;
    const _id = key(auth.userId);
    // MongoDB's unique _id makes the first submission final even on simultaneous requests.
    if (score !== undefined) {
      try {
        await ratings.insertOne({
          _id,
          recipient,
          score,
          createdAt: new Date(),
        });
      } catch (error) {
        if (!(
          error instanceof Error &&
          'code' in error &&
          error.code === 11000
        ))
          throw error;
      }
    }
    const given = await ratings.findOne({ _id });
    const received = given
      ? await ratings.findOne({ _id: key(recipient.toString()) })
      : null;
    return { given: given?.score ?? null, received: received?.score ?? null };
  }

  async confirmHandover(
    auth: AuthContext,
    auctionId: string,
    code: string,
  ): Promise<AuctionHandoverResponse> {
    assertRole(auth.roles, 'SELLER');
    assertAuctionTransition('ended', 'paid');
    const id = new Types.ObjectId(auctionId);
    const userId = new Types.ObjectId(auth.userId);
    const scopedFilter = collegeScopedFilter<AuctionFields>(auth, {
      _id: id,
      sellerId: userId,
    });
    const scopedAuction = await this.Auction.findOne(
      collegeScopedFilter<AuctionFields>(auth, { _id: id }),
    )
      .lean()
      .exec();
    if (!scopedAuction) throw new ScopedResourceNotFoundError();
    assertOwner(scopedAuction.sellerId.toString(), auth);
    if (scopedAuction.sellerId.toString() !== auth.userId) {
      throw new ScopedResourceNotFoundError();
    }
    const codeHash = hashHandoverCode(
      id.toString(),
      code,
      this.config.JWT_SECRET,
    );
    const now = this.clock();
    const session = await this.connection.startSession();
    let paidVersion: number | undefined;
    try {
      await session.withTransaction(async () => {
        paidVersion = undefined;
        const updated = await this.Auction.findOneAndUpdate(
          {
            ...scopedFilter,
            status: 'ended',
            winnerBidId: { $ne: null },
            handoverCodeHash: codeHash,
            $or: [
              { handoverAttempts: { $lt: 5 } },
              { handoverAttempts: { $exists: false } },
            ],
          },
          {
            $set: {
              status: 'paid' satisfies AuctionStatus,
              handoverConfirmedAt: now,
              handoverCodeHash: null,
            },
            $inc: { version: 1 },
          },
          { session, returnDocument: 'after', runValidators: true },
        )
          .lean()
          .exec();
        if (!updated?.winnerBidId) return;
        const secretUpdate = await this.HandoverSecret.updateOne(
          {
            auctionId: id,
            consumedAt: null,
          },
          { $set: { encryptedCode: null, consumedAt: now } },
          { session },
        ).exec();
        if (secretUpdate.matchedCount !== 1) {
          throw new Error('Handover secret missing for auction winner');
        }
        paidVersion = updated.version;
      });
    } finally {
      await session.endSession();
    }

    if (paidVersion !== undefined) {
      return { id: auctionId, status: 'paid', version: paidVersion };
    }

    const current = await this.Auction.findOne(scopedFilter)
      .select('+handoverCodeHash')
      .lean()
      .exec();
    if (!current) throw new ScopedResourceNotFoundError();
    if (current.status !== 'ended') {
      throw new AuctionRequestError(409, 'Auction is not awaiting handover');
    }
    if (!current.winnerBidId || !current.handoverCodeHash) {
      throw new AuctionRequestError(409, 'Handover code is not ready');
    }
    if ((current.handoverAttempts ?? 0) >= 5) {
      throw new AuctionRequestError(409, 'Handover attempt limit reached');
    }

    const failedAttempt = await this.Auction.findOneAndUpdate(
      {
        ...scopedFilter,
        status: 'ended',
        winnerBidId: { $ne: null },
        handoverCodeHash: { $exists: true, $nin: [null, codeHash] },
        $or: [
          { handoverAttempts: { $lt: 5 } },
          { handoverAttempts: { $exists: false } },
        ],
      },
      { $inc: { handoverAttempts: 1, version: 1 } },
      { returnDocument: 'after', runValidators: true },
    )
      .lean()
      .exec();
    if (failedAttempt) {
      throw new AuctionRequestError(400, 'Invalid handover code');
    }

    const latest = await this.Auction.findOne(scopedFilter)
      .select('+handoverCodeHash')
      .lean()
      .exec();
    if (!latest) throw new ScopedResourceNotFoundError();
    if (latest.status !== 'ended') {
      throw new AuctionRequestError(409, 'Auction is not awaiting handover');
    }
    if ((latest.handoverAttempts ?? 0) >= 5) {
      throw new AuctionRequestError(409, 'Handover attempt limit reached');
    }
    throw new AuctionRequestError(409, 'Handover state changed; retry');
  }

  async patch(
    auth: AuthContext,
    auctionId: string,
    input: PatchAuctionInput,
  ): Promise<CreateAuctionResponse> {
    assertRole(auth.roles, 'SELLER');
    const id = new Types.ObjectId(auctionId);
    const current = await this.Auction.findOne(
      collegeScopedFilter<AuctionFields>(auth, { _id: id }),
    )
      .lean()
      .exec();
    if (!current) throw new ScopedResourceNotFoundError();
    if (current.sellerId.toString() !== auth.userId) {
      throw new ScopedResourceNotFoundError();
    }
    const now = this.clock();
    if (
      current.currentBidId ||
      current.startsAt.getTime() <= now.getTime() ||
      (current.status !== 'draft' && current.status !== 'scheduled')
    ) {
      throw new AuctionRequestError(409, 'Auction can no longer be edited');
    }

    const startsAt = input.startsAt
      ? dateFromInput(input.startsAt)
      : current.startsAt;
    const endsAt = input.endsAt ? dateFromInput(input.endsAt) : current.endsAt;
    validateAuctionDates(startsAt, endsAt, now);
    const photos = input.photos ?? [];
    validatePhotos(photos, auth, this.config);

    const listingFields: Partial<ListingFields> = {};
    if (input.title !== undefined) listingFields.title = input.title;
    if (input.description !== undefined)
      listingFields.description = input.description;
    if (input.category !== undefined) listingFields.category = input.category;
    if (input.condition !== undefined)
      listingFields.condition = input.condition;
    if (input.photos !== undefined)
      listingFields.photos = input.photos as StoredListingPhoto[];

    const startPricePaise = input.startPricePaise ?? current.startPricePaise;
    const auctionFields: Partial<AuctionFields> = {
      startPricePaise,
      currentPricePaise: startPricePaise,
      startsAt,
      endsAt,
    };
    if (input.minIncrementPaise !== undefined) {
      auctionFields.minIncrementPaise = input.minIncrementPaise;
    }
    if (input.reservePricePaise !== undefined) {
      auctionFields.reservePricePaise = input.reservePricePaise;
    }

    const session = await this.connection.startSession();
    let result: CreateAuctionResponse | undefined;
    try {
      await session.withTransaction(async () => {
        const updatedAuction = await this.Auction.findOneAndUpdate(
          collegeScopedFilter<AuctionFields>(auth, {
            _id: id,
            sellerId: new Types.ObjectId(auth.userId),
            status: { $in: ['draft', 'scheduled'] },
            startsAt: { $gt: now },
            currentBidId: null,
          }),
          { $set: auctionFields, $inc: { version: 1 } },
          { session, returnDocument: 'after', runValidators: true },
        )
          .lean()
          .exec();
        if (!updatedAuction) {
          throw new AuctionRequestError(409, 'Auction can no longer be edited');
        }
        const updatedListing = await this.Listing.findOneAndUpdate(
          collegeScopedFilter<ListingFields>(auth, {
            _id: current.listingId,
            sellerId: new Types.ObjectId(auth.userId),
          }),
          { $set: listingFields },
          { session, returnDocument: 'after', runValidators: true },
        )
          .lean()
          .exec();
        if (!updatedListing) throw new ScopedResourceNotFoundError();
        result = toCreateAuctionResponse(updatedAuction, updatedListing);
      });
    } finally {
      await session.endSession();
    }
    if (!result)
      throw new Error('Auction update transaction returned no result');
    return result;
  }

  async cancel(auth: AuthContext, auctionId: string): Promise<AuctionSnapshot> {
    if (!auth.roles.includes('ADMIN') && !auth.roles.includes('SELLER')) {
      throw new AuthorizationError();
    }
    const auction = await this.Auction.findOne(
      collegeScopedFilter<AuctionFields>(auth, {
        _id: new Types.ObjectId(auctionId),
      }),
    )
      .lean()
      .exec();
    if (!auction) throw new ScopedResourceNotFoundError();
    assertOwner(auction.sellerId.toString(), auth);
    const result = await this.engine.cancelAuction({
      auctionId,
      collegeId: auth.collegeId,
    });
    if (!result.ok) {
      if (result.code === 'NOT_FOUND') throw new ScopedResourceNotFoundError();
      throw new AuctionRequestError(409, 'Auction cannot be cancelled');
    }
    return result.auction;
  }
}
