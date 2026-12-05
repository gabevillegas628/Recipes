import * as cheerio from 'cheerio';
import { FetchError, safeFetch } from './safeFetch.js';

/**
 * Instagram posts and reels. Recipes there live in the caption (or behind a link in it),
 * so read the caption from Instagram's public embed page, which works logged out, with
 * fallbacks for when Instagram turns that away.
 */

const SHORTCODE = /\/(?:p|reels?|tv)\/([A-Za-z0-9_-]{5,})/;

/** The post's shortcode, for instagram.com/p/<code>, /reel/<code>, /<user>/reel/<code>/<slug> etc. */
export function instagramShortcode(url: URL): string | null {
  if (!/(^|\.)instagram\.com$/i.test(url.hostname)) return null;
  return url.pathname.match(SHORTCODE)?.[1] ?? null;
}

export const canonicalInstagramUrl = (code: string) => `https://www.instagram.com/p/${code}/`;

export interface InstagramPost {
  author: string | null;
  caption: string;
  imageUrl: string | null;
}

/** What Instagram sent back, for the logs when an import goes wrong. */
export interface InstagramPage {
  /** Where the embed request ended up after redirects (a login page, if Instagram sent us there). */
  finalUrl: string;
  bytes: number;
  title: string;
  /** Instagram showed a login wall instead of the post, and no fallback got past it. */
  loginWall: boolean;
  /** The caption block the reader looks for was on the embed page (even if empty). */
  captionElement: boolean;
  /** The embed page has caption text tucked in its scripts, a sign the layout moved. */
  captionInScripts: boolean;
  /** Where the post finally came from. */
  source: 'embed' | 'embed-data' | 'post-page' | null;
  /** Why the embed page couldn't be fetched, if it couldn't. */
  embedError?: string;
  embedStatus?: number;
  /** The post page, tried when the embed page didn't give the post. */
  /** Both pages were rate-limited, so the embed page was asked for again after a pause. */
  retried?: boolean;
  postPage?: { finalUrl?: string; bytes?: number; error?: string; status?: number; ogDescription?: boolean };
}

/** Instagram couldn't be read at all; carries what each attempt got, for the logs. */
export class InstagramFetchError extends FetchError {
  constructor(
    message: string,
    status: number | undefined,
    public page: InstagramPage,
  ) {
    super(message, status);
  }
}

/** Instagram serves link-preview crawlers the post's caption and picture in its meta tags. */
const PREVIEW_USER_AGENT = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';

const errorInfo = (err: unknown) => ({
  error: err instanceof Error ? err.message : String(err),
  status: err instanceof FetchError ? err.status : undefined,
});

/**
 * Reads the post from the public embed page; when Instagram turns that away or leaves the
 * caption out of its markup, from the data in its scripts, then from the post page's
 * link-preview tags. Throws only when Instagram can't be reached at all.
 */
