import Papa from 'papaparse';
import { buildDefaultCallingKit, buildPersonalizedWhatsAppPitch, normalizeSinglePhoneDigits } from './contactUtils.js';

export const IMPORT_DB_FIELDS = [
  { key: 'name', label: 'Name / Business (Required)', icon: '👤', required: true },
  { key: 'mobile', label: 'Mobile (Required)', icon: '📱', required: true },
  { key: 'ownerName', label: 'Contact / Owner', icon: '🧑‍💼' },
  { key: 'businessType', label: 'Category / Niche', icon: '🏢' },
  { key: 'city', label: 'City', icon: '🏙️' },
  { key: 'address', label: 'Address', icon: '📍' },
  { key: 'type', label: 'Priority / Type (Hot/Warm/Cold)', icon: '🔥' },
  { key: 'status', label: 'Status', icon: '📊' },
  { key: 'source', label: 'Ask For', icon: '🌐' },
  { key: 'leadOrigin', label: 'Lead Came From', icon: '🧭' },
  { key: 'website', label: 'Website / Digital Gap', icon: '🔗' },
  { key: 'mapsUrl', label: 'Google Maps URL', icon: '🗺️' },
  { key: 'rating', label: 'Rating (or Combined)', icon: '⭐' },
  { key: 'reviews', label: 'Total Reviews', icon: '💬' },
  { key: 'instagram', label: 'Instagram URL', icon: '📸' },
  { key: 'instagramFollowers', label: 'IG Followers', icon: '👥' },
  { key: 'facebook', label: 'Facebook URL', icon: '📘' },
  { key: 'youtube', label: 'YouTube URL', icon: '📺' },
  { key: 'youtubeSubscribers', label: 'YouTube Subs', icon: '▶️' },
  { key: 'linkedin', label: 'LinkedIn URL', icon: '💼' },
  { key: 'summary', label: 'Pitch Angle / Summary', icon: '📝' },
  { key: 'whatsappMessage', label: 'WhatsApp Message / URL', icon: '💚' },
  { key: 'leadFacts', label: 'Lead Facts / Hook', icon: '📌' },
  { key: 'whatToBuild', label: 'What We Build For Lead', icon: '🛠️' },
  { key: 'callScriptEnglish', label: 'Call Script (English - VIP Business)', icon: '🇬🇧' },
  { key: 'callScriptGujarati', label: 'Call Script (Gujarati - Businessman)', icon: '🇮🇳' },
  { key: 'callScript', label: 'Full Call Script (Single Column)', icon: '📞' },
  { key: 'emails', label: 'Email', icon: '✉️' },
  { key: 'tags', label: 'Tags', icon: '🏷️' },
];

const GEMINI_SHEET_FALLBACK_HEADERS = [
  '#',
  'Priority',
  'Business Name',
  'Category',
  'City',
  'Contact / Owner',
  'Mobile',
  'WhatsApp',
  'Google Rating & Reviews',
  'IG Followers',
  'Instagram URL',
  'Google Maps URL',
  'Website Status',
  'Status',
  'Cold-Call / Pitch Angle',
  'First WhatsApp Message',
  'Lead Facts / Hook',
  'What We Build',
  'Call Script (English - VIP Business)',
  'Call Script (Gujarati - Businessman)',
];

