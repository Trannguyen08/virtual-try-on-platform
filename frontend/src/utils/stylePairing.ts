import { Product } from '../data/mockProducts';

export interface StylePairingResult {
  score: number; // 0 - 100
  tag: string;
  reason: string;
  isRecommended: boolean;
}

export type GarmentSlot = 'top' | 'bottom' | 'dress';

export function getProductSlot(product: Product): GarmentSlot {
  if (product.category === 'dress') return 'dress';
  if (product.category === 'pants') return 'bottom';
  return 'top';
}

/**
 * Trích xuất màu sắc chính từ sản phẩm
 */
function extractColorFamily(product: Product): string {
  const text = `${product.name} ${product.colors?.map((c) => c.name).join(' ') || ''}`.toLowerCase();
  if (text.includes('đen') || text.includes('black') || text.includes('obsidian')) return 'black';
  if (text.includes('trắng') || text.includes('white') || text.includes('chalk')) return 'white';
  if (text.includes('xám') || text.includes('grey') || text.includes('gray')) return 'gray';
  if (text.includes('navy') || text.includes('xanh đen') || text.includes('xanh midnight')) return 'navy';
  if (text.includes('be') || text.includes('beige') || text.includes('kem') || text.includes('silk')) return 'beige';
  if (text.includes('olive') || text.includes('rêu') || text.includes('xanh lá')) return 'olive';
  if (text.includes('hồng') || text.includes('pink')) return 'pink';
  if (text.includes('xanh dương') || text.includes('blue')) return 'blue';
  return 'neutral';
}

/**
 * Tính điểm phối đồ AI Stylist giữa 2 sản phẩm (Áo & Quần)
 */
export function evaluateStylePairing(itemA: Product, itemB: Product): StylePairingResult {
  const slotA = getProductSlot(itemA);
  const slotB = getProductSlot(itemB);

  // Không phối 2 món cùng phân loại (trừ khi là top layer khác, nhưng mặc định top + bottom)
  if (slotA === slotB || slotA === 'dress' || slotB === 'dress') {
    return {
      score: 50,
      tag: 'Cùng phân loại',
      reason: 'Cả hai món đều cùng danh mục, hãy phối giữa Áo và Quần.',
      isRecommended: false,
    };
  }

  const top = slotA === 'top' ? itemA : itemB;
  const bottom = slotA === 'bottom' ? itemA : itemB;

  let baseScore = 80;
  let tag = 'Hài hòa';
  let reason = 'Set đồ cân đối và dễ mặc trong nhiều hoàn cảnh thường ngày.';

  const colorTop = extractColorFamily(top);
  const colorBottom = extractColorFamily(bottom);

  const topName = top.name.toLowerCase();
  const bottomName = bottom.name.toLowerCase();

  // 1. Phối theo Phong cách & Form dáng
  const isPolo = topName.includes('polo');
  const isShirt = top.category === 'shirt' || topName.includes('sơ mi');
  const isTshirt = top.category === 't_shirt' || topName.includes('thun') || topName.includes('tee');
  const isSweater = topName.includes('sweater') || topName.includes('len');

  const isTailored = bottomName.includes('tây') || bottomName.includes('âu') || bottomName.includes('wool');
  const isCargo = bottomName.includes('cargo') || bottomName.includes('túi hộp');
  const isChinos = bottomName.includes('chinos') || bottomName.includes('kaki') || bottomName.includes('harem');

  if (isPolo && (isTailored || isChinos)) {
    baseScore = 96;
    tag = 'Smart Casual';
    reason = 'Áo Polo kết hợp cùng quần âu/chinos tạo diện mạo lịch thiệp, thanh lịch chuẩn quý ông.';
  } else if (isShirt && isTailored) {
    baseScore = 97;
    tag = 'Công Sở Lịch Lãm';
    reason = 'Bộ đôi sơ mi và quần âu là chuẩn mực kinh điển cho môi trường làm việc và sự kiện.';
  } else if (isTshirt && isCargo) {
    baseScore = 95;
    tag = 'Streetwear Năng Động';
    reason = 'Áo thun kết hợp quần cargo túi hộp mang lại phong cách đường phố trẻ trung, cá tính.';
  } else if (isTshirt && (isChinos || isTailored)) {
    baseScore = 92;
    tag = 'Trẻ Trung Tối Giản';
    reason = 'Áo phông kết hợp quần dáng suông tạo vẻ ngoài tối giản Minimalism hiện đại.';
  } else if (isSweater && isTailored) {
    baseScore = 96;
    tag = 'Thu Đông Sang Trọng';
    reason = 'Áo len ấm áp đi cùng quần tây tôn lên vẻ sang trọng, ấm cúng.';
  }

  // 2. Phối theo Nguyên tắc Bảng màu (Color Harmony)
  let colorBonus = 0;
  if ((colorTop === 'white' && colorBottom === 'black') || (colorTop === 'black' && colorBottom === 'white')) {
    colorBonus = 4;
    tag = `${tag} · Tương Phản Kinh Điển`;
    reason += ' Tương phản đen trắng làm nổi bật vóc dáng cơ thể.';
  } else if ((colorTop === 'gray' && colorBottom === 'black') || (colorTop === 'black' && colorBottom === 'gray')) {
    colorBonus = 3;
    tag = `${tag} · Tone Tối Giản`;
    reason += ' Sắc xám và đen phối hợp tạo cảm giác điềm đạm, sang trọng.';
  } else if (colorTop === 'beige' || colorBottom === 'beige') {
    colorBonus = 3;
    tag = `${tag} · Tone Pastel Dịu Mắt`;
    reason += ' Tone màu be nhã nhặn làm set đồ trông mềm mại và bắt mắt.';
  } else if (colorTop === colorBottom && colorTop !== 'neutral') {
    colorBonus = 2;
    tag = `${tag} · Tone-sur-Tone`;
    reason += ' Phối màu đồng điệu giúp tạo hiệu ứng kéo dài chiều cao.';
  }

  const finalScore = Math.min(99, Math.max(65, baseScore + colorBonus));

  return {
    score: finalScore,
    tag,
    reason,
    isRecommended: finalScore >= 88,
  };
}
