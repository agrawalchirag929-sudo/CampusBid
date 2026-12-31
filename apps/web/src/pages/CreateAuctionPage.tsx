import { myAuctionSchema } from '@campusbid/shared';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  LISTING_CATEGORIES,
  LISTING_CONDITIONS,
  createAuctionInputSchema,
  type CreateAuctionInput,
  type ListingCategory,
  type ListingCondition,
  type ListingPhoto,
} from '@campusbid/shared';
import { ApiClientError, createAuction, uploadListingPhoto } from '../lib/api';
import { formatDateTimeLocal, parseRupeesToPaise } from '../lib/money';

interface AuctionFormState {
  title: string;
  description: string;
  category: ListingCategory;
  condition: ListingCondition;
  photos: ListingPhoto[];
  startPriceRupees: string;
  minIncrementRupees: string;
  reservePriceRupees: string;
  startsAt: string;
  endsAt: string;
}

function createInitialForm(): AuctionFormState {
  const startsAt = new Date(Date.now() + 15 * 60_000);
  const endsAt = new Date(startsAt.getTime() + 60 * 60_000);
  return {
    title: '',
    description: '',
    category: 'textbooks',
    condition: 'good',
    photos: [],
    startPriceRupees: '',
    minIncrementRupees: '1.00',
    reservePriceRupees: '',
    startsAt: formatDateTimeLocal(startsAt),
    endsAt: formatDateTimeLocal(endsAt),
  };
}

function paiseField(value: string, label: string): number {
  const parsed = parseRupeesToPaise(value);
  if (parsed === null)
    throw new Error(`${label} must be a rupee amount with up to two decimals.`);
  return parsed;
}