export async function fetchInstagramPost(code: string): Promise<{ post: InstagramPost | null; page: InstagramPage }> {
  const page: InstagramPage = {
    finalUrl: '',
    bytes: 0,
    title: '',
    loginWall: false,
    captionElement: false,
    captionInScripts: false,
    source: null,
  };

  let embedFailure: unknown = null;
  try {
    const res = await safeFetch(`https://www.instagram.com/p/${code}/embed/captioned/`, {
      accept: 'text/html',
      maxBytes: 8 * 1024 * 1024,
    });
    const html = res.body.toString('utf8');
    const $ = cheerio.load(html);
    Object.assign(page, {
      finalUrl: res.url,
      bytes: res.body.length,
      title: $('title').first().text().trim().slice(0, 120),
      loginWall: /\/accounts\/login/.test(res.url) || $('input[name="password"]').length > 0,
      captionElement: $('.Caption').length > 0,
      captionInScripts: /edge_media_to_caption|\\?"caption\\?"\s*:/.test(html),
    });

    const fromMarkup = embedMarkupPost($);
    if (fromMarkup?.caption) return { post: fromMarkup, page: { ...page, source: 'embed' } };
    const fromData = scriptDataPost(html, code);
    if (fromData?.caption) {
      fromData.imageUrl ??= fromMarkup?.imageUrl ?? null;
      return { post: fromData, page: { ...page, source: 'embed-data' } };
    }
    if (fromMarkup || fromData) {
      // A post with no caption: still try the post page for one, but keep this to fall back on.
      const fallback = await postPagePost(code, page);
      if (fallback?.caption) return { post: fallback, page: { ...page, loginWall: false, source: 'post-page' } };
      return { post: fromMarkup ?? fromData, page: { ...page, source: fromMarkup ? 'embed' : 'embed-data' } };
    }
  } catch (err) {
    embedFailure = err;
    const info = errorInfo(err);
    page.embedError = info.error;
    page.embedStatus = info.status;
  }

  const post = await postPagePost(code, page);
  if (post) return { post, page: { ...page, loginWall: false, source: 'post-page' } };

  // Instagram rate-limits server addresses (HTTP 429). When both pages were turned away
  // that way, wait a moment and ask for the embed page once more.
  if (page.embedStatus === 429 && page.postPage?.status === 429) {
    page.retried = true;
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    try {
      const res = await safeFetch(`https://www.instagram.com/p/${code}/embed/captioned/`, {
        accept: 'text/html',
        maxBytes: 8 * 1024 * 1024,
      });
      const html = res.body.toString('utf8');
      const retried = embedMarkupPost(cheerio.load(html)) ?? scriptDataPost(html, code);
      if (retried) return { post: retried, page: { ...page, source: 'embed' } };
    } catch (err) {
      embedFailure = err;
    }
  }

  if (embedFailure && page.postPage?.error) {
    const { error, status } = errorInfo(embedFailure);
    throw new InstagramFetchError(error, status, page);
  }
  return { post: null, page };
}

const RETRY_DELAY_MS = 2500;

function embedMarkupPost($: cheerio.CheerioAPI): InstagramPost | null {
  const caption = $('.Caption').first();
  const author = caption.find('.CaptionUsername').first().text().trim() || null;
  caption.find('.CaptionUsername, .CaptionComments').remove();
  caption.find('br').replaceWith('\n');
  const text = tidy(caption.text());
  const imageUrl = $('img.EmbeddedMediaImage').attr('src') ?? null;
  if (!text && !imageUrl) return null;
  return { author, caption: text, imageUrl };
}

/** The post page as a link-preview crawler sees it: caption and picture in its meta tags. */
async function postPagePost(code: string, page: InstagramPage): Promise<InstagramPost | null> {
  try {
    const res = await safeFetch(`https://www.instagram.com/p/${code}/`, {
      accept: 'text/html',
      maxBytes: 8 * 1024 * 1024,
      userAgent: PREVIEW_USER_AGENT,
    });
    const html = res.body.toString('utf8');
    const $ = cheerio.load(html);
    const meta = (name: string) =>
      $(`meta[property="${name}"]`).attr('content') ?? $(`meta[name="${name}"]`).attr('content') ?? '';
    const description = meta('og:description') || meta('description');
    page.postPage = { finalUrl: res.url, bytes: res.body.length, ogDescription: Boolean(description) };

    const fromData = scriptDataPost(html, code);
    const fromMeta = previewCaption(description, meta('og:title'));
    const imageUrl = fromData?.imageUrl ?? (meta('og:image') || null);
    const caption = longer(fromData?.caption ?? '', fromMeta.caption);
    if (!caption && !imageUrl) return null;
    return { author: fromData?.author ?? fromMeta.author, caption, imageUrl };
  } catch (err) {
    page.postPage = errorInfo(err);
    return null;
  }
}

/**
 * Link-preview text looks like `12K likes, 34 comments - cook on June 1, 2026: "caption".`
 * and the title like `Cook on Instagram: "caption"`.
 */