const HEADER_RULES = {
  name: ['business name', 'company name', 'lead name', 'title', 'name'],
  mobile: ['mobile / whatsapp', 'mobile/whatsapp', 'whatsapp / mobile', 'mobile & whatsapp', 'mobile', 'phone', 'contact number', 'whatsapp number', 'phones'],
  ownerName: ['contact / owner', 'owner name', 'owner', 'contact person'],
  businessType: ['category', 'business type', 'business_type', 'sector', 'niche', 'industry'],
  city: ['city', 'town', 'location'],
  address: ['address', 'complete_address', 'street'],
  type: ['priority', 'lead type', 'type', 'temperature'],
  status: ['status', 'lead status'],
  source: ['ask for', 'source'],
  leadOrigin: ['lead came from', 'lead origin', 'origin', 'channel'],
  website: ['website status', 'digital gap', 'website gap', 'online gap', 'website', 'web_site', 'site', 'gap'],
  mapsUrl: ['google maps url', 'mapsurl', 'maps url', 'maps link', 'gmap', 'link'],
  rating: ['google rating & reviews', 'google rating', 'review_rating', 'rating', 'score'],
  reviews: ['total reviews', 'review_count', 'reviews', 'review count'],
  instagram: ['instagram url', 'instagram', 'ig url', 'ig link'],
  instagramFollowers: ['ig followers', 'instagram followers', 'instagram follower', 'ig follower', 'followers'],
  facebook: ['facebook url', 'facebook', 'fb url', 'fb link'],
  youtube: ['youtube url', 'youtube link', 'yt url', 'youtube channel', 'youtube'],
  youtubeSubscribers: ['youtube subs', 'yt subs', 'youtube subscribers'],
  linkedin: ['linkedin url', 'linkedin', 'linkedin link'],
  summary: ['cold-call / pitch angle', 'pitch angle', 'summary', 'pitch', 'notes', 'description', 'descriptions'],
  whatsappMessage: [
    'first whatsapp message',
    'first message',
    'custom message',
    'opening message',
    'intro message',
    'whatsapp pitch',
    'wa pitch',
    'whatsapp message',
    'wa message',
    'whatsapp link',
    'whatsapp',
    'wa link',
  ],
  leadFacts: ['lead facts / hook', 'lead facts', 'key facts', 'facts on lead', 'facts', 'fact', 'talking hooks', 'hooks'],
  whatToBuild: ['what we build', 'what to build', 'build for lead', 'recommended build', 'build scope', 'solution to build', 'deliverables'],
  callScriptEnglish: ['call script (english - vip business)', 'call script (english)', 'english call script', 'english script', 'vip script'],
  callScriptGujarati: ['call script (gujarati - businessman)', 'call script (gujarati)', 'gujarati call script', 'gujarati script'],
  callScript: ['full call script', 'call script', 'phone script', 'calling script', 'how to talk in call', 'talk script', 'explain script', 'script'],
  emails: ['emails', 'email'],
  tags: ['tags', 'tag'],
};

const HEADER_HINT_REGEX = /\b(business|name|mobile|phone|city|category|niche|status|priority|type|rating|whatsapp|email|instagram|follower|maps|pitch|digital\s*gap|owner|title|fact|build|script)\b/i;
const GENERIC_LINK_LABELS = /^(open whatsapp|whatsapp|open|click|link|url|view|instagram|ig|maps?|open map)$/i;
const SUMMARY_ROW_REGEX = /^(summary\s*metric|total\s*leads|top\s*priority\s*leads|high\s*priority\s*leads|surat\s*leads|gujarat.*leads)$/i;

export function unwrapGoogleRedirectUrl(href) {
  const clean = String(href || '').trim();
  if (!clean) return '';
  try {
    const u = new URL(clean);
    if (u.hostname.includes('google.') && u.pathname === '/url') {
      const target = u.searchParams.get('q') || u.searchParams.get('url');
      if (target) return target.trim();
    }
  } catch {
    // keep raw href
  }
  return clean;
}

export function extractPreferredCellValue(displayText, href) {
  const text = String(displayText ?? '').replace(/\s+/g, ' ').trim();
  const cleanHref = unwrapGoogleRedirectUrl(href);
  if (!cleanHref) return text;

  const isUsefulUrl = /^https?:\/\//i.test(cleanHref);
  if (!isUsefulUrl) return text;

  if (!text || GENERIC_LINK_LABELS.test(text) || /wa\.me\/|whatsapp\.com\/|[?&]text=/i.test(cleanHref)) {
    return cleanHref;
  }
  return text;
}