export function CreateAuctionPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState<AuctionFormState>(() => {
    const initial = createInitialForm();
    const source = myAuctionSchema.safeParse(location.state?.template);
    if (!source.success) return initial;
    const { title, category, condition, description } = source.data.listing;
    return {
      ...initial,
      title,
      category,
      condition,
      description,
      startPriceRupees: (source.data.startPricePaise / 100).toFixed(2),
      minIncrementRupees: (source.data.minIncrementPaise / 100).toFixed(2),
    };
  });
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [uploadError, setUploadError] = useState('');
  const [requestError, setRequestError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const uploadPhotos = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    setUploadError('');
    if (form.photos.length + files.length > 6) {
      setUploadError('A listing can include up to six photos.');
      return;
    }
    const tooLarge = files.find((file) => file.size > 10 * 1024 * 1024);
    if (tooLarge) {
      setUploadError('Each photo must be 10 MB or smaller.');
      return;
    }
    setUploading(true);
    try {
      const uploaded: ListingPhoto[] = [];
      for (const file of files) uploaded.push(await uploadListingPhoto(file));
      setForm((current) => ({
        ...current,
        photos: [...current.photos, ...uploaded],
      }));
    } catch (error) {
      setUploadError(
        error instanceof ApiClientError
          ? error.message
          : 'We could not upload those photos. Try again.',
      );
    } finally {
      setUploading(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidationErrors([]);
    setRequestError('');
    let input: CreateAuctionInput;
    try {
      input = {
        title: form.title,
        description: form.description,
        category: form.category,
        condition: form.condition,
        photos: form.photos,
        startPricePaise: paiseField(form.startPriceRupees, 'Starting price'),
        minIncrementPaise: paiseField(
          form.minIncrementRupees,
          'Minimum increment',
        ),
        ...(form.reservePriceRupees.trim()
          ? {
              reservePricePaise: paiseField(
                form.reservePriceRupees,
                'Reserve price',
              ),
            }
          : {}),
        startsAt: new Date(form.startsAt).toISOString(),
        endsAt: new Date(form.endsAt).toISOString(),
      };
    } catch (error) {
      setValidationErrors([
        error instanceof Error ? error.message : 'Check the auction details.',
      ]);
      return;
    }
    const parsed = createAuctionInputSchema.safeParse(input);
    if (!parsed.success) {
      setValidationErrors(parsed.error.issues.map((issue) => issue.message));
      return;
    }
    setSaving(true);
    try {
      const created = await createAuction(parsed.data);
      navigate('/auctions/' + created.id);
    } catch (error) {
      setRequestError(
        error instanceof ApiClientError
          ? error.message
          : 'We could not create the auction. Check your connection and try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mx-auto max-w-4xl space-y-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-clay">
          Seller desk
        </p>
        <h1 className="mt-2 font-display text-4xl font-bold sm:text-5xl">
          List something useful
        </h1>
        <p className="mt-3 max-w-2xl leading-7 opacity-70">
          Add clear details, a few photos and the auction times. Prices are
          entered in rupees and stored as paise.
        </p>
      </div>

      <form
        className="campus-card space-y-7 rounded-[2rem] p-5 sm:p-9"
        onSubmit={(event) => void submit(event)}
      >
        <fieldset className="grid gap-5 sm:grid-cols-2">
          <legend className="mb-5 font-display text-2xl font-bold">
            Listing details
          </legend>
          <label
            className="text-sm font-semibold sm:col-span-2"
            htmlFor="listing-title"
          >
            Title
            <input
              className="form-input mt-2"
              id="listing-title"
              maxLength={120}
              minLength={3}
              onChange={(event) =>
                setForm({ ...form, title: event.target.value })
              }
              required
              value={form.title}
            />
          </label>
          <label className="text-sm font-semibold" htmlFor="listing-category">
            Category
            <select
              className="form-input mt-2"
              id="listing-category"
              onChange={(event) => {
                const category = LISTING_CATEGORIES.find(
                  (item) => item === event.target.value,
                );
                if (category) setForm({ ...form, category });
              }}
              value={form.category}
            >
              {LISTING_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {category.replaceAll('-', ' ')}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-semibold" htmlFor="listing-condition">
            Condition
            <select
              className="form-input mt-2"
              id="listing-condition"
              onChange={(event) => {
                const condition = LISTING_CONDITIONS.find(
                  (item) => item === event.target.value,
                );
                if (condition) setForm({ ...form, condition });
              }}
              value={form.condition}
            >
              {LISTING_CONDITIONS.map((condition) => (
                <option key={condition} value={condition}>
                  {condition.replaceAll('-', ' ')}
                </option>
              ))}
            </select>
          </label>
          <label
            className="text-sm font-semibold sm:col-span-2"
            htmlFor="listing-description"
          >
            Description
            <textarea
              className="form-input mt-2 min-h-32"
              id="listing-description"
              maxLength={5_000}
              minLength={5}
              onChange={(event) =>
                setForm({ ...form, description: event.target.value })
              }
              required
              value={form.description}
            />
          </label>
        </fieldset>

        <fieldset>
          <legend className="font-display text-2xl font-bold">Photos</legend>
          <p className="mt-2 text-sm opacity-70">
            Up to six JPEG, PNG or WebP photos. Each can be up to 10 MB.
          </p>
          <label className="mt-4 inline-flex cursor-pointer rounded-full border border-ink/20 px-5 py-3 text-sm font-bold hover:bg-ink/5 dark:border-paper/20 dark:hover:bg-paper/10">
            {uploading ? 'Uploading photos…' : 'Choose photos'}
            <input
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={uploading || form.photos.length >= 6}
              multiple
              onChange={(event) => void uploadPhotos(event)}
              type="file"
            />
          </label>
          {uploading && (
            <p className="ml-3 inline text-sm" role="status">
              Uploading securely…
            </p>
          )}
          {uploadError && (
            <p className="mt-3 text-sm text-clay" role="alert">
              {uploadError}
            </p>
          )}
          {form.photos.length > 0 && (
            <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {form.photos.map((photo) => (
                <li className="relative" key={photo.publicId}>
                  <img
                    alt="Listing upload preview"
                    className="aspect-square w-full rounded-2xl object-cover"
                    src={photo.url}
                  />
                  <button
                    aria-label="Remove photo"
                    className="absolute right-2 top-2 rounded-full bg-ink px-3 py-2 text-xs font-bold text-white"
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        photos: current.photos.filter(
                          (item) => item.publicId !== photo.publicId,
                        ),
                      }))
                    }
                    type="button"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </fieldset>

        <fieldset className="grid gap-5 sm:grid-cols-2">
          <legend className="mb-5 font-display text-2xl font-bold">
            Price and timing
          </legend>
          <label className="text-sm font-semibold" htmlFor="start-price">
            Starting price (₹)
            <input
              className="form-input mt-2"
              id="start-price"
              inputMode="decimal"
              min="0"
              onChange={(event) =>
                setForm({ ...form, startPriceRupees: event.target.value })
              }
              required
              value={form.startPriceRupees}
            />
          </label>
          <label className="text-sm font-semibold" htmlFor="min-increment">
            Minimum increment (₹)
            <input
              className="form-input mt-2"
              id="min-increment"
              inputMode="decimal"
              min="0.01"
              onChange={(event) =>
                setForm({ ...form, minIncrementRupees: event.target.value })
              }
              required
              value={form.minIncrementRupees}
            />
          </label>
          <label className="text-sm font-semibold" htmlFor="reserve-price">
            Reserve price (₹, optional)
            <input
              className="form-input mt-2"
              id="reserve-price"
              inputMode="decimal"
              min="0"
              onChange={(event) =>
                setForm({ ...form, reservePriceRupees: event.target.value })
              }
              value={form.reservePriceRupees}
            />
          </label>
          <div className="hidden sm:block" />
          <label className="text-sm font-semibold" htmlFor="starts-at">
            Starts at
            <input
              className="form-input mt-2"
              id="starts-at"
              onChange={(event) =>
                setForm({ ...form, startsAt: event.target.value })
              }
              required
              type="datetime-local"
              value={form.startsAt}
            />
          </label>
          <label className="text-sm font-semibold" htmlFor="ends-at">
            Ends at
            <input
              className="form-input mt-2"
              id="ends-at"
              onChange={(event) =>
                setForm({ ...form, endsAt: event.target.value })
              }
              required
              type="datetime-local"
              value={form.endsAt}
            />
          </label>
        </fieldset>

        {validationErrors.length > 0 && (
          <ul
            className="space-y-1 rounded-2xl bg-clay/10 p-4 text-sm text-clay"
            role="alert"
          >
            {validationErrors.map((error, index) => (
              <li key={`${error}-${String(index)}`}>{error}</li>
            ))}
          </ul>
        )}
        {requestError && (
          <p
            className="rounded-2xl bg-clay/10 p-4 text-sm text-clay"
            role="alert"
          >
            {requestError}
          </p>
        )}
        <button
          className="w-full rounded-full bg-ink px-5 py-3 font-bold text-paper hover:bg-moss disabled:cursor-wait disabled:opacity-60 dark:bg-paper dark:text-ink"
          disabled={saving || uploading}
          type="submit"
        >
          {saving ? 'Creating auction…' : 'Create auction'}
        </button>
      </form>
    </section>
  );
}
