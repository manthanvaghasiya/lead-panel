export const DEFAULT_PORTFOLIO_LIBRARY = {
  agencyUrl: 'https://webiox.tech/',
  portfolioUrl: 'https://manthan.webiox.tech/',
  categories: [
    {
      key: 'self-drive',
      label: 'Self-Drive & Car Rental Booking',
      keywords: ['self-drive', 'self drive', 'car rental', 'rental car', 'rent a car', 'wedding car', 'cab rental', 'fleet rental'],
      links: [
        { title: 'Self-Drive Booking Demo', url: 'https://sites.google.com/d/10VH5fFJLPF-705EPy6ivE2WqmObidyIS/p/1FWoHiKkGH08dQB5jCuS3D5dRDyN-i2Zl/edit', isOwn: true },
        { title: 'Hariram Cars (Live Automobile)', url: 'https://hariramcars.com', isOwn: true },
        { title: 'Sadguru Car Surat (Live Automobile)', url: 'https://sadgurucarsurat.com', isOwn: true },
      ],
    },
    {
      key: 'automotive',
      label: 'Car Dealers, Self-Drive & Auto CRM',
      keywords: ['car', 'auto', 'motor', 'showroom', 'vehicle', 'self-drive', 'car rental', 'driving', 'garage', 'insurance'],
      links: [
        { title: 'Hariram Cars (Live Showroom)', url: 'https://hariramcars.com/', isOwn: true },
        { title: 'Sadguru Car Surat (Live Inventory)', url: 'https://sadgurucarsurat.com/inventory', isOwn: true },
        { title: 'Showroom Accounting & CRM', url: 'https://accounting.hariramcars.com/login', isOwn: true },
        { title: 'Royal Drive Luxury Reference', url: 'https://www.royaldrive.in/', isOwn: false },
      ],
    },
    {
      key: 'astrology',
      label: 'Astrology, Tarot, Vastu & Spiritual',
      keywords: ['astro', 'vastu', 'vaastu', 'tarot', 'jyotish', 'numerology', 'horoscope', 'kundli', 'pandit', 'spiritual'],
      links: [
        { title: 'Pujya Shree Raghu Dada', url: 'https://www.pujyashreeraghudada.com/', isOwn: true },
        { title: 'Surabhi Astrology', url: 'https://www.surabhiastrology.com/', isOwn: false },
        { title: 'Beyond Tarot by Bharti', url: 'https://www.beyondtarotbybharti.com/', isOwn: false },
      ],
    },
    {
      key: 'fashion',
      label: 'Bridal, Saree, Jewellery, Mehendi & Apparel',
      keywords: ['bridal', 'saree', 'ethnic', 'boutique', 'fashion', 'textile', 'garment', 'lehenga', 'closet', 'wear', 'apparel', 'kids', 'jewellery', 'jewelry', 'gold', 'mehendi', 'mehndi', 'rental wear'],
      links: [
        { title: 'Jisha Label', url: 'https://jishalabel.com/', isOwn: false },
        { title: 'Chaaya Fashion', url: 'https://chaaya.microlevelsolution.com/', isOwn: false },
        { title: 'Kidsty Store', url: 'https://kidsty.in/', isOwn: false },
        { title: 'Julie Epis', url: 'https://julie-epis.fr/', isOwn: false },
      ],
    },
    {
      key: 'ecommerce',
      label: 'E-Commerce, Granite, Marble, Cosmetics & Retail',
      keywords: ['cosmetic', 'beauty', 'shop', 'store', 'ecommerce', 'e-commerce', 'retail', 'wholesale', 'ceramic', 'tile', 'marble', 'granite', 'quartz', 'stone', 'fabustone', 'sport', 'wine'],
      links: [
        { title: 'FineWine Cosmetics', url: 'https://finewine-cosmetics.com/', isOwn: false },
        { title: 'BrightSport', url: 'https://brightsport.com', isOwn: false },
        { title: 'Huggler', url: 'https://huggler.in/', isOwn: false },
        { title: 'RodeoWerkz', url: 'https://rodeowerkz.com/', isOwn: false },
      ],
    },
    {
      key: 'services',
      label: 'Interiors, Modular Kitchen, Solar, Overseas, Events & Real Estate',
      keywords: ['wedding', 'mandap', 'banquet', 'event', 'property', 'real estate', 'estate', 'interior', 'architect', 'modular', 'kitchen', 'furniture', 'turnkey', 'decor', 'solar', 'overseas', 'study abroad', 'visa', 'ielts', 'handyman', 'clinic', 'hospital', 'education', 'academy'],
      links: [
        { title: 'Webiox Agency', url: 'https://webiox.tech/', isOwn: true },
        { title: 'Manthan Portfolio', url: 'https://manthan.webiox.tech/', isOwn: true },
        { title: 'Mr. Pal Global', url: 'https://mrpal.ch/en/', isOwn: false },
        { title: 'Service Booking Demo', url: 'https://demo.webdigify.com/WP01/WP005_handyman/', isOwn: false },
      ],
    },
  ],
};