export function matrixToTableResult(rawMatrix) {
  const matrix = (rawMatrix || []).filter(
    (row) => Array.isArray(row) && row.some((c) => String(c || '').trim() !== '')
  );
  if (matrix.length === 0) return { headers: [], rows: [] };

  const isLikelyHeaderRow = (cells, minHints = 1) => {
    const rowStr = cells.map((c) => String(c ?? '').trim());
    const joined = rowStr.join(' ');
    if (/(\+?91[\s-]?)?\d{10}/.test(joined)) return false;
    const hintCount = rowStr.reduce((acc, cell) => acc + (HEADER_HINT_REGEX.test(cell) ? 1 : 0), 0);
    return hintCount >= minHints;
  };

  let headerRowIdx = -1;
  for (let i = 0; i < Math.min(3, matrix.length); i++) {
    if (isLikelyHeaderRow(matrix[i], i === 0 ? 1 : 2)) {
      headerRowIdx = i;
      break;
    }
  }

  const firstRow = matrix[0].map((c) => String(c ?? '').trim());

  let headers;
  let dataMatrix;

  if (headerRowIdx >= 0) {
    const headerCells = matrix[headerRowIdx].map((c) => String(c ?? '').trim());
    const seen = new Map();
    headers = headerCells.map((cell, idx) => {
      const base = cell || `Column ${idx + 1}`;
      const count = seen.get(base) || 0;
      seen.set(base, count + 1);
      return count > 0 ? `${base} (${count + 1})` : base;
    });
    dataMatrix = matrix.slice(headerRowIdx + 1);
  } else if (
    (firstRow.length >= 15 && firstRow.length <= 21) &&
    (/^\d+$/.test(firstRow[0]) || /top priority|high|warm|hot/i.test(firstRow[1] || ''))
  ) {
    headers = GEMINI_SHEET_FALLBACK_HEADERS.slice(0, firstRow.length);
    while (headers.length < firstRow.length) {
      headers.push(`Column ${headers.length + 1}`);
    }
    dataMatrix = matrix;
  } else if (
    (firstRow.length >= 14 && firstRow.length <= 20) &&
    /top priority|high|warm|hot/i.test(firstRow[0] || '')
  ) {
    headers = GEMINI_SHEET_FALLBACK_HEADERS.slice(1, firstRow.length + 1);
    while (headers.length < firstRow.length) {
      headers.push(`Column ${headers.length + 1}`);
    }
    dataMatrix = matrix;
  } else {
    headers = firstRow.map((_, idx) => `Column ${idx + 1}`);
    dataMatrix = matrix;
  }

  // Filter out trailing footer summary tables appended at bottom of daily sheets
  const rows = [];
  for (const cells of dataMatrix) {
    const firstCell = String(cells[0] ?? '').trim();
    if (/^summary\s*metric$/i.test(firstCell)) {
      break;
    }
    const nonEmptyCells = cells.filter((c) => String(c ?? '').trim() !== '');
    if (SUMMARY_ROW_REGEX.test(firstCell) && nonEmptyCells.length <= 2) {
      continue;
    }

    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cells[idx] !== undefined && cells[idx] !== null ? String(cells[idx]).trim() : '';
    });
    rows.push(obj);
  }

  return { headers, rows };
}

export function parseHtmlTableText(htmlText) {
  if (!htmlText || typeof DOMParser === 'undefined') {
    return { headers: [], rows: [] };
  }

  try {
    const doc = new DOMParser().parseFromString(String(htmlText), 'text/html');
    const table = doc.querySelector('table');
    if (!table) return { headers: [], rows: [] };

    const trList = Array.from(table.querySelectorAll('tr'));
    if (trList.length === 0) return { headers: [], rows: [] };

    const matrix = trList
      .map((tr) => {
        const cells = Array.from(tr.querySelectorAll('th, td'));
        return cells.map((cell) => {
          const anchor = cell.querySelector('a[href]');
          const href = anchor ? anchor.getAttribute('href') : '';
          return extractPreferredCellValue(cell.textContent, href);
        });
      })
      .filter((row) => row.length > 0 && row.some((c) => c !== ''));

    return matrixToTableResult(matrix);
  } catch {
    return { headers: [], rows: [] };
  }
}

