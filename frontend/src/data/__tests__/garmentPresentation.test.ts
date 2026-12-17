import { describe, expect, it } from 'vitest';
import { demoProductIllustration, PRODUCT_PRESENTATION, shouldIllustrateMissingDemoImage } from '../garmentPresentation';
import { Product } from '../mockProducts';

function svgFrom(id: string, name: string): string {
  const product: Product = { id, name, category: 'pants', categoryLabel: 'Quần',
    tagline: '', price: '0', material: '', imageUrl: '', gender: 'unisex', sizes: ['M'], colors: [] };
  const dataUrl = demoProductIllustration(product);
  return decodeURIComponent(dataUrl.slice(dataUrl.indexOf(',') + 1));
}

describe('product garment presentation', () => {
  it('TC-WEB-IMG-01 keeps supplied catalog images and illustrates only missing demo images', () => {
    expect(shouldIllustrateMissingDemoImage('[DEMO] Tee', 'demo-tee', 'https://cdn.example/tee.jpg')).toBe(false);
    expect(shouldIllustrateMissingDemoImage('Sideburn Pants', 'fit-123', '/images/sideburn.jpg')).toBe(false);
    expect(shouldIllustrateMissingDemoImage('[DEMO] Tee', 'demo-tee', null)).toBe(true);
    expect(shouldIllustrateMissingDemoImage('Legacy fit product', 'fit-123', '')).toBe(true);
    expect(shouldIllustrateMissingDemoImage('Regular Tee', 'regular-tee', undefined)).toBe(false);
  });

  it('TC-WEB-ASSET-01 binds the three V5 pants to distinct category-compatible templates', () => {
    const assetIds = [
      PRODUCT_PRESENTATION['fit-79b749fb6ffaf9af068fc9be'].asset3dId,
      PRODUCT_PRESENTATION['fit-3b35e788b3516761669a77e3'].asset3dId,
      PRODUCT_PRESENTATION['fit-3b5e22e19c62f625206bb6b8'].asset3dId,
      PRODUCT_PRESENTATION['fit-6c3ac80df8996263122da97a'].asset3dId,
    ];
    expect(new Set(assetIds).size).toBe(assetIds.length);
    expect(assetIds).toEqual(['mh-male-trousers-1', 'mh-female-trousers',
      'mh-jeans-bootcut', 'mh-jeans-straight']);
  });

  it('TC-WEB-ASSET-02 illustrates barrel, bootcut, and wide-leg pants with distinct silhouettes', () => {
    const barrel = svgFrom('barrel', 'Men’s Barrel-Leg Pants');
    const bootcut = svgFrom('bootcut', 'Women’s Bootcut Jeans');
    const wide = svgFrom('wide', 'Sportline Wide Leg Jeans');

    expect(new Set([barrel, bootcut, wide]).size).toBe(3);
    expect(barrel).toContain('343b42');
    expect(wide).toContain('#526579');
  });
});
