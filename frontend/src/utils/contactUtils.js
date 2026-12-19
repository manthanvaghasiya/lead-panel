import { getMatchingPortfolioLinks } from './portfolioLibrary.js';

export const normalizeSinglePhoneDigits = (raw) => {
  if (!raw) return '';
  let digits = String(raw).replace(/\D/g, '');
  if (digits.startsWith('91') && digits.length === 12) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }
  return digits;
};

export const extractMobileNumbers = (mobileStr) => {
  if (!mobileStr) return [];

  const partsByDelimiter = String(mobileStr).split(/[,/&|-]+|\s+and\s+/i);
  const numbers = [];

  partsByDelimiter.forEach((part) => {
    const rawDigits = part.replace(/\D/g, '');

    if (rawDigits.length >= 20) {
      const chunks = rawDigits.match(/.{1,10}/g) || [];
      chunks.forEach((c) => {
        const norm = normalizeSinglePhoneDigits(c);
        if (norm.length >= 10) numbers.push(norm);
      });
    } else {
      const norm = normalizeSinglePhoneDigits(part);
      if (norm.length >= 10) {
        numbers.push(norm);
      }
    }
  });

  return [...new Set(numbers)];
};

export const buildWhatsAppUrl = (mobile, message = '') => {
  if (!mobile) return '';
  const numbers = extractMobileNumbers(mobile);
  const digits = numbers[0] || normalizeSinglePhoneDigits(mobile);
  if (!digits || digits.length < 10) return '';

  const e164 = digits.length === 10 ? `91${digits}` : digits;
  const query = message && String(message).trim()
    ? `?text=${encodeURIComponent(String(message).trim())}`
    : '';
  return `https://wa.me/${e164}${query}`;
};

export const defaultWhatsappMessage = `જય શ્રી કૃષ્ણ, Webiox Digital Solution (https://webiox.tech/) માંથી મંથન. આપણી વાત થઈ હતી એ મુજબ, અમારા પ્રીમિયમ કાર ડીલર પ્રોજેક્ટ્સની ડિટેલ્સ નીચે મુજબ છે.

અમે ટોપ કાર શોરૂમ્સ માટે ડિજિટલ પ્લેટફોર્મ બનાવીએ છીએ, જેથી કસ્ટમર સીધા મોબાઈલમાં જ લાઈવ સ્ટોક જોઈ શકે. તમે અમારા લાઈવ પ્રોજેક્ટ્સ અહીં ચેક કરી શકો છો:

🚘 Hariram Cars: https://hariramcars.com/
🚘 Sadguru Car Surat: https://sadgurucarsurat.com/inventory
📊 Showroom CRM: https://accounting.hariramcars.com/login

સાહેબ, એકવાર શાંતિથી આ શોરૂમની સાઇટ્સ જોજો—એની સ્પીડ અને પ્રીમિયમ લુક ચેક કરજો. તમારા શોરૂમને આવો જ ડિજિટલ લુક આપવો છે. આપના રિપ્લાયની રાહ રહેશે. આભાર!`;

export const getLeadWhatsAppMessage = (lead) => {
  const custom = lead?.socials?.whatsappMessage;
  if (typeof custom === 'string' && custom.trim()) {
    return custom.trim();
  }
  if (lead?.businessType && !/car|auto|motor|showroom|driving|vehicle/i.test(lead.businessType)) {
    return buildPersonalizedWhatsAppPitch(lead);
  }
  return defaultWhatsappMessage;
};

export const openWhatsAppChat = (mobile, message = '') => {
  const url = buildWhatsAppUrl(mobile, message);
  if (!url) return false;
  window.open(url, '_blank', 'noopener,noreferrer');
  return true;
};

