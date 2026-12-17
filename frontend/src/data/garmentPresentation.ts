import { Product } from './mockProducts';

type Presentation = { asset3dId?: string; disable3dAsset?: boolean; imageUrl: string };

// Catalog metadata fallback for existing PostgreSQL rows. The database seed uses
// the same bindings; this keeps older local databases visually consistent until reseeded.
export const PRODUCT_PRESENTATION: Record<string, Presentation> = {
  'coolmate-compact-tee': { asset3dId: 'mpfb-tshirt', imageUrl: '/images/makehuman/toigo_basic_tucked_t-shirt.png' },
  'coolmate-daily-pants': { asset3dId: 'mh-male-trouser', imageUrl: '/images/makehuman/elvs_male_trouser.png' },
  'uniqlo-oxford-shirt': { asset3dId: 'mh-polo-shirt', imageUrl: '/images/makehuman/namuhekam_male_polo_shirt.png' },
  'uniqlo-ultralight-jacket': { asset3dId: 'mpfb-aotest-hoodie', imageUrl: '/images/fit-demo-jacket.svg' },
  'levis-501-original-jeans': { asset3dId: 'mh-jeans-straight', imageUrl: '/images/makehuman/elvs_jeans_straight_leg.png' },
  'levis-511-slim-jeans': { asset3dId: 'mh-wool-pants', imageUrl: '/images/makehuman/toigo_wool_pants.png' },
  'mpfb-tshirt': { asset3dId: 'mh-crude-tshirt-male', imageUrl: '/images/makehuman/elvs_crude_t-shirt_male.png' },
  'mpfb-pants': { asset3dId: 'mh-trouser-chain', imageUrl: '/images/makehuman/elvs_male_trouser_with_chain.png' },
  'coolmate-french-terry-shorts': { asset3dId: 'mh-jeans-shorts', imageUrl: '/images/makehuman/cortu_jeans_shorts.png' },
  'coolmate-flannel-shirt': { asset3dId: 'mh-boho-top', imageUrl: '/images/makehuman/elvs_male_boho_top1.png' },
  'uniqlo-airism-cotton-tee': { asset3dId: 'mh-crude-tshirt-male', imageUrl: '/images/makehuman/elvs_crude_t-shirt_male.png' },
  'uniqlo-smart-ankle-pants': { asset3dId: 'mh-male-trousers-1', imageUrl: '/images/makehuman/mindfront_male_trousers_1.png' },
  'uniqlo-souffle-yarn-sweater': { asset3dId: 'mh-fisherman-sweater', imageUrl: '/images/makehuman/toigo_fisherman_sweater.png' },
  'zara-tailored-wide-leg': { asset3dId: 'mh-harem-pants', imageUrl: '/images/makehuman/toigo_harem_pants.png' },
  'zara-ribbed-camisole': { asset3dId: 'mh-camisole-top', imageUrl: '/images/makehuman/toigo_camisole_top.png' },
  'hm-bootcut-flared-jeans': { asset3dId: 'mh-jeans-bootcut', imageUrl: '/images/makehuman/elvs_jeans_bootcut.png' },
  'zara-corset-crop-top': { asset3dId: 'mh-bodice-top', imageUrl: '/images/makehuman/toigo_bodice-style_top.png' },
  'uniqlo-oversized-oxford-shirt': { asset3dId: 'mh-boho-top', imageUrl: '/images/makehuman/elvs_male_boho_top1.png' },
  'coolmate-streetwear-fleece-hoodie': { asset3dId: 'mpfb-aotest-hoodie', imageUrl: '/images/fit-demo-jacket.svg' },
  'coolmate-active-pro-shorts': { asset3dId: 'mh-jeans-shorts', imageUrl: '/images/makehuman/cortu_jeans_shorts.png' },
  'fit-79b749fb6ffaf9af068fc9be': { asset3dId: 'mh-male-trousers-1', imageUrl: '/images/makehuman/mindfront_male_trousers_1.png' },
  'fit-6c3ac80df8996263122da97a': { asset3dId: 'mh-jeans-straight', imageUrl: '/images/makehuman/elvs_jeans_straight_leg.png' },
  'fit-3b35e788b3516761669a77e3': { asset3dId: 'mh-female-trousers', imageUrl: '/images/makehuman/mindfront_female_trousers_1.png' },
  'fit-3b5e22e19c62f625206bb6b8': { asset3dId: 'mh-jeans-bootcut', imageUrl: '/images/makehuman/elvs_jeans_bootcut.png' },
  'fit-a5f1ac4009f8835d6c236065': { asset3dId: 'mh-polo-shirt', imageUrl: '/images/makehuman/namuhekam_male_polo_shirt.png' },
  'fit-ec95621991b08c7433c7bec6': { asset3dId: 'demo-docas-blazer', imageUrl: '/images/fit-demo-jacket.svg' },
  'fit-be9eb00e0764ae57d614d32b': { asset3dId: 'demo-aylora-long-sleeve', imageUrl: '/images/fashion-fit/aylora-striped-wide-neck-demo.svg' },
  'fit-c2096d8629231cbca9cb13e7': { asset3dId: 'mh-boho-top', imageUrl: '/images/makehuman/elvs_male_boho_top1.png' },
  'fit-8ddf0afd49a97a69088a4faf': { asset3dId: 'demo-propercloth-jacket', imageUrl: '/images/fit-demo-jacket.svg' },
  'fit-a0483b7bfbbddf387581fa93': { asset3dId: 'mh-polo-shirt', imageUrl: '/images/makehuman/namuhekam_male_polo_shirt.png' },
  'fit-8dda388559a8e7f0970d46ab': { asset3dId: 'demo-serathinan-blazer', imageUrl: '/images/fit-demo-jacket.svg' },
  'fit-4f85a6e53a61ea78487037b7': { asset3dId: 'mpfb-tshirt', imageUrl: '/images/makehuman/toigo_basic_tucked_t-shirt.png' },
  // There is no dress template in the current 3D garment catalog. Keep the product
  // image category-correct and prevent the old bodice/top asset from being worn as a dress.
  'zara-floral-summer-dress': { disable3dAsset: true, imageUrl: '/images/fit-demo-dress.svg' },
};