const PORTFOLIO_STORAGE_KEY = 'webiox_portfolio_library_v1';

export function getCachedPortfolioLibrary() {
  const defaultSelfDrive = DEFAULT_PORTFOLIO_LIBRARY.categories.find((c) => c.key === 'self-drive');
  const defaultByKey = new Map(DEFAULT_PORTFOLIO_LIBRARY.categories.map((c) => [c.key, c]));
  try {
    const raw = localStorage.getItem(PORTFOLIO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.categories) && parsed.categories.length > 0) {
        let categories = parsed.categories.map((cat) => {
          const def = defaultByKey.get(cat.key);
          if (!def) return cat;
          const baseKw = cat.key === 'automotive'
            ? (cat.keywords || []).filter((kw) => String(kw).toLowerCase() !== 'rental')
            : (cat.keywords || []);
          const mergedKw = [...new Set([...baseKw, ...(def.keywords || [])])];
          return { ...cat, keywords: mergedKw };
        });
        if (!categories.some((c) => c.key === 'self-drive') && defaultSelfDrive) {
          categories = [defaultSelfDrive, ...categories];
        }
        return { ...parsed, categories };
      }
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_PORTFOLIO_LIBRARY;
}

export function setCachedPortfolioLibrary(library) {
  if (!library || !Array.isArray(library.categories)) return;
  try {
    localStorage.setItem(PORTFOLIO_STORAGE_KEY, JSON.stringify(library));
  } catch {
    // ignore storage errors
  }
}

export function getMatchingPortfolioLinks(businessType = '', source = '', summary = '', customLibrary = null) {
  const lib = customLibrary || getCachedPortfolioLibrary();
  const text = `${businessType || ''} ${source || ''} ${summary || ''}`.toLowerCase();

  let matchedCategory = null;
  for (const cat of lib.categories || []) {
    if (Array.isArray(cat.keywords) && cat.keywords.some((kw) => text.includes(String(kw).toLowerCase()))) {
      matchedCategory = cat;
      break;
    }
  }

  const hasExactNicheMatch = Boolean(matchedCategory && Array.isArray(matchedCategory.links) && matchedCategory.links.length > 0);
  if (!matchedCategory) {
    matchedCategory = (lib.categories || []).find((c) => c.key === 'services') || (lib.categories || [])[0];
  }

  return {
    agencyUrl: lib.agencyUrl || DEFAULT_PORTFOLIO_LIBRARY.agencyUrl,
    portfolioUrl: lib.portfolioUrl || DEFAULT_PORTFOLIO_LIBRARY.portfolioUrl,
    categoryLabel: matchedCategory?.label || 'Web & CRM',
    links: Array.isArray(matchedCategory?.links) ? matchedCategory.links : [],
    hasExactNicheMatch,
  };
}

export function mergeNicheLinksIntoLibrary(nicheName = '', rawUrls = []) {
  const cleanNiche = String(nicheName || '').trim();
  if (!cleanNiche) return null;
  const urls = (Array.isArray(rawUrls) ? rawUrls : [rawUrls])
    .map((u) => {
      const s = String(u || '').trim();
      if (!s) return '';
      return /^https?:\/\//i.test(s) ? s : `https://${s}`;
    })
    .filter(Boolean);
  if (urls.length === 0) return null;

  const lib = getCachedPortfolioLibrary();
  const categories = Array.isArray(lib.categories) ? lib.categories.map((c) => ({ ...c, keywords: [...(c.keywords || [])], links: [...(c.links || [])] })) : [];
  const lowerNiche = cleanNiche.toLowerCase();
  const keySlug = lowerNiche.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'custom';
  const tokens = lowerNiche.split(/[\s,/&|]+/).map((t) => t.trim()).filter((t) => t.length >= 3);
  const keywords = [...new Set([lowerNiche, ...tokens])].slice(0, 12);

  let targetCat = categories.find((c) => c.key === keySlug || (c.keywords || []).some((k) => String(k).toLowerCase() === lowerNiche));
  if (!targetCat) {
    targetCat = {
      key: keySlug,
      label: cleanNiche,
      keywords,
      links: [],
    };
    categories.unshift(targetCat);
  } else {
    targetCat.keywords = [...new Set([...(targetCat.keywords || []), ...keywords])].slice(0, 25);
  }

  urls.forEach((url) => {
    if (!targetCat.links.some((l) => String(l.url || '').toLowerCase() === url.toLowerCase())) {
      let hostTitle = url.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0];
      targetCat.links.unshift({ title: `${cleanNiche} Reference (${hostTitle})`, url, isOwn: false });
    }
  });

  const nextLib = { ...lib, categories };
  setCachedPortfolioLibrary(nextLib);
  return nextLib;
}