export const buildPersonalizedWhatsAppPitch = (lead) => {
  const name = (lead?.name || '').trim() || 'your business';
  const rawOwner = (lead?.ownerName || '').trim();
  let greetingName = `${name} team`;
  if (rawOwner) {
    const cleanedOwner = rawOwner
      .replace(/\/\s*management/i, '')
      .trim();
    if (cleanedOwner && !/^(management|owner|n\/a|na|-)$/i.test(cleanedOwner)) {
      greetingName = cleanedOwner;
    }
  }

  const rating = (lead?.socials?.rating ?? lead?.rating ?? '').toString().trim();
  const reviews = (lead?.socials?.reviews ?? lead?.reviews ?? '').toString().trim();
  const rawIgFollowers = (lead?.socials?.instagramFollowers ?? lead?.instagramFollowers ?? '').toString().trim();
  const igFollowers = /unverified|ig blocked|ig link/i.test(rawIgFollowers) ? '' : rawIgFollowers;
  const website = (lead?.website || '').trim();
  const summary = (lead?.socials?.summary ?? lead?.summary ?? '').toString().trim();
  const businessType = (lead?.businessType || '').trim();
  const source = (lead?.source || '').trim();

  const proofParts = [];
  if (rating && reviews) {
    proofParts.push(`${rating}★ (${reviews} Google reviews)`);
  } else if (reviews) {
    proofParts.push(`${reviews} Google reviews`);
  }
  if (igFollowers) {
    proofParts.push(`${igFollowers} Instagram followers`);
  }

  let siteGap = '';
  const wLower = website.toLowerCase();
  if (!website || /^none\b/i.test(wLower) || wLower === 'no website' || wLower === 'instagram only' || wLower === 'wa group only' || wLower === 'yt only') {
    siteGap = proofParts.length ? ', yet no standalone website' : ' doesn\'t have a standalone website yet';
  } else if (website) {
    siteGap = ` (currently on ${website})`;
  }

  const proofSentence = proofParts.length
    ? `I noticed ${name} has ${proofParts.join(' and ')}${siteGap}.`
    : `I came across ${name}${businessType ? ` (${businessType})` : ''}${siteGap}.`;

  let solutionLine = 'We build fast custom websites & WhatsApp CRM workflows tailored for growth.';
  if (summary) {
    const pitchMatch = summary.match(/pitch\s+(.+)/i);
    if (pitchMatch && pitchMatch[1]) {
      const cleanedPitch = pitchMatch[1].replace(/\.$/, '').trim();
      solutionLine = `We build ${cleanedPitch}.`;
    } else {
      solutionLine = summary.length > 180 ? `${summary.slice(0, 177).trim()}...` : summary;
    }
  }

  const portfolioMatch = getMatchingPortfolioLinks(businessType, source, summary);
  const sampleLinks = (portfolioMatch.links || []).slice(0, 2);
  let demoLine = '';
  if (sampleLinks.length > 0) {
    const ownLinks = sampleLinks.filter((l) => l.isOwn);
    const refLinks = sampleLinks.filter((l) => !l.isOwn);
    const parts = [];
    if (ownLinks.length > 0) {
      parts.push(`Our live work: ${ownLinks.map((l) => l.url).join(' | ')}`);
    }
    if (refLinks.length > 0) {
      parts.push(`Reference style: ${refLinks.map((l) => l.url).join(' | ')}`);
    }
    demoLine = ` ${parts.join(' • ')}`;
  }

  const msg = `Hi ${greetingName}, I'm Manthan from Webiox (${portfolioMatch.agencyUrl}). ${proofSentence} ${solutionLine}${demoLine} Open to a quick 2-min demo?`;
  return msg.length > 980 ? `${msg.slice(0, 977)}...` : msg;
};

export const getOffsetDateStr = (daysOffset = 1) => {
  const d = new Date();
  d.setDate(d.getDate() + Number(daysOffset || 0));
  return d.toISOString().split('T')[0];
};

export const CALL_OUTCOME_PRESETS = [
  {
    label: "Didn't Pick Up",
    note: "Called — no response, try again tomorrow.",
    status: 'Pending',
    type: null,
    days: 1,
  },
  {
    label: 'Call Back Later',
    note: 'Spoke briefly — busy right now, asked for a follow-up call.',
    status: 'Follow-up Letter',
    type: 'Warm',
    days: 1,
  },
  {
    label: 'Sent WhatsApp Details',
    note: 'Shared Webiox demo links & solution details on WhatsApp.',
    status: 'Send Detail',
    type: 'Warm',
    days: 2,
  },
  {
    label: 'Interested (Quote)',
    note: 'Interested in custom website/CRM — requested quote & timeline.',
    status: 'In Process',
    type: 'Hot',
    days: 2,
  },
  {
    label: 'Not Interested',
    note: 'Not looking for a website/CRM right now.',
    status: 'Lost',
    type: 'Lost',
    days: null,
  },
];

export const shouldShowDeptBadge = (userRole, leadDepartment) => {
  if (!leadDepartment) return false;
  if (userRole === 'admin' || userRole === 'oldata') return true;
  if (userRole && leadDepartment === userRole) return false;
  return Boolean(userRole && leadDepartment !== userRole);
};

export const getCleanOwnerName = (ownerName) => {
  if (!ownerName || typeof ownerName !== 'string') return '';
  const trimmed = ownerName.trim();
  if (!trimmed || /^(n\/a|na|none|-|—)$/i.test(trimmed)) return '';
  return trimmed;
};