export function previewCaption(description: string, title: string): { author: string | null; caption: string } {
  const quoted = (s: string) => s.match(/:\s*["\u201C]([\s\S]*)["\u201D]\s*\.?\s*$/)?.[1] ?? '';
  const author = description.match(/\s-\s+([\w.]+)\s+on\s/)?.[1] ?? null;
  return { author, caption: tidy(longer(quoted(description), quoted(title))) };
}

const longer = (a: string, b: string) => (b.length > a.length ? b : a);

const tidy = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/**
 * Instagram often renders the post client-side from JSON in the page: in
 * `<script type="application/json">` blocks, or as a JSON string (`"contextJSON":"{...}"`)
 * inside a script. Parse what's there and look for the post's media object.
 */
export function scriptDataPost(html: string, code: string): InstagramPost | null {
  const $ = cheerio.load(html);
  const blobs: unknown[] = [];
  const tryParse = (text: string) => {
    try {
      blobs.push(JSON.parse(text));
    } catch {
      // Not JSON.
    }
  };
  $('script[type="application/json"]').each((_, el) => tryParse($(el).text()));
  // JSON objects stored as strings inside scripts.
  for (const m of html.matchAll(/"((?:\{|\[)(?:[^"\\]|\\.){200,})"/g)) {
    if (!/caption/.test(m[1])) continue;
    try {
      tryParse(JSON.parse(`"${m[1]}"`));
    } catch {
      // Not a JSON string.
    }
  }

  let best: InstagramPost | null = null;
  for (const blob of blobs) {
    for (const node of mediaNodes(blob)) {
      const post = mediaPost(node);
      if (!post) continue;
      const nodeCode = node.shortcode ?? node.code;
      if (nodeCode === code && post.caption) return post;
      if (!best || post.caption.length > best.caption.length) best = post;
    }
  }
  return best;
}

type Node = Record<string, any>;

/** Objects that look like an Instagram media item, anywhere in the data. */
function* mediaNodes(value: unknown, depth = 0): Generator<Node> {
  if (depth > 40 || !value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) yield* mediaNodes(item, depth + 1);
    return;
  }
  const node = value as Node;
  if (node.edge_media_to_caption || (node.caption && typeof node.caption === 'object' && 'text' in node.caption)) {
    yield node;
  }
  for (const child of Object.values(node)) yield* mediaNodes(child, depth + 1);
}

function mediaPost(node: Node): InstagramPost | null {
  const caption: unknown =
    node.edge_media_to_caption?.edges?.[0]?.node?.text ?? node.caption?.text ?? '';
  const author: unknown = node.owner?.username ?? node.user?.username ?? node.caption?.user?.username ?? null;
  const imageUrl: unknown =
    node.display_url ??
    node.thumbnail_src ??
    node.image_versions2?.candidates?.[0]?.url ??
    node.carousel_media?.[0]?.image_versions2?.candidates?.[0]?.url ??
    null;
  const text = typeof caption === 'string' ? tidy(caption) : '';
  const image = typeof imageUrl === 'string' ? imageUrl : null;
  if (!text && !image) return null;
  return { author: typeof author === 'string' ? author : null, caption: text, imageUrl: image };
}

const IGNORED_LINK_HOSTS =
  /(^|\.)(instagram\.com|facebook\.com|tiktok\.com|youtube\.com|youtu\.be|linktr\.ee|amazon\.com|amzn\.to|ltk\.app|liketoknow\.it|shopmy\.us)$/i;

/** Links in a caption that might be the full recipe (a blog post, not a social or shopping link). */
export function recipeLinksIn(caption: string): string[] {
  const found = caption.match(/\bhttps?:\/\/[^\s)]+|\bwww\.[^\s)]+\.[a-z]{2,}[^\s)]*/gi) ?? [];
  const links: string[] = [];
  for (const raw of found) {
    try {
      const url = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
      url.pathname = url.pathname.replace(/[.,!]+$/, '');
      if (!IGNORED_LINK_HOSTS.test(url.hostname)) links.push(url.toString());
    } catch {
      // Not a real link.
    }
  }
  return [...new Set(links)].slice(0, 2);
}
