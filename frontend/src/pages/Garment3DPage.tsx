import { useGarmentProducts } from '../hooks/useGarmentProducts';
import React, { FormEvent, useState } from 'react';
import { GarmentImageSet, GarmentType } from '../api/garment3d';
import { GarmentGenerationProgress } from '../components/GarmentGenerationProgress';
import { GarmentFiles, GarmentImageInputs } from '../components/GarmentImageInputs';
import { SizeChartPanel } from '../components/SizeChartPanel';
import { useGarmentGeneration } from '../hooks/useGarmentGeneration';
import { GarmentSize, getGarmentSizeProfile, SizeRegion } from '../data/sizeCharts';
import { Garment360Viewer } from '../viewer/Garment360Viewer';
import { buildGarmentAnnotations } from '../viewer/garmentAnnotations';
import { Product } from '../data/mockProducts';
import { customGarmentStorage } from '../services/customGarmentStorage';
import { favoriteStorage } from '../services/favoriteStorage';

const GARMENT_TYPE_LABELS: Record<string, string> = {
  tshirt: 'Áo thun (T-shirt)',
  shirt: 'Áo sơ mi (Shirt)',
  jacket: 'Áo khoác (Jacket)',
  pants: 'Quần dài (Pants)',
  skirt: 'Chân váy (Skirt)',
  dress: 'Đầm/Váy liền (Dress)',
};

export interface Garment3DPageProps {
  onNavigateTryOn?: () => void;
  onSelectProductForTryOn?: (product: Product, size?: string) => void;
}

async function persistentPreview(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Cannot prepare garment preview');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.82);
  } finally {
    bitmap.close();
  }
}