export function autoMapHeaders(fileHeaders = []) {
  const mapping = {};
  const usedHeaders = new Set();

  for (const field of IMPORT_DB_FIELDS) {
    const aliases = HEADER_RULES[field.key] || [field.key.toLowerCase()];
    for (const alias of aliases) {
      const exactMatch = fileHeaders.find(
        (h) => !usedHeaders.has(h) && String(h).trim().toLowerCase() === alias
      );
      if (exactMatch) {
        mapping[field.key] = exactMatch;
        usedHeaders.add(exactMatch);
        break;
      }
    }
  }

  for (const field of IMPORT_DB_FIELDS) {
    if (mapping[field.key]) continue;
    const aliases = HEADER_RULES[field.key] || [field.key.toLowerCase()];

    const partialMatch = fileHeaders.find((h) => {
      if (usedHeaders.has(h)) return false;
      const hLower = String(h).trim().toLowerCase();
      if (!hLower || hLower === '#') return false;

      if (field.key === 'status' && hLower.includes('website')) return false;
      if (field.key === 'whatsappMessage' && /(mobile|phone|number|contact)/i.test(hLower)) return false;
      if (field.key === 'instagram' && hLower.includes('follower')) return false;
      if (field.key === 'youtube' && hLower.includes('sub')) return false;
      if (field.key === 'mapsUrl' && (hLower.includes('instagram') || hLower.includes('whatsapp'))) return false;

      return aliases.some((alias) => hLower.includes(alias));
    });

    if (partialMatch) {
      mapping[field.key] = partialMatch;
      usedHeaders.add(partialMatch);
    }
  }

  return mapping;
}

export function detectGeminiDailySheet(fileHeaders = []) {
  const joined = fileHeaders.map((h) => String(h).toLowerCase()).join(' | ');
  const signals = ['pitch angle', 'ig followers', 'website status', 'google rating', 'cold-call', 'priority', 'digital gap', 'niche', 'mobile / whatsapp'];
  const matches = signals.filter((s) => joined.includes(s)).length;
  return matches >= 2;
}

function splitMarkdownRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((c) => c.trim());
}

export function parsePastedTableText(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return { headers: [], rows: [] };

  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === 'object') {
        const headers = [...new Set(parsed.flatMap((row) => Object.keys(row || {})))];
        return { headers, rows: parsed };
      }
    } catch {
      // Fall through to tabular parsing
    }
  }

  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const hasTabs = lines.slice(0, 5).some((l) => (l.match(/\t/g) || []).length >= 2);

  if (!hasTabs) {
    const pipeLines = lines.filter((l) => {
      const t = l.trim();
      return (t.match(/\|/g) || []).length >= 2 && (t.startsWith('|') || /^[^,\t]+\|[^,\t]+\|/.test(t));
    });
    if (pipeLines.length >= 2 && pipeLines.length >= lines.length * 0.7) {
      const cleanLines = pipeLines.filter(
        (l) => !/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(l.trim())
      );
      if (cleanLines.length >= 2) {
        const matrix = cleanLines.map((line) => splitMarkdownRow(line));
        return matrixToTableResult(matrix);
      }
    }
  }

  const parsedRaw = Papa.parse(trimmed, {
    header: false,
    delimiter: hasTabs ? '\t' : '',
    skipEmptyLines: 'greedy',
  });

  return matrixToTableResult(parsedRaw.data || []);
}

export function parseRatingAndReviews(rawRating, rawReviews) {
  let rating = rawRating !== undefined && rawRating !== null ? String(rawRating).trim() : '';
  let reviews = rawReviews !== undefined && rawReviews !== null ? String(rawReviews).trim() : '';

  if (rating) {
    const combined = rating.match(/(\d+(?:\.\d+)?)\s*(?:★|stars?|\/\s*5)?\s*(?:\(\s*([\d,.]+\s*[KM]?)\s*\))?/i);
    if (combined) {
      rating = combined[1] || rating;
      if (!reviews && combined[2]) {
        reviews = combined[2].trim();
      }
    }
  }

  if (reviews) {
    if (/[KM]$/i.test(reviews.replace(/\s+/g, ''))) {
      reviews = reviews.replace(/[, ]+/g, '').toUpperCase();
    } else {
      const revDigits = reviews.replace(/[^\d]/g, '');
      if (revDigits) reviews = revDigits;
    }
  }

  return { rating, reviews };
}

