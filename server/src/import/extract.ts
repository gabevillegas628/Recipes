import * as cheerio from 'cheerio';
import sharp from 'sharp';
import { saveImage } from '../images.js';
import { aiEnabled, extractWithAi, pageText, writeRecipe } from './ai.js';
import { hasContent, type ImportMethod, type RecipeDraft } from './draft.js';
import { ImportError, NoRecipeFoundError, RecipeNotInPostError } from './errors.js';
import {
  canonicalInstagramUrl,
  fetchInstagramPost,
  InstagramFetchError,
  instagramShortcode,
  recipeLinksIn,
} from './instagram.js';
import { FetchError, safeFetch } from './safeFetch.js';
import { fromJsonLd, fromMicrodata } from './schemaOrg.js';

type Extracted = { draft: RecipeDraft; method: ImportMethod };

const TRACKING_PARAMS =
  /^(utm_\w+|fbclid|gclid|mc_cid|mc_eid|ref|ref_src|igsh|igshid|stkn|ig_rid|si)$/i;

/** Hosts that wrap outbound links, e.g. l.facebook.com/l.php?u=<real url> from Messenger. */
const REDIRECT_WRAPPERS: Record<string, string> = {
  'l.facebook.com': 'u',
  'lm.facebook.com': 'u',
  'l.messenger.com': 'u',
  'l.instagram.com': 'u',
  'www.google.com': 'q',
};

function unwrap(url: URL): URL {
  for (let i = 0; i < 3; i++) {
    const param = REDIRECT_WRAPPERS[url.hostname.toLowerCase()];
    const inner = param && url.searchParams.get(param);
    if (!inner || !/^https?:\/\//i.test(inner)) break;
    url = new URL(inner);
  }
  return url;
}

/**
 * Unwraps redirect links, strips tracking params and fragments, and canonicalizes
 * Instagram posts, so the same recipe matches for duplicate checks.
 */
export function normalizeUrl(input: string): string {
  const url = unwrap(new URL(input.trim()));
  const igCode = instagramShortcode(url);
  if (igCode) return canonicalInstagramUrl(igCode);

  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PARAMS.test(key)) url.searchParams.delete(key);
  }
  return url.toString();
}

export async function extractFromUrl(input: string): Promise<Extracted> {
  const sourceUrl = normalizeUrl(input);
  const igCode = instagramShortcode(new URL(sourceUrl));
  if (igCode) return extractFromInstagram(igCode);
  return extractFromWebPage(sourceUrl);
}

async function extractFromWebPage(sourceUrl: string): Promise<Extracted> {
  const page = await safeFetch(sourceUrl, {
    accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
    maxBytes: 8 * 1024 * 1024,
  });
  if (page.contentType && !/html|xml/i.test(page.contentType)) {
    throw new ImportError("That link isn't a web page.");
  }

  const $ = cheerio.load(page.body.toString('utf8'));
  const ogImage = $('meta[property="og:image"]').attr('content') ?? null;

  let result: Extracted | null = null;
  const jsonLd = fromJsonLd($, sourceUrl);
  if (jsonLd && hasContent(jsonLd)) {
    result = { draft: jsonLd, method: 'jsonld' };
  } else {
    const micro = fromMicrodata($, sourceUrl);
    if (micro && hasContent(micro)) result = { draft: micro, method: 'microdata' };
  }

  if (!result) {
    if (!aiEnabled) {
      throw new ImportError(
        "Couldn't find recipe data on this page. Try pasting the recipe text instead.",
      );
    }
    const draft = await extractWithAi(pageText($), sourceUrl);
    result = { draft, method: 'ai' };
  }

  if (!result.draft.imageUrl && ogImage) {
    try {
      result.draft.imageUrl = new URL(ogImage, page.url).toString();
    } catch {
      // Ignore a malformed og:image.
    }
  }
  return result;
}

const NOT_IN_CAPTION =
  "This post's caption doesn't include the recipe. Creators often put it in the comments, on their website, or send it by DM. If you can get the text, use Paste text.";

const INSTAGRAM_UNREACHABLE =
  "Instagram wouldn't show this post to Mise right now (it does this to servers sometimes). Try again in a bit, or open the post, copy the caption, and use Paste text.";

const POST_UNREADABLE =
  "Couldn't read this Instagram post: Instagram sent back a page without it. If the post is public, open it, copy the caption, and use Paste text.";

const CAPTION_UNREADABLE =
  "Couldn't read this post's caption: Instagram may have shown a login page instead. Open the post, copy the caption, and use Paste text.";

/** One line in the server logs for each Instagram import, to see why ones fail. */
function logInstagram(entry: Record<string, unknown>) {
  console.warn(JSON.stringify({ msg: 'instagram import', ...entry }));
}

/**
 * 1. Links in the caption (a blog post) usually have the complete recipe: try those first.
 * 2. Otherwise have AI read the recipe out of the caption itself.
 */
async function extractFromInstagram(code: string): Promise<Extracted> {
  const log: Record<string, unknown> = { code };
  try {
    const result = await readInstagram(code, log);
    logInstagram({ ...log, outcome: 'ok', method: result.method });
    return result;
  } catch (err) {
    logInstagram({
      ...log,
      outcome: 'failed',
      error: err instanceof Error ? err.message : String(err),
      ...(err instanceof FetchError && err.status ? { httpStatus: err.status } : {}),
    });
    throw err;
  }
}

