import {
  memberPageSchema,
  reportsSchema,
  sellerProfileSchema,
} from '@campusbid/shared';
import { threadSchema, unreadSchema, type ChatAction } from '@campusbid/shared';
import { ratingResultSchema } from '@campusbid/shared';
import {
  apiErrorResponseSchema,
  auctionDetailSchema,
  auctionHandoverResponseSchema,
  auctionListFiltersSchema,
  auctionPageSchema,
  authSessionResponseSchema,
  cloudinaryUploadResultSchema,
  createAuctionInputSchema,
  createAuctionResponseSchema,
  loginSchema,
  meResponseSchema,
  messageResponseSchema,
  myAuctionsResponseSchema,
  myBidsResponseSchema,
  handoverInputSchema,
  placeBidInputSchema,
  placeBidFailureSchema,
  placeBidResultSchema,
  resendVerificationSchema,
  signedUploadParamsSchema,
  signupSchema,
  verifyEmailSchema,
} from '@campusbid/shared';
import type {
  AuthSessionResponse,
  AuctionDetail,
  AuctionHandoverResponse,
  AuctionListFilters,
  AuctionPage,
  CreateAuctionInput,
  CreateAuctionResponse,
  ListingPhoto,
  HandoverInput,
  LoginInput,
  MeResponse,
  MessageResponse,
  MyAuction,
  MyBid,
  PlaceBidResult,
  PlaceBidInput,
  ResendVerificationInput,
  SignupInput,
  VerifyEmailInput,
} from '@campusbid/shared';

const API_BASE_URL = '/api';

type ResponseSchema<T> = {
  parse(input: unknown): T;
};

interface RequestOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
  headers?: HeadersInit;
  retryUnauthorized?: boolean;
}

export class ApiClientError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

let accessToken: string | null = null;
let refreshInFlight: Promise<string | null> | null = null;
let restoreInFlight: Promise<MeResponse | null> | null = null;

export function setAccessToken(token: string): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function clearAccessToken(): void {
  accessToken = null;
}

function isAuthPath(path: string): boolean {
  return path.startsWith('/auth/');
}

async function apiError(response: Response): Promise<ApiClientError> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    body = null;
  }
  const parsed = apiErrorResponseSchema.safeParse(body);
  return new ApiClientError(
    response.status,
    parsed.success ? parsed.data.error : 'The request could not be completed.',
    body,
  );
}

async function rawRequest(
  path: string,
  options: RequestOptions = {},
): Promise<Response> {
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (accessToken) {
    headers.set('Authorization', 'Bearer ' + accessToken);
  }
  const init: RequestInit = {
    method: options.method ?? 'GET',
    headers,
    credentials: 'include',
  };
  if (options.body !== undefined) init.body = JSON.stringify(options.body);
  return fetch(API_BASE_URL + path, init);
}

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;

  const current = (async () => {
    const response = await fetch(API_BASE_URL + '/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      clearAccessToken();
      if (response.status === 401) return null;
      throw await apiError(response);
    }
    const payload: unknown = await response.json();
    const session = authSessionResponseSchema.parse(payload);
    setAccessToken(session.accessToken);
    return session.accessToken;
  })();

  refreshInFlight = current.finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

async function requestJson<T>(
  path: string,
  schema: ResponseSchema<T>,
  options: RequestOptions = {},
): Promise<T> {
  let response = await rawRequest(path, options);
  if (
    response.status === 401 &&
    options.retryUnauthorized !== false &&
    !isAuthPath(path)
  ) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      response = await rawRequest(path, {
        ...options,
        retryUnauthorized: false,
      });
    }
  }
  if (!response.ok) throw await apiError(response);
  const payload: unknown = await response.json();
  return schema.parse(payload);
}

async function requestNoContent(
  path: string,
  options: RequestOptions = {},
): Promise<void> {
  const response = await rawRequest(path, options);
  if (!response.ok) throw await apiError(response);
}

export function signup(input: SignupInput): Promise<MessageResponse> {
  const parsed = signupSchema.parse(input);
  return requestJson('/auth/signup', messageResponseSchema, {
    method: 'POST',
    body: parsed,
    retryUnauthorized: false,
  });
}

export async function verifyEmail(input: VerifyEmailInput): Promise<void> {
  const parsed = verifyEmailSchema.parse(input);
  await requestNoContent('/auth/verify-email', {
    method: 'POST',
    body: parsed,
  });
}

export async function login(input: LoginInput): Promise<AuthSessionResponse> {
  const parsed = loginSchema.parse(input);
  const session = await requestJson('/auth/login', authSessionResponseSchema, {
    method: 'POST',
    body: parsed,
    retryUnauthorized: false,
  });
  setAccessToken(session.accessToken);
  return session;
}

export function resendVerification(
  input: ResendVerificationInput,
): Promise<MessageResponse> {
  const parsed = resendVerificationSchema.parse(input);
  return requestJson('/auth/resend-verification', messageResponseSchema, {
    method: 'POST',
    body: parsed,
    retryUnauthorized: false,
  });
}

export function getMe(): Promise<MeResponse> {
  return requestJson('/me', meResponseSchema);
}

export async function logout(): Promise<void> {
  try {
    await requestNoContent('/auth/logout', { method: 'POST' });
  } finally {
    clearAccessToken();
  }
}

export function restoreSession(): Promise<MeResponse | null> {
  if (restoreInFlight) return restoreInFlight;

  const current = (async () => {
    const token = await refreshAccessToken();
    if (!token) return null;
    try {
      return await getMe();
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) return null;
      throw error;
    }
  })();

  restoreInFlight = current.finally(() => {
    restoreInFlight = null;
  });
  return restoreInFlight;
}

