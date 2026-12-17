/**
 * Shared utilities for AI Magic Fill image compression, fallback parsing, and form merging.
 */

const PLACEHOLDER_STRINGS = new Set([
  'n/a', 'na', 'none', 'null', 'undefined', 'unknown',
  'not available', 'not mentioned', 'not provided', 'not found', '-', '--', 'nil'
]);

export function cleanExtractedValue(val) {
  if (val === null || val === undefined) return '';
  if (Array.isArray(val)) {
    return val.map(cleanExtractedValue).filter(Boolean).join(', ');
  }
  const str = String(val).trim();
  if (!str || PLACEHOLDER_STRINGS.has(str.toLowerCase())) return '';
  return str;
}

/**
 * Compresses and resizes large images before uploading to stay comfortably under
 * serverless payload limits (4.5 MB on Vercel) while preserving legible OCR text.
 *
 * @param {File|Blob} file
 * @returns {Promise<{ preview: string, base64: string, mimeType: string }>}
 */
export function prepareImageForAI(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const dataUrl = reader.result;
      if (typeof dataUrl !== 'string') {
        return reject(new Error('Invalid image data'));
      }

      const detectedMime = dataUrl.match(/^data:([^;]+);base64,/)?.[1] || file.type || 'image/png';
      const rawBase64 = dataUrl.split(',')[1] || '';

      // Keep crisp small images (< 750 KB) untouched
      if (file.size <= 750 * 1024 && (detectedMime === 'image/jpeg' || detectedMime === 'image/png' || detectedMime === 'image/webp')) {
        return resolve({ preview: dataUrl, base64: rawBase64, mimeType: detectedMime });
      }

      const img = new Image();
      img.onerror = () => {
        // Fallback to raw data URL if canvas decode isn't supported
        resolve({ preview: dataUrl, base64: rawBase64, mimeType: detectedMime });
      };
      img.onload = () => {
        try {
          const maxDim = 1600;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const ratio = Math.min(maxDim / width, maxDim / height);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);

          const compressedUrl = canvas.toDataURL('image/jpeg', 0.85);
          const compressedBase64 = compressedUrl.split(',')[1] || rawBase64;
          resolve({
            preview: compressedUrl,
            base64: compressedBase64,
            mimeType: 'image/jpeg'
          });
        } catch {
          resolve({ preview: dataUrl, base64: rawBase64, mimeType: detectedMime });
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Client-side fallback parser if API fails completely during text extraction.
 */
export function clientHeuristicLeadExtract(text) {
  if (!text || typeof text !== 'string') return {};
  const result = { socials: {} };

  const urls = text.match(/https?:\/\/[^\s<>"]+|www\.[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}[^\s<>"]*/gi) || [];
  for (const rawUrl of urls) {
    const u = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`;
    const lower = u.toLowerCase();
    if (lower.includes('google.com/maps') || lower.includes('maps.google') || lower.includes('maps.app.goo.gl') || lower.includes('goo.gl/maps')) {
      if (!result.mapsUrl) result.mapsUrl = u;
      if (!result.leadOrigin) result.leadOrigin = 'Google Maps';
    } else if (lower.includes('instagram.com')) {
      if (!result.socials.instagram) result.socials.instagram = u;
      if (!result.leadOrigin) result.leadOrigin = /\bad|sponsor/i.test(text) ? 'Instagram Ads' : 'Instagram Save';
    } else if (lower.includes('facebook.com') || lower.includes('fb.com')) {
      if (!result.socials.facebook) result.socials.facebook = u;
    } else if (lower.includes('youtube.com') || lower.includes('youtu.be')) {
      if (!result.socials.youtube) result.socials.youtube = u;
    } else if (lower.includes('linkedin.com')) {
      if (!result.socials.linkedin) result.socials.linkedin = u;
      if (!result.leadOrigin) result.leadOrigin = 'LinkedIn';
    } else if (lower.includes('upwork.com')) {
      if (!result.leadOrigin) result.leadOrigin = 'Upwork';
    } else if (lower.includes('freelancer.com') || lower.includes('freelancer.in')) {
      if (!result.leadOrigin) result.leadOrigin = 'Freelancer Jobs';
    } else if (!lower.includes('wa.me') && !lower.includes('whatsapp.com')) {
      if (!result.website) result.website = u;
    }
  }

  const phones = text.match(/(?:(?:\+91|91|0)[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g) || [];
  if (phones.length > 0) {
    result.mobile = Array.from(new Set(phones.map(p => p.replace(/\D/g, '').slice(-10)))).join(', ');
  }

  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const firstCandidate = lines.find(l => !l.startsWith('http') && !l.startsWith('www.') && !/^[\d+\s\-(),]+$/.test(l));
  if (firstCandidate) result.name = firstCandidate.replace(/\s*·.*$/, '').slice(0, 100);

  return result;
}

const VALID_TYPES = ['Hot', 'Warm', 'Cold', 'Won', 'Lost'];
const VALID_SOURCES = ['Website', 'CRM', 'Website+CRM', 'Other'];
const VALID_STATUSES = ['New', 'Pending', 'In Process', 'Send Detail', 'Follow-up Letter', 'Contacted', 'Won', 'Lost', 'Permanently Lost'];
const VALID_LEAD_ORIGINS = ['LinkedIn', 'Google Maps', 'Gemini Automation', 'Upwork', 'Freelancer Jobs', 'Screenshot', 'Instagram Ads', 'Instagram Save'];

function matchEnumCaseInsensitive(val, validList) {
  const cleaned = cleanExtractedValue(val).toLowerCase();
  if (!cleaned) return '';
  return validList.find(item => item.toLowerCase() === cleaned) || '';
}

/**
 * Safely merges AI-extracted data into existing Lead form state and lists populated fields.
 */
export function mergeMagicFillLeadData(prev, rawData, allowExtendedEnums = false) {
  const data = Array.isArray(rawData) ? (rawData[0] || {}) : (rawData || {});
  const filledFields = [];

  const pick = (val, current, label) => {
    const cleaned = cleanExtractedValue(val);
    if (cleaned) {
      filledFields.push(label);
      return cleaned;
    }
    return current;
  };

  const allowedTypes = allowExtendedEnums ? VALID_TYPES : ['Hot', 'Warm', 'Cold'];
  const allowedStatuses = allowExtendedEnums
    ? VALID_STATUSES
    : ['New', 'Pending', 'In Process', 'Send Detail', 'Follow-up Letter', 'Contacted'];

  const matchedType = matchEnumCaseInsensitive(data.type, allowedTypes);
  if (matchedType) filledFields.push('Type');

  const matchedSource = matchEnumCaseInsensitive(data.source, VALID_SOURCES);
  if (matchedSource) filledFields.push('Ask For');

  const matchedStatus = matchEnumCaseInsensitive(data.status, allowedStatuses);
  if (matchedStatus) filledFields.push('Status');

  const rawOrigin = cleanExtractedValue(data.leadOrigin);
  const matchedOrigin = rawOrigin
    ? (matchEnumCaseInsensitive(rawOrigin, VALID_LEAD_ORIGINS) || rawOrigin)
    : '';
  if (matchedOrigin) filledFields.push('Lead Came From');

  const socialsObj = data.socials && typeof data.socials === 'object' && !Array.isArray(data.socials) ? data.socials : {};

  const nextFormData = {
    ...prev,
    name: pick(data.name, prev.name, 'Business Name'),
    ownerName: pick(data.ownerName, prev.ownerName, 'Owner Name'),
    mobile: pick(data.mobile, prev.mobile, 'Mobile'),
    address: pick(data.address, prev.address, 'Address'),
    mapsUrl: pick(data.mapsUrl, prev.mapsUrl, 'Maps URL'),
    website: pick(data.website, prev.website, 'Website'),
    city: pick(data.city, prev.city, 'City'),
    businessType: pick(data.businessType, prev.businessType, 'Business Type'),
    leadOrigin: matchedOrigin || prev.leadOrigin || '',
    type: matchedType || prev.type,
    source: matchedSource || prev.source,
    status: matchedStatus || prev.status,
    socials: {
      ...(prev.socials || {}),
      instagram: pick(socialsObj.instagram, prev.socials?.instagram || '', 'Instagram'),
      facebook: pick(socialsObj.facebook, prev.socials?.facebook || '', 'Facebook'),
      youtube: pick(socialsObj.youtube, prev.socials?.youtube || '', 'YouTube'),
      linkedin: pick(socialsObj.linkedin, prev.socials?.linkedin || '', 'LinkedIn'),
      ...(allowExtendedEnums ? {
        rating: cleanExtractedValue(socialsObj.rating) || prev.socials?.rating || '',
        reviews: cleanExtractedValue(socialsObj.reviews) || prev.socials?.reviews || '',
        emails: cleanExtractedValue(socialsObj.emails) || prev.socials?.emails || ''
      } : {})
    }
  };

  return { nextFormData, filledFields };
}
