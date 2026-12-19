export const DEFAULT_PORTFOLIO_LIBRARY = {
  agencyUrl: 'https://webiox.tech/',
  portfolioUrl: 'https://manthan.webiox.tech/',
  categories: [
    {
      key: 'automotive',
      label: 'Car Dealers, Self-Drive & Auto CRM',
      keywords: ['car', 'auto', 'motor', 'showroom', 'vehicle', 'self-drive', 'rental', 'driving', 'garage', 'insurance'],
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
      label: 'Bridal, Saree, Ethnic & Apparel',
      keywords: ['bridal', 'saree', 'ethnic', 'boutique', 'fashion', 'textile', 'garment', 'lehenga', 'closet', 'wear', 'apparel', 'kids'],
      links: [
        { title: 'Jisha Label', url: 'https://jishalabel.com/', isOwn: false },
        { title: 'Chaaya Fashion', url: 'https://chaaya.microlevelsolution.com/', isOwn: false },
        { title: 'Kidsty Store', url: 'https://kidsty.in/', isOwn: false },
        { title: 'Julie Epis', url: 'https://julie-epis.fr/', isOwn: false },
      ],
    },
    {
      key: 'ecommerce',
      label: 'E-Commerce, Cosmetics, Sports & Retail',
      keywords: ['cosmetic', 'beauty', 'shop', 'store', 'ecommerce', 'e-commerce', 'retail', 'wholesale', 'ceramic', 'tile', 'marble', 'sport', 'wine'],
      links: [
        { title: 'FineWine Cosmetics', url: 'https://finewine-cosmetics.com/', isOwn: false },
        { title: 'BrightSport', url: 'https://brightsport.com', isOwn: false },
        { title: 'Huggler', url: 'https://huggler.in/', isOwn: false },
        { title: 'RodeoWerkz', url: 'https://rodeowerkz.com/', isOwn: false },
      ],
    },
    {
      key: 'services',
      label: 'Services, Weddings, Real Estate & Corporate',
      keywords: ['wedding', 'mandap', 'banquet', 'event', 'property', 'real estate', 'estate', 'interior', 'architect', 'handyman', 'clinic', 'hospital', 'solar', 'education'],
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
  try {
    const raw = localStorage.getItem(PORTFOLIO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.categories) && parsed.categories.length > 0) {
        return parsed;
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

  if (!matchedCategory) {
    matchedCategory = (lib.categories || []).find((c) => c.key === 'services') || (lib.categories || [])[0];
  }

  return {
    agencyUrl: lib.agencyUrl || DEFAULT_PORTFOLIO_LIBRARY.agencyUrl,
    portfolioUrl: lib.portfolioUrl || DEFAULT_PORTFOLIO_LIBRARY.portfolioUrl,
    categoryLabel: matchedCategory?.label || 'Web & CRM',
    links: Array.isArray(matchedCategory?.links) ? matchedCategory.links : [],
  };
}