const CATEGORY_FALLBACK: Partial<Record<Product['category'], string>> = {
  t_shirt: '/images/makehuman/elvs_crude_t-shirt_male.png',
  shirt: '/images/makehuman/namuhekam_male_polo_shirt.png',
  dress: '/images/fit-demo-dress.svg',
  jacket: '/images/fit-demo-jacket.svg',
  pants: '/images/makehuman/elvs_male_trouser.png',
  shoes: '/images/acc-cyber-sneaker.svg',
  accessories: '/images/acc-cyber-glasses.svg',
};

export function productFallbackImage(product: Product): string {
  return PRODUCT_PRESENTATION[product.id]?.imageUrl
    || CATEGORY_FALLBACK[product.category]
    || '/images/mpfb-tshirt.svg';
}

/** Keep a catalog product photo when present; draw a demo illustration only as a missing-image fallback. */
export function shouldIllustrateMissingDemoImage(name: string | undefined, id: string, imageUrl: string | null | undefined): boolean {
  return !imageUrl?.trim() && (name?.startsWith('[DEMO] ') === true || id.startsWith('fit-'));
}

/** Product-only vector preview for demo rows whose source photo includes a person or other garments. */
export function demoProductIllustration(product: Product): string {
  const palette = ['#54788a', '#9a6e5a', '#59656f', '#7c6a91', '#617c62', '#a37c45'];
  const hash = [...product.id].reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 7);
  const requestedColor = product.colors?.[0]?.hex;
  const name = product.name.toLocaleLowerCase('vi');
  const inferredColor = /sideburn|brown|nâu/.test(name) ? '#76563e'
    : /washed black|black|đen|barrel/.test(name) ? '#343b42' : palette[hash % palette.length];
  const color = /^#[\da-f]{6}$/i.test(requestedColor || '') ? requestedColor! : inferredColor;
  const patternId = `fabric-${hash.toString(16)}`;
  const striped = /stripe|striped|sọc|graphic|dot/.test(name);
  const wide = /wide|wide-leg|barrel|ống rộng/.test(name);
  const barrel = /barrel/.test(name);
  const bootcut = /bootcut|flare|ống loe/.test(name);
  const shorts = /shorts?|quần short/.test(name);
  const cargo = /cargo|túi hộp/.test(name);
  const denim = /jean|denim/.test(name);
  const longSleeve = product.category === 'jacket' || /shirt|sơ mi|linen|oxford|sweater|len|long sleeve|tay dài/.test(name);
  const wideNeck = /wide.neck|wide neck|cổ rộng/.test(name);
  const fabric = denim ? '#526579' : color;
  const pantsPath = shorts
    ? 'M62 36 Q130 25 198 36 L190 113 L184 165 L138 165 L130 112 L122 165 L76 165 L70 113 Z'
    : barrel
      ? 'M62 36 Q130 25 198 36 L190 110 Q184 150 174 204 L166 286 Q165 296 153 296 L142 296 Q133 296 132 284 L130 176 L126 284 Q125 296 114 296 L101 296 Q89 296 88 284 L82 204 Q72 150 70 110 Z'
      : bootcut
        ? 'M62 36 Q130 25 198 36 L190 113 L177 220 L196 286 Q198 296 185 296 L153 296 Q145 296 142 285 L130 155 L118 285 Q115 296 106 296 L75 296 Q62 296 66 285 L83 220 L70 113 Z'
        : wide
          ? 'M62 36 Q130 25 198 36 L190 113 L178 286 Q177 296 165 296 L145 296 Q137 296 137 285 L130 154 L123 285 Q123 296 112 296 L91 296 Q79 296 78 284 L67 113 Z'
          : 'M62 36 Q130 25 198 36 L190 113 L169 284 Q169 294 158 294 L142 294 Q134 294 133 283 L130 155 L124 283 Q123 294 112 294 L96 294 Q84 294 83 283 L70 113 Z';
  const upperPath = longSleeve
    ? 'M76 46 L108 29 H152 L184 46 L214 62 L240 192 L215 202 L181 123 V282 H79 V123 L45 202 L20 192 L46 62 Z'
    : 'M76 46 L108 29 H152 L184 46 L222 94 L187 116 L169 85 V282 H91 V85 L73 116 L38 94 Z';
  const svg = product.category === 'pants' ? `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 320">
      <defs><filter id="shadow"><feDropShadow dx="0" dy="7" stdDeviation="7" flood-color="#0f172a" flood-opacity=".18"/></filter>
      <linearGradient id="cloth" x2="1"><stop stop-color="${fabric}"/><stop offset=".5" stop-color="${fabric}"/><stop offset="1" stop-color="#263746" stop-opacity=".92"/></linearGradient></defs>
      <g filter="url(#shadow)" stroke="#243746" stroke-width="3" stroke-linejoin="round">
        <path fill="url(#cloth)" d="${pantsPath}"/>
        <path fill="none" d="M65 48 Q130 58 195 48 M130 54 V153" stroke="#dbe5eb" stroke-opacity=".6"/>
        <path fill="none" d="M81 71 h24 v24 M155 71 h24 v24" stroke="#dbe5eb" stroke-opacity=".55"/>
        ${cargo ? '<path fill="none" d="M73 110 h31 v42 H73 Z M156 110 h31 v42 H156 Z" stroke="#dbe5eb" stroke-opacity=".7"/>' : ''}
      </g>
    </svg>` : `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 320">
      <defs><filter id="shadow"><feDropShadow dx="0" dy="7" stdDeviation="7" flood-color="#0f172a" flood-opacity=".18"/></filter>
      <pattern id="${patternId}" width="12" height="12" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="${color}"/><path d="M0 2 H12" stroke="#f3f4f6" stroke-opacity=".75" stroke-width="2"/></pattern></defs>
      <g filter="url(#shadow)" stroke="#263746" stroke-width="3" stroke-linejoin="round">
        <path fill="${striped ? `url(#${patternId})` : color}" d="${upperPath}"/>
        ${product.category === 'jacket' || /blazer|jacket|áo khoác|parka/.test(name)
          ? '<path fill="#e7edf1" fill-opacity=".35" d="M108 34 L130 72 L112 111 L91 55 Z M152 34 L130 72 L148 111 L169 55 Z"/><path d="M130 72 V276" fill="none" stroke="#e7edf1" stroke-opacity=".8"/>'
          : /shirt|sơ mi|polo|linen|oxford/.test(name)
            ? '<path fill="#f1f5f9" d="M108 33 L130 59 L112 89 L96 49 Z M152 33 L130 59 L148 89 L164 49 Z"/><path d="M130 62 V274" fill="none" stroke="#e7edf1" stroke-opacity=".8"/><circle cx="130" cy="111" r="2.5" fill="#f1f5f9" stroke="none"/><circle cx="130" cy="143" r="2.5" fill="#f1f5f9" stroke="none"/><circle cx="130" cy="175" r="2.5" fill="#f1f5f9" stroke="none"/>'
            : `<path d="${wideNeck ? 'M94 39 Q130 76 166 39' : 'M113 37 Q130 63 147 37'}" fill="none" stroke="#e7edf1" stroke-width="8"/>`}
      </g>
    </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function setProductImageFallback(image: HTMLImageElement, product: Product): void {
  const customThumbnail = product.isCustom
    ? product.customGlbUrl?.replace(/\/model\.glb(?:\?.*)?$/, '/thumbnail.png')
    : undefined;
  if (image.dataset.fallbackProductId !== product.id) {
    image.dataset.fallbackProductId = product.id;
    image.dataset.fallbackIndex = '0';
  }
  const fallbacks = [product.imageUrl, customThumbnail, productFallbackImage(product)]
    .filter((url): url is string => Boolean(url) && url !== product.customGlbUrl);
  let index = Number(image.dataset.fallbackIndex || 0);
  while (index < fallbacks.length) {
    const fallback = fallbacks[index++];
    if (new URL(fallback, window.location.href).href === image.src) continue;
    image.dataset.fallbackIndex = String(index);
    image.src = fallback;
    return;
  }
}