function listPath(filters: AuctionListFilters): string {
  const parsed = auctionListFiltersSchema.parse(filters);
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(parsed)) {
    if (value !== undefined) query.set(key, String(value));
  }
  const search = query.toString();
  return '/auctions' + (search ? '?' + search : '');
}

export function listAuctions(
  filters: AuctionListFilters = {},
): Promise<AuctionPage> {
  return requestJson(listPath(filters), auctionPageSchema);
}

export function getAuction(auctionId: string): Promise<AuctionDetail> {
  return requestJson(
    '/auctions/' + encodeURIComponent(auctionId),
    auctionDetailSchema,
  );
}

export function createAuction(
  input: CreateAuctionInput,
): Promise<CreateAuctionResponse> {
  const parsed = createAuctionInputSchema.parse(input);
  return requestJson('/auctions', createAuctionResponseSchema, {
    method: 'POST',
    body: parsed,
  });
}

export function placeBid(
  auctionId: string,
  input: PlaceBidInput,
  idempotencyKey: string,
): Promise<PlaceBidResult> {
  const parsed = placeBidInputSchema.parse(input);
  return requestJson(
    '/auctions/' + encodeURIComponent(auctionId) + '/bids',
    placeBidResultSchema,
    {
      method: 'POST',
      body: parsed,
      headers: { 'Idempotency-Key': idempotencyKey },
    },
  );
}

export async function uploadListingPhoto(file: File): Promise<ListingPhoto> {
  const signed = await requestJson('/uploads/sign', signedUploadParamsSchema, {
    method: 'POST',
    body: {},
  });
  const form = new FormData();
  form.append('file', file);
  form.append('api_key', signed.apiKey);
  form.append('timestamp', String(signed.timestamp));
  form.append('folder', signed.folder);
  form.append('allowed_formats', signed.allowedFormats);
  form.append('max_file_size', String(signed.maxFileSize));
  form.append('signature', signed.signature);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(signed.cloudName)}/image/upload`,
    { method: 'POST', body: form },
  );
  if (!response.ok) {
    throw new ApiClientError(
      response.status,
      'Photo upload failed. Please try again.',
    );
  }
  const uploaded: unknown = await response.json();
  const result = cloudinaryUploadResultSchema.parse(uploaded);
  return { url: result.secure_url, publicId: result.public_id };
}

export function getMyAuctions(): Promise<MyAuction[]> {
  return requestJson('/me/auctions', myAuctionsResponseSchema);
}

export function getMyBids(): Promise<MyBid[]> {
  return requestJson('/me/bids', myBidsResponseSchema);
}

export function confirmHandover(
  auctionId: string,
  input: HandoverInput,
): Promise<AuctionHandoverResponse> {
  const parsed = handoverInputSchema.parse(input);
  return requestJson(
    '/auctions/' + encodeURIComponent(auctionId) + '/handover',
    auctionHandoverResponseSchema,
    { method: 'POST', body: parsed },
  );
}

export function bidErrorMessage(error: unknown): string {
  if (!(error instanceof ApiClientError)) {
    return 'We could not place your bid. Check your connection and try again.';
  }
  const failure = placeBidFailureSchema.safeParse(error.details);
  if (!failure.success) {
    return error.status === 404
      ? 'This auction is no longer available.'
      : error.message;
  }
  switch (failure.data.code) {
    case 'OUTBID':
      return 'Another bid came in first. Review the current price and try again.';
    case 'TOO_LOW':
      return 'Your bid is below the minimum next bid.';
    case 'ENDED':
      return 'This auction has ended.';
    case 'NOT_ACTIVE':
      return 'This auction is not accepting bids yet.';
    case 'NOT_FOUND':
    case 'WRONG_COLLEGE':
      return 'This auction is no longer available.';
    case 'SELF_BID':
      return 'You cannot bid on your own auction.';
    case 'IDEMPOTENCY_CONFLICT':
      return 'This bid request was already used for a different amount. Change the amount and submit again.';
    default:
      return 'We could not place your bid. Check the current auction and try again.';
  }
}

export function exchangeRating(id: string, score?: number) {
  return requestJson(
    '/auctions/' + encodeURIComponent(id) + '/rating',
    ratingResultSchema,
    score === undefined ? {} : { method: 'POST', body: { score } },
  );
}

export function chat(id: string, body?: ChatAction) {
  return requestJson(
    '/auctions/' + encodeURIComponent(id) + '/messages',
    threadSchema,
    body ? { method: 'POST', body } : {},
  );
}
export function unreadThreads() {
  return requestJson('/me/unread', unreadSchema);
}

export const sellerProfile = (id: string) =>
  requestJson(
    '/auctions/' + encodeURIComponent(id) + '/seller',
    sellerProfileSchema,
  );
export const reports = () =>
  requestJson('/auctions/moderation/reports', reportsSchema);
export const resolveReport = (auction: string, id: string) =>
  requestJson('/auctions/moderation/review', messageResponseSchema, {
    method: 'POST',
    body: { auction, id },
  });
export const members = (page: number) =>
  requestJson('/admin/users?page=' + page + '&pageSize=15', memberPageSchema);
export const changeStatus = (id: string, suspend: boolean) =>
  requestJson(
    '/admin/users/' + encodeURIComponent(id) + (suspend ? '/ban' : '/unban'),
    meResponseSchema,
    { method: 'POST', body: {} },
  );