async function readInstagram(code: string, log: Record<string, unknown>): Promise<Extracted> {
  let fetched: Awaited<ReturnType<typeof fetchInstagramPost>>;
  try {
    fetched = await fetchInstagramPost(code);
  } catch (err) {
    log.stage = 'fetch';
    if (err instanceof InstagramFetchError) Object.assign(log, err.page);
    if (err instanceof FetchError && err.status) log.httpStatus = err.status;
    log.fetchError = err instanceof Error ? err.message : String(err);
    throw new ImportError(
      err instanceof FetchError && err.status === 404
        ? "Couldn't find this Instagram post. It may be private or deleted."
        : INSTAGRAM_UNREACHABLE,
    );
  }
  const { post, page } = fetched;
  Object.assign(log, page, {
    author: post?.author ?? null,
    captionLength: post?.caption.length ?? 0,
    captionStart: post?.caption.slice(0, 200) ?? '',
    image: Boolean(post?.imageUrl),
  });
  if (!post) {
    log.stage = 'parse';
    throw new ImportError(page.loginWall ? CAPTION_UNREADABLE : POST_UNREADABLE);
  }

  const links = recipeLinksIn(post.caption);
  const tried: { link: string; error: string }[] = [];
  log.linksTried = tried;
  for (const link of links) {
    try {
      const result = await extractFromWebPage(normalizeUrl(link));
      result.draft.imageUrl ??= post.imageUrl;
      log.stage = 'link';
      log.link = link;
      return result;
    } catch (err) {
      // Not a recipe page; fall back to the caption.
      tried.push({ link, error: err instanceof Error ? err.message : String(err) });
    }
  }

  if (!post.caption) {
    log.stage = 'caption-empty';
    throw new ImportError(CAPTION_UNREADABLE);
  }
  if (!aiEnabled) {
    log.stage = 'ai-off';
    throw new ImportError(
      'Reading recipes from Instagram captions needs AI extraction, which isn’t set up (ANTHROPIC_API_KEY).',
    );
  }

  log.stage = 'ai';
  const sourceUrl = canonicalInstagramUrl(code);
  const context = `Instagram post${post.author ? ` by @${post.author}` : ''}. Caption:\n\n${post.caption}`;
  try {
    const draft = await extractWithAi(context, sourceUrl);
    draft.imageUrl = post.imageUrl;
    return { draft, method: 'ai' };
  } catch (err) {
    if (err instanceof NoRecipeFoundError) {
      log.stage = 'ai-no-recipe';
      throw new RecipeNotInPostError(NOT_IN_CAPTION);
    }
    throw err;
  }
}

/**
 * When an Instagram post names a dish but not its recipe: Claude writes one for that dish,
 * going by whatever the caption says about it. Keeps the post as the source and its picture.
 */
export async function writeFromInstagram(input: string): Promise<Extracted> {
  const code = instagramShortcode(new URL(normalizeUrl(input)));
  if (!code) throw new ImportError('That isn’t an Instagram post link.');
  const { post } = await fetchInstagramPost(code).catch(() => ({ post: null }));
  if (!post?.caption) throw new ImportError("Couldn't read this Instagram post's caption, so there's nothing to go on.");

  const sourceUrl = canonicalInstagramUrl(code);
  const draft = await writeRecipe(
    `The dish in this Instagram post${post.author ? ` by @${post.author}` : ''}. The post doesn't include its recipe, so write one for the dish it shows, following any details the caption gives (ingredients, toppings, sides, method). Caption:\n\n${post.caption}`,
  );
  logInstagram({ code, outcome: 'written', title: draft.title });
  const credit = `Written by Claude from ${post.author ? `@${post.author}'s` : 'an'} Instagram post, which didn't include the recipe. It isn't the creator's own.`;
  return {
    draft: { ...draft, sourceUrl, imageUrl: post.imageUrl, notes: [draft.notes, credit].filter(Boolean).join('\n\n') },
    method: 'generated',
  };
}

/**
 * Photos of a recipe card, cookbook page or packaging. Each is resized for Claude
 * (long edge 1568px, which is what it reads at anyway); the first becomes the
 * recipe's picture.
 */
/** Upright JPEGs at the size Claude reads best. */
export async function preparePhotos(photos: Buffer[]): Promise<Buffer[]> {
  try {
    return await Promise.all(
      photos.map((p) =>
        sharp(p, { failOn: 'none' })
          .rotate()
          .resize({ width: 1568, height: 1568, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 85 })
          .toBuffer(),
      ),
    );
  } catch {
    throw new ImportError("Couldn't read that photo. Try a JPEG or PNG.");
  }
}

export async function extractFromPhotos(
  photos: Buffer[],
): Promise<Extracted & { uploadedImage: string | null }> {
  if (!aiEnabled) {
    throw new ImportError('Reading photos needs AI extraction, which isn’t set up (ANTHROPIC_API_KEY).');
  }
  const prepared = await preparePhotos(photos);
  const [draft, uploadedImage] = await Promise.all([
    extractWithAi('', null, prepared).catch((err) => {
      if (err instanceof NoRecipeFoundError) {
        throw new ImportError("Couldn't find a recipe or cooking instructions in that photo. Try a closer, sharper shot.");
      }
      throw err;
    }),
    saveImage(photos[0]).catch(() => null),
  ]);
  return { draft, method: 'ai', uploadedImage };
}

export async function extractFromText(text: string, sourceUrl: string | null): Promise<Extracted> {
  if (!text.trim()) throw new ImportError('Paste some recipe text first.');
  const draft = await extractWithAi(text, sourceUrl ? normalizeUrl(sourceUrl) : null);
  return { draft, method: 'ai' };
}