export const Garment3DPage: React.FC<Garment3DPageProps> = ({
  onNavigateTryOn,
  onSelectProductForTryOn,
}) => {
  const [files, setFiles] = useState<GarmentFiles>({});
  const [sizeRegion, setSizeRegion] = useState<SizeRegion>('asia');
  const [selectedSize, setSelectedSize] = useState<GarmentSize>('M');
  const [customName, setCustomName] = useState<string>('');
  const [customerCharts, setCustomerCharts] = useState<Record<string, Record<string, string>>>({});
  const [chartProductId, setChartProductId] = useState('');
  const { products } = useGarmentProducts();
  const customerMeasurements = customerCharts[selectedSize] || {};
  const [addedToWardrobe, setAddedToWardrobe] = useState<boolean>(false);
  const [actionNotice, setActionNotice] = useState<string>('');
  const { job, generation, error, submitting, submit, reset } = useGarmentGeneration();

  const resolvedGarmentType: GarmentType =
    (generation?.garment?.garment_type as GarmentType) || 'tshirt';

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!files.front) return;
    setAddedToWardrobe(false);
    setActionNotice('');
    void submit(files as GarmentImageSet, {
      garmentType: 'auto',
    });
  };

  const startAgain = () => {
    reset();
    setFiles({});
    setSizeRegion('asia');
    setSelectedSize('M');
    setCustomName('');
    setCustomerCharts({});
    setChartProductId('');
    setAddedToWardrobe(false);
    setActionNotice('');
  };

  const createProductPayload = async (): Promise<Product | null> => {
    if (!generation?.assets?.glb_url) return null;
    const templateConfig: Record<string, { garmentId: string; category: Product['category'] }> = {
      tshirt: { garmentId: 'mpfb-tshirt', category: 't_shirt' },
      shirt: { garmentId: 'mh-polo-shirt', category: 'shirt' },
      pants: { garmentId: 'mpfb-pants', category: 'pants' },
      skirt: { garmentId: 'mpfb-pants', category: 'pants' },
      dress: { garmentId: 'mpfb-tshirt', category: 'dress' },
      jacket: { garmentId: 'mpfb-aotest-hoodie', category: 'jacket' },
    };
    const resolved = templateConfig[resolvedGarmentType] || templateConfig.tshirt;
    const cat = resolved.category;
    const targetGarmentId = resolved.garmentId;
    const referenceProduct = products.find((product) => product.id === chartProductId && !product.isCustom);
    const label = GARMENT_TYPE_LABELS[resolvedGarmentType] || 'Trang phục';
    const name = customName.trim() || `${label} 3D tự tạo`;

    // The local reconstruction thumbnail contains the segmented garment and
    // transparency. The normalized front image still contains its backdrop.
    const textureUrl = generation.assets.thumbnail_url
      || (files.front ? await persistentPreview(files.front) : '/images/mpfb-tshirt.svg');

    return {
      id: `custom-${Date.now()}`,
      name,
      category: cat,
      categoryLabel: label,
      tagline: 'Chuyển đổi từ ảnh 2D • Mượn xác MakeHuman chuẩn giải phẫu',
      price: '0',
      material: 'Vải số hóa 3D • Phom MakeHuman',
      imageUrl: textureUrl,
      customGlbUrl: generation.assets.glb_url,
      customTextureUrl: textureUrl,
      garmentId: targetGarmentId,
      gender: 'unisex',
      sizes: referenceProduct?.sizes || (Object.keys(customerCharts).length
        ? Object.keys(customerCharts)
        : ['S', 'M', 'L', 'XL']),
      colors: [{ name: 'Màu từ ảnh', hex: '#00f0ff' }],
      chartProductId: referenceProduct?.id,
      sizeChart: !referenceProduct && Object.keys(customerCharts).length
        ? Object.fromEntries(Object.entries(customerCharts).map(([size, values]) => [
            size, Object.fromEntries(Object.entries(values)
              .filter(([, value]) => value.trim()).map(([key, value]) => [key, Number(value)])),
          ]))
        : undefined,
      fittingMode: 'body_refit',
      isCustom: true,
      isNew: true,
      collection: 'Tự tạo từ ảnh',
    };
  };

  const handleAddToWardrobe = async () => {
    const customProduct = await createProductPayload();
    if (!customProduct) return;
    customGarmentStorage.saveCustomGarment(customProduct);
    favoriteStorage.addFavorite(customProduct.id);
    setAddedToWardrobe(true);
    setActionNotice('✨ Đã thêm vào Tủ đồ thử thành công! Bạn có thể vào phòng Thử đồ để mặc.');
  };

  const handleTryOnNow = async () => {
    const customProduct = await createProductPayload();
    if (!customProduct) return;
    customGarmentStorage.saveCustomGarment(customProduct);
    favoriteStorage.addFavorite(customProduct.id);
    if (onSelectProductForTryOn) {
      onSelectProductForTryOn(customProduct, selectedSize);
    } else if (onNavigateTryOn) {
      onNavigateTryOn();
    }
  };

  const sizeProfiles = getGarmentSizeProfile(resolvedGarmentType, sizeRegion);
  const selectedProfile = sizeProfiles?.[selectedSize];
  const mediumProfile = sizeProfiles?.M;
  const sizeScale: [number, number, number] = selectedProfile && mediumProfile ? [
    selectedProfile.widthCm / mediumProfile.widthCm,
    selectedProfile.lengthCm / mediumProfile.lengthCm,
    selectedProfile.widthCm / mediumProfile.widthCm,
  ] : [1, 1, 1];

  return (
    <div className="g3d-app">
      <header className="g3d-hero">
        <div>
          <span className="g3d-hero__pill">Garment 3D Studio</span>
          <h1>Biến ảnh trang phục thành mô hình 3D</h1>
          <p>
            Tải lên từ một đến bốn góc ảnh. Hệ thống tự động tách nền, nhận diện loại trang phục
            và tạo mesh 3D có thể xem 360° ngay trên trình duyệt và thử đồ trực tiếp trên người mẫu.
          </p>
        </div>
        <div className="g3d-hero__orb" aria-hidden="true">360°</div>
      </header>

      <form className="g3d-form" onSubmit={onSubmit}>
        <GarmentImageInputs files={files} onChange={setFiles} disabled={submitting || !!job} />
        {!job && (
          <div className="g3d-submit-row">
            <p>Hệ thống tự động tách nền, nhận diện loại trang phục và tạo mesh 3D.</p>
            <button
              className="g3d-button g3d-button--primary"
              type="submit"
              disabled={!files.front || submitting}
            >
              {submitting ? 'Đang phân tích & tải ảnh…' : 'Tạo mô hình 3D (Tự động nhận diện)'}
            </button>
          </div>
        )}
      </form>

      {job && !generation && <GarmentGenerationProgress job={job} />}
      {error && (
        <div className="g3d-alert" role="alert">
          <p>{error}</p>
          <button className="g3d-button g3d-button--secondary" type="button" onClick={startAgain}>
            Thử lại
          </button>
        </div>
      )}
      {generation?.assets && (
        <section className="g3d-panel g3d-result">
          <div className="g3d-section-heading">
            <div>
              <span className="g3d-eyebrow">
                Tự động nhận diện: {GARMENT_TYPE_LABELS[resolvedGarmentType] || resolvedGarmentType}
              </span>
              <h2>Mô hình 3D của bạn</h2>
            </div>
          </div>
          {generation.assets.thumbnail_url && (
            <figure className="g3d-processed-preview">
              <img src={generation.assets.thumbnail_url} alt="Trang phục sau khi tách nền" />
              <figcaption>Kết quả tách nền dùng để dựng mesh</figcaption>
            </figure>
          )}
          <Garment360Viewer
            modelUrl={generation.assets.glb_url}
            thumbnailUrl={generation.assets.thumbnail_url}
            scale={sizeScale}
            annotations={buildGarmentAnnotations(
              resolvedGarmentType,
              generation.garment?.landmarks,
            )}
          />

          {/* CỤM HÀNH ĐỘNG THỬ ĐỒ 3D (ADD VÀO TỦ ĐỒ HOẶC THỬ NGAY TRÊN MODEL) */}
          <div className="g3d-tryon-action-card">
            <div className="g3d-tryon-header">
              <div>
                <span className="g3d-tryon-badge">✨ Sẵn Sàng Thử Đồ</span>
                <h3 className="g3d-tryon-heading">Đưa trang phục vào Phòng Thử Đồ 3D</h3>
                <p className="g3d-tryon-subtext">
                  Mô hình 3D đã được số hóa thành công. Bạn có thể thêm vào Tủ đồ thử hoặc mặc trực tiếp lên người mẫu 3D ngay lập tức!
                </p>
              </div>
            </div>

            <div className="g3d-name-input-row">
              <span className="g3d-name-input-label">Tên trang phục:</span>
              <input
                type="text"
                className="g3d-custom-name-input"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder={`Ví dụ: ${GARMENT_TYPE_LABELS[resolvedGarmentType] || 'Áo thun'} của tôi`}
              />
            </div>

            <label style={{ display: 'block', marginTop: '1rem' }}>
              Bảng size sản phẩm tham khảo
              <select value={chartProductId} onChange={(event) => setChartProductId(event.target.value)}>
                <option value="">Tự nhập hoặc dùng bảng chung</option>
                {products.filter((product) => !product.isCustom && product.sizeChart &&
                  product.category === (resolvedGarmentType === 'tshirt' ? 't_shirt' : resolvedGarmentType))
                  .map((product) => <option key={product.id} value={product.id}>{product.brand} · {product.name}</option>)}
              </select>
            </label>
            {!chartProductId && <fieldset style={{ margin: '1rem 0', padding: '0.75rem' }}>
              <legend>Số đo trang phục size {selectedSize} (cm, tùy chọn)</legend>
              <p>Nhập số đo thành phẩm. Để trống tất cả để dùng bảng size chung theo loại.</p>
              {(resolvedGarmentType === 'pants' || resolvedGarmentType === 'skirt'
                ? [['waist', 'Vòng eo'], ['hip', 'Vòng hông']]
                : [['bust', 'Vòng ngực'], ['waist', 'Vòng eo'], ['shoulder', 'Rộng vai']]
              ).map(([key, label]) => (
                <label key={key} style={{ display: 'block', marginBottom: '0.5rem' }}>
                  {label}{' '}
                  <input type="number" min="1" step="0.1" value={customerMeasurements[key] || ''}
                    onChange={(event) => setCustomerCharts((previous) => {
                      const values = { ...(previous[selectedSize] || {}), [key]: event.target.value };
                      const next = { ...previous };
                      if (Object.values(values).some((value) => value.trim())) next[selectedSize] = values;
                      else delete next[selectedSize];
                      return next;
                    })} />
                </label>
              ))}
            </fieldset>}
            <div className="g3d-tryon-buttons">
              <button
                type="button"
                className={`g3d-btn-add-wardrobe ${addedToWardrobe ? 'added' : ''}`}
                onClick={handleAddToWardrobe}
              >
                <span>{addedToWardrobe ? '✓ Đã thêm vào Tủ đồ thử' : '✨ Thêm vào tủ đồ thử'}</span>
              </button>
              <button
                type="button"
                className="g3d-btn-tryon-now"
                onClick={handleTryOnNow}
              >
                <span>👗 Thử ngay trên Model 3D ⮞</span>
              </button>
            </div>

            {actionNotice && (
              <div className="g3d-tryon-notice">
                {actionNotice}
              </div>
            )}
          </div>

          <SizeChartPanel
            garmentType={resolvedGarmentType}
            region={sizeRegion}
            size={selectedSize}
            onRegionChange={setSizeRegion}
            onSizeChange={setSelectedSize}
          />
          {generation.garment && (
            <section className="g3d-measurements" aria-labelledby="garment-measurements-title">
              <div className="g3d-section-heading">
                <div>
                  <span className="g3d-eyebrow">
                    {generation.garment.fit_ready ? 'Sẵn sàng ghép body' : 'Kích thước tham chiếu'}
                  </span>
                  <h3 id="garment-measurements-title">Thông số trang phục</h3>
                </div>
              </div>
              <div className="g3d-measurement-grid">
                {Object.entries(generation.garment.measurements).map(([name, measurement]) => (
                  <article key={name} className="g3d-measurement-card">
                    <span>{name.replaceAll('_', ' ')}</span>
                    <strong>
                      {measurement.value_cm !== null
                        ? `${measurement.value_cm.toFixed(1)} cm`
                        : `${measurement.value_px.toFixed(0)} px`}
                    </strong>
                    <small>Độ tin cậy {Math.round(measurement.confidence * 100)}%</small>
                  </article>
                ))}
              </div>
            </section>
          )}
          <div className="g3d-result__footer">
            <p>Kéo để xoay 360°, cuộn hoặc chụm để zoom.</p>
            <div className="g3d-downloads">
              <a className="g3d-button g3d-button--primary" href={generation.assets.glb_url} download>
                Tải GLB
              </a>
              {generation.assets.metadata_url && (
                <a
                  className="g3d-button g3d-button--secondary"
                  href={generation.assets.metadata_url}
                  download
                >
                  Tải thông số JSON
                </a>
              )}
            </div>
            <button className="g3d-button g3d-button--secondary" type="button" onClick={startAgain}>
              Tạo mô hình khác
            </button>
          </div>
        </section>
      )}
    </div>
  );
};

export default Garment3DPage;