export function normalizePriorityType(rawType) {
  if (!rawType) return { type: 'Cold', priorityTag: '' };
  const cleaned = String(rawType).trim();
  const lower = cleaned.toLowerCase();

  if (lower === 'top priority' || lower === 'urgent' || lower === 'p1') {
    return { type: 'Hot', priorityTag: 'Top Priority' };
  }
  if (lower === 'high' || lower === 'p2') {
    return { type: 'Warm', priorityTag: 'High Priority' };
  }
  if (lower === 'hot') return { type: 'Hot', priorityTag: '' };
  if (lower === 'warm' || lower === 'medium') return { type: 'Warm', priorityTag: '' };
  if (lower === 'won') return { type: 'Won', priorityTag: '' };
  if (lower === 'lost') return { type: 'Lost', priorityTag: '' };
  return { type: 'Cold', priorityTag: '' };
}

export function parseSocialStatusCell(rawIgFollowers, rawYoutubeSubs = '') {
  const raw = rawIgFollowers !== undefined && rawIgFollowers !== null ? String(rawIgFollowers).trim() : '';
  let youtubeSubscribers = rawYoutubeSubs !== undefined && rawYoutubeSubs !== null ? String(rawYoutubeSubs).trim() : '';

  if (!raw) {
    return { instagramFollowers: '', youtubeSubscribers };
  }

  const ytMatch = raw.match(/(?:youtube|yt)\s*[:(]?\s*([\d.,]+\s*[KM]?)\s*subs?/i);
  if (ytMatch && ytMatch[1] && !youtubeSubscribers) {
    youtubeSubscribers = ytMatch[1].replace(/\s+/g, '').toUpperCase();
  }

  // Filter out status notes like "Unverified (IG blocked)" or "Verified IG + YT (5.09K subs)"
  if (/unverified|ig blocked|ig link on maps|none|n\/a/i.test(raw)) {
    return { instagramFollowers: '', youtubeSubscribers };
  }

  // If cell describes only YT (e.g. "Verified IG + YT (5.09K subs)") without numeric IG followers, avoid storing that as IG followers
  if (/verified\s*ig/i.test(raw) && !/\d+(?:\.\d+)?\s*[KM]?\s*(?:ig|followers|\b)/i.test(raw.replace(/\(.*subs.*\)/gi, ''))) {
    return { instagramFollowers: '', youtubeSubscribers };
  }

  return { instagramFollowers: raw, youtubeSubscribers };
}

export function normalizeWebsiteField(rawWebsite) {
  const val = rawWebsite !== undefined && rawWebsite !== null ? String(rawWebsite).trim() : '';
  if (!val) {
    return {
      website: '',
      websiteLabel: '',
      websiteTags: [],
      extractedYoutubeSubs: '',
      extractedIgFollowers: '',
      extractedInstagramUrl: '',
      extractedGapSummary: '',
    };
  }

  const urlMatch = val.match(/(https?:\/\/[^\s)]+)/i);
  const embeddedUrl = urlMatch ? urlMatch[1].trim() : '';

  const ytMatch = val.match(/(?:youtube|yt)\s*[:(]?\s*([\d.,]+\s*[KM]?)\s*subs?/i);
  const extractedYoutubeSubs = ytMatch && ytMatch[1] ? ytMatch[1].replace(/\s+/g, '').toUpperCase() : '';

  const igFolMatch = val.match(/([\d.,]+\s*[KM]?)\s*IG\b/i);
  const extractedIgFollowers = igFolMatch && igFolMatch[1] ? igFolMatch[1].replace(/\s+/g, '').toUpperCase() : '';

  const igHandleMatch = val.match(/@([a-z0-9._]{2,40})/i);
  const extractedInstagramUrl = igHandleMatch && igHandleMatch[1]
    ? `https://www.instagram.com/${igHandleMatch[1].replace(/\.+$/, '')}/`
    : '';

  const lower = val.toLowerCase();

  if (/ig-?only|instagram\s*only|ig\s*only/i.test(lower)) {
    return {
      website: '',
      websiteLabel: val,
      websiteTags: ['Instagram Only'],
      extractedYoutubeSubs,
      extractedIgFollowers,
      extractedInstagramUrl,
      extractedGapSummary: val,
    };
  }
  if (/^no\s+(?:estimator|subsidy|eligibility|package|budget|client|portal|crm|tracker|calc)/i.test(lower)) {
    return {
      website: '',
      websiteLabel: val,
      websiteTags: ['Needs Upgrade'],
      extractedYoutubeSubs,
      extractedIgFollowers,
      extractedInstagramUrl,
      extractedGapSummary: val,
    };
  }
  if (/maps-?only|zero\s*site|^(none|no|no website|n\/a|na|-)\b/i.test(lower)) {
    const tags = ['No Website'];
    if (extractedYoutubeSubs) tags.push('YouTube Channel');
    return {
      website: '',
      websiteLabel: val,
      websiteTags: tags,
      extractedYoutubeSubs,
      extractedIgFollowers,
      extractedInstagramUrl,
      extractedGapSummary: val,
    };
  }
  if (/legacy\s*(?:http|20\d{2}|wp|site|website)/i.test(lower)) {
    return {
      website: embeddedUrl || '',
      websiteLabel: val,
      websiteTags: ['Legacy Website'],
      extractedYoutubeSubs,
      extractedIgFollowers,
      extractedInstagramUrl,
      extractedGapSummary: val,
    };
  }
  if (/justdial/i.test(lower)) {
    return {
      website: embeddedUrl || '',
      websiteLabel: val,
      websiteTags: ['Justdial URL'],
      extractedYoutubeSubs,
      extractedIgFollowers,
      extractedInstagramUrl,
      extractedGapSummary: val,
    };
  }
  if (/^no\s+[a-z]/i.test(lower)) {
    return {
      website: '',
      websiteLabel: val,
      websiteTags: ['Needs Upgrade'],
      extractedYoutubeSubs,
      extractedIgFollowers,
      extractedInstagramUrl,
      extractedGapSummary: val,
    };
  }
  if (/wa\s*catalog\s*only/i.test(lower)) {
    return {
      website: embeddedUrl || '',
      websiteLabel: embeddedUrl ? 'WA Catalog only' : val,
      websiteTags: ['WA Catalog Only'],
      extractedYoutubeSubs,
      extractedIgFollowers,
      extractedInstagramUrl,
      extractedGapSummary: val,
    };
  }
  if (/wa\s*group\s*only|whatsapp\s*only|wa\s*only/i.test(lower)) {
    return {
      website: embeddedUrl || '',
      websiteLabel: 'WA Group only',
      websiteTags: ['WA Group Only'],
      extractedYoutubeSubs,
      extractedIgFollowers,
      extractedInstagramUrl,
      extractedGapSummary: val,
    };
  }
  if (/yt\s*only|youtube\s*only/i.test(lower)) {
    return {
      website: embeddedUrl || '',
      websiteLabel: 'YT only',
      websiteTags: ['YT Only'],
      extractedYoutubeSubs,
      extractedIgFollowers,
      extractedInstagramUrl,
      extractedGapSummary: val,
    };
  }
  if (/google\s*sites|sites\.google\.com/i.test(lower)) {
    return {
      website: embeddedUrl || '',
      websiteLabel: val,
      websiteTags: ['Google Sites'],
      extractedYoutubeSubs,
      extractedIgFollowers,
      extractedInstagramUrl,
      extractedGapSummary: val,
    };
  }
  if (/carshops\.app|grexa\.site|linktr\.ee/i.test(lower)) {
    return {
      website: embeddedUrl || val,
      websiteLabel: embeddedUrl || val,
      websiteTags: ['Bio-Link Site'],
      extractedYoutubeSubs,
      extractedIgFollowers,
      extractedInstagramUrl,
      extractedGapSummary: '',
    };
  }
  return {
    website: embeddedUrl || val,
    websiteLabel: embeddedUrl || val,
    websiteTags: [],
    extractedYoutubeSubs,
    extractedIgFollowers,
    extractedInstagramUrl,
    extractedGapSummary: '',
  };
}

export function extractWhatsAppMessageValue(rawCell) {
  const val = rawCell !== undefined && rawCell !== null ? String(rawCell).trim() : '';
  if (!val) return '';

  const textParam = val.match(/[?&]text=([^&\s]+)/i);
  if (textParam && textParam[1]) {
    try {
      return decodeURIComponent(textParam[1].replace(/\+/g, ' ')).trim();
    } catch {
      return textParam[1];
    }
  }

  if (/^(open whatsapp|whatsapp|click|wa\.me\/?[\d+]*|n\/a|-)$/i.test(val)) {
    return '';
  }

  return val;
}

export function transformMappedLeadRow(row, mapping, options = {}) {
  if (!row || typeof row !== 'object') return null;

  const getVal = (key) => {
    const col = mapping[key];
    if (!col || row[col] === undefined || row[col] === null) return '';
    return String(row[col]).trim();
  };

  const name = getVal('name');
  const rawMobile = getVal('mobile');
  const cleanDigits = normalizeSinglePhoneDigits(rawMobile);
  if (!name || cleanDigits.length < 5) return null;

  const { type, priorityTag } = normalizePriorityType(getVal('type'));
  const { rating, reviews } = parseRatingAndReviews(getVal('rating'), getVal('reviews'));
  const {
    website,
    websiteLabel,
    websiteTags,
    extractedYoutubeSubs,
    extractedIgFollowers,
    extractedInstagramUrl,
    extractedGapSummary,
  } = normalizeWebsiteField(getVal('website'));
  const { instagramFollowers, youtubeSubscribers } = parseSocialStatusCell(
    getVal('instagramFollowers') || extractedIgFollowers,
    getVal('youtubeSubscribers') || extractedYoutubeSubs
  );

  const mappedTags = getVal('tags')
    ? getVal('tags').split(',').map((t) => t.trim()).filter(Boolean)
    : [];
  const tags = [...new Set([...mappedTags, priorityTag, ...websiteTags].filter(Boolean))].slice(0, 10);

  const businessType = getVal('businessType');
  const city = getVal('city');
  const rawSummary = getVal('summary');
  const summary = rawSummary || (extractedGapSummary
    ? `${businessType ? `${businessType} — ` : ''}${extractedGapSummary}`
    : '');
  const ownerName = getVal('ownerName');
  const instagram = getVal('instagram') || extractedInstagramUrl;
  const leadOrigin = getVal('leadOrigin') || options.defaultLeadOrigin || '';
  const source = getVal('source') || options.defaultSource || 'Website';
  const status = getVal('status') || options.defaultStatus || 'New';

  let extractedWaMessage = extractWhatsAppMessageValue(getVal('whatsappMessage'));
  if (!extractedWaMessage) {
    for (const [colKey, colVal] of Object.entries(row)) {
      if (
        colKey !== mapping.whatsappMessage &&
        colKey !== mapping.mobile &&
        !/(mobile|phone|number|contact)/i.test(colKey) &&
        /(whatsapp|wa\b|first.*message)/i.test(colKey)
      ) {
        const candidate = extractWhatsAppMessageValue(colVal);
        if (candidate) {
          extractedWaMessage = candidate;
          break;
        }
      }
    }
  }
  const hasExplicitWa = Boolean(extractedWaMessage);
  const baseLeadForKit = {
    name,
    ownerName,
    businessType,
    city,
    address: getVal('address'),
    source,
    website: website || websiteLabel,
    socials: {
      rating,
      reviews,
      instagram,
      instagramFollowers,
      youtubeSubscribers,
      summary,
      whatToBuild: getVal('whatToBuild'),
    },
  };

  let whatsappMessage = extractedWaMessage;
  let whatsappMessageGujarati = '';
  let leadFacts = getVal('leadFacts');
  let whatToBuild = getVal('whatToBuild');
  let callScriptEnglish = getVal('callScriptEnglish');
  let callScriptGujarati = getVal('callScriptGujarati');
  let callScript = getVal('callScript') || callScriptEnglish || callScriptGujarati;

  if (options.autoGenerateWhatsAppPitch) {
    if (!whatsappMessage) {
      whatsappMessage = buildPersonalizedWhatsAppPitch(baseLeadForKit, 'english');
    }
    whatsappMessageGujarati = buildPersonalizedWhatsAppPitch(baseLeadForKit, 'gujarati');

    if (!leadFacts || !whatToBuild || !callScriptEnglish || !callScriptGujarati) {
      const kit = buildDefaultCallingKit(baseLeadForKit);
      if (!leadFacts) leadFacts = kit.leadFacts;
      if (!whatToBuild) whatToBuild = kit.whatToBuild;
      if (!callScriptEnglish) callScriptEnglish = kit.callScriptEnglish;
      if (!callScriptGujarati) callScriptGujarati = kit.callScriptGujarati;
      if (!callScript) callScript = kit.callScriptGujarati || kit.callScriptEnglish || kit.callScript;
    }
  }

  const doc = {
    name,
    ownerName,
    mobile: cleanDigits,
    source,
    leadOrigin,
    type,
    status,
    businessType,
    city,
    address: getVal('address'),
    mapsUrl: getVal('mapsUrl'),
    website,
    tags,
    socials: {
      rating,
      reviews,
      instagram,
      instagramFollowers,
      facebook: getVal('facebook'),
      youtube: getVal('youtube'),
      youtubeSubscribers,
      linkedin: getVal('linkedin'),
      summary,
      whatsappMessage,
      whatsappMessageGujarati,
      leadFacts,
      whatToBuild,
      callScript,
      callScriptEnglish,
      callScriptGujarati,
      emails: getVal('emails'),
    },
    _previewMeta: {
      rawWebsiteStatus: websiteLabel,
      hasExplicitWa,
    },
  };

  if (options.defaultDepartment) {
    doc.department = options.defaultDepartment;
  }

  return doc;
}

export function stripPreviewMetadata(doc) {
  if (!doc || typeof doc !== 'object') return doc;
  const payload = { ...doc };
  delete payload._previewMeta;
  return payload;
}

export function getCapturedFieldCoverage(leads = []) {
  const total = leads.length;
  if (total === 0) return [];
  const count = (fn) => leads.filter(fn).length;
  return [
    { label: 'Name', count: count((l) => Boolean(l.name)), total },
    { label: 'Mobile', count: count((l) => Boolean(l.mobile)), total },
    { label: 'Priority', count: count((l) => Boolean(l.type)), total },
    { label: 'Category', count: count((l) => Boolean(l.businessType)), total },
    { label: 'City', count: count((l) => Boolean(l.city)), total },
    { label: 'Owner', count: count((l) => Boolean(l.ownerName)), total },
    { label: 'Rating/Reviews', count: count((l) => Boolean(l.socials?.rating || l.socials?.reviews)), total },
    { label: 'IG Followers', count: count((l) => Boolean(l.socials?.instagramFollowers)), total },
    { label: 'YT Subs', count: count((l) => Boolean(l.socials?.youtubeSubscribers)), total },
    { label: 'Instagram URL', count: count((l) => Boolean(l.socials?.instagram)), total },
    { label: 'Maps URL', count: count((l) => Boolean(l.mapsUrl)), total },
    { label: 'Website Status', count: count((l) => Boolean(l.website || l._previewMeta?.rawWebsiteStatus)), total },
    { label: 'Pitch Angle', count: count((l) => Boolean(l.socials?.summary)), total },
    { label: 'WhatsApp Pitch', count: count((l) => Boolean(l.socials?.whatsappMessage)), total },
    { label: 'Lead Facts', count: count((l) => Boolean(l.socials?.leadFacts)), total },
    { label: 'What We Build', count: count((l) => Boolean(l.socials?.whatToBuild)), total },
    { label: 'Script (English)', count: count((l) => Boolean(l.socials?.callScriptEnglish || l.socials?.callScript)), total },
    { label: 'Script (Gujarati)', count: count((l) => Boolean(l.socials?.callScriptGujarati)), total },
  ].filter((item) => item.count > 0 || item.label === 'Name' || item.label === 'Mobile');
}
