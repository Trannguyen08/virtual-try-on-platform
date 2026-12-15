import { useEffect, useRef, useState } from 'react';
import { evaluateProductFit, type ProductFit } from '../../api/productFitApi';
import type { BodyBuilderJob } from '../../api/bodyBuilderApi';
import type { Product } from '../../data/mockProducts';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  product: Product | null;
  body?: BodyBuilderJob | null;
  currentSize?: string;
  onSelectSize: (size: string) => void;
  onApplyTryOn?: (size: string) => void;
  studio?: boolean;
  assessment?: ProductFit;
  busy?: boolean;
  onEvaluate?: () => void;
  preference?: string;
  onPreferenceChange?: (preference: string) => void;
  onCalculate?: (preference: string, signal: AbortSignal) => Promise<ProductFit>;
}

export function AiSizeAdvisorModal(props: Props) {
  const { isOpen, product, body, currentSize, studio } = props;
  const [savedBodyId, setSavedBodyId] = useState<string>();
  const [preference, setPreference] = useState(props.preference ?? 'regular');
  const [requested, setRequested] = useState(false);
  const [loading, setLoading] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    if (isOpen) {
      activeRequest.current?.abort();
      setPreference(props.preference ?? 'regular');
      setRequested(false);
      setRequest(undefined);
    }
  }, [isOpen, product?.id]);
  useEffect(() => {
    if (isOpen && !studio) {
      try { setSavedBodyId(window.localStorage.getItem('tryon.mpfb.body_id') ?? undefined); }
      catch { setSavedBodyId(undefined); }
    }
  }, [isOpen, studio]);
  const bodyId = body?.body_id || body?.job_id || (!studio ? savedBodyId : undefined);
  const productId = product?.id;
  const selectedSize = currentSize ?? product?.sizes[0];
  const context = [bodyId, productId, selectedSize].join(':');
  const [request, setRequest] = useState<{ context: string; result?: ProductFit; error?: string }>();
  useEffect(() => {
    if (!isOpen) {
      activeRequest.current?.abort();
      setLoading(false);
    }
  }, [isOpen]);

  const calculate = async () => {
    if (!bodyId || !productId || !selectedSize) return;
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    setRequested(true);
    setLoading(true);
    setRequest(undefined);
    props.onPreferenceChange?.(preference);
    try {
      const result = props.onCalculate
        ? await props.onCalculate(preference, controller.signal)
        : await evaluateProductFit(bodyId, productId, selectedSize, controller.signal, {}, preference);
      if (!controller.signal.aborted) setRequest({ context: `${context}:${preference}`, result });
    } catch (error) {
      if (!controller.signal.aborted) setRequest({ context: `${context}:${preference}`, error: String(error instanceof Error ? error.message : error) });
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  if (!isOpen) return null;
  const currentRequest = request?.context === `${context}:${preference}` ? request : undefined;
  const result = requested ? currentRequest?.result : undefined;
  const recommendation = result?.recommendation;
  const best = recommendation?.recommended_size;
  const closest = recommendation?.closest_available_size;
  const rank = recommendation?.ranked_sizes ?? Object.keys(recommendation?.score_by_size ?? {});
  return <div style={{ position: 'fixed', inset: 0, zIndex: 11000, background: '#0009', display: 'grid', placeItems: 'center' }}
    onClick={props.onClose}>
    <section className="fit-size-advisor" role="dialog" aria-modal="true" aria-label="AI Gợi ý Size"
      onClick={event => event.stopPropagation()}
      style={{ color: '#162338', background: '#fff', borderRadius: 16, padding: 24, width: 'min(92vw, 560px)', maxHeight: '85vh', overflow: 'auto' }}>
      <button className="fit-size-advisor__close" type="button" onClick={props.onClose} style={{ float: 'right' }}>Đóng</button>
      <h3>AI Gợi ý Size</h3>
      {product && <p>{product.name}</p>}
      <label>Gu mặc <select value={preference} onChange={event => {
        activeRequest.current?.abort();
        setLoading(false);
        setPreference(event.target.value);
        setRequested(false);
        setRequest(undefined);
      }}>
        <option value="slim">Ôm</option><option value="regular">Vừa</option><option value="oversized">Rộng</option>
      </select></label>
      <button className="fit-size-advisor__apply" type="button" disabled={loading || props.busy || !bodyId || !productId}
        onClick={() => void calculate()}>{loading ? 'Đang tính…' : 'Tính gợi ý'}</button>
      {result && <>
        <p>Size đang chọn <strong>{selectedSize}</strong> · {result.fit_score ?? '—'}/100 · {result.fit_class ?? 'Chưa đủ dữ liệu'}</p>
        {best ? <p>Size đề xuất {best} · {recommendation?.score_by_size?.[best] ?? '—'}/100 · {recommendation?.fit_class_by_size?.[best]}</p>
          : <p>{rank.length ? 'Không có size phù hợp' : 'Chưa đủ dữ liệu để đề xuất size'}</p>}
        {closest && <p>Size gần nhất {closest} · {recommendation?.closest_size_reasons?.join(' · ')}</p>}
        {rank.length > 0 && <ol className="fit-size-advisor__ranked-sizes">{rank.map(size => <li key={size}>
          <span>Size {size} · {recommendation?.score_by_size?.[size] ?? '—'}/100 · {recommendation?.fit_class_by_size?.[size] ?? 'Chưa đủ dữ liệu'}</span>
          <button className="fit-size-advisor__apply" type="button" disabled={props.busy} onClick={() => {
            (props.onApplyTryOn ?? props.onSelectSize)(size);
            props.onClose();
          }}>{props.onApplyTryOn ? 'Mặc size này' : 'Chọn size'}</button>
        </li>)}</ol>}
      </>}
      {!result && <p>{currentRequest?.error ?? (loading ? 'Đang đánh giá các size…' : !product ? 'Chọn trang phục để đánh giá.'
        : !bodyId ? 'Chọn body trong Outfit Studio để đánh giá.' : 'Chọn gu mặc rồi tính gợi ý.')}</p>}
    </section>
  </div>;
}
