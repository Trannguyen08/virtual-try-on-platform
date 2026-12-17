import { API_BASE_URL } from './config';
import { privateFetch } from './privateClient';

interface ApiEnvelope<T> {
  data: T | null;
  error: { code: string; message: string } | null;
}

export interface ProductReviewItem {
  id: string;
  product_id: string;
  order_id: string;
  user_id: string;
  user_name: string;
  user_avatar: string | null;
  rating: number;
  comment: string;
  created_at: string;
  updated_at: string;
}

export interface ProductReviewsResponse {
  items: ProductReviewItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  average_rating: number;
  total_reviews: number;
  rating_counts: Record<string, number>;
}

export interface MyReviewItem {
  id: string;
  product_id: string;
  product_name: string;
  product_image: string | null;
  order_id: string;
  order_number: string;
  rating: number;
  comment: string;
  is_hidden: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdminReviewItem {
  id: string;
  product_id: string;
  product_name: string;
  product_image: string | null;
  user_id: string;
  user_name: string;
  user_email: string;
  order_id: string;
  order_number: string;
  rating: number;
  comment: string;
  is_hidden: boolean;
  created_at: string;
  updated_at: string;
}

export interface PaginatedReviews<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

async function parseEnvelope<T>(res: Response): Promise<T> {
  const payload = (await res.json()) as ApiEnvelope<T>;
  if (!res.ok || payload.error || payload.data === null) {
    throw new Error(payload.error?.message ?? `Yêu cầu thất bại (${res.status})`);
  }
  return payload.data;
}

export const reviewsApi = {
  async listByProduct(
    productId: string,
    params: { rating?: number; page?: number; page_size?: number } = {},
  ): Promise<ProductReviewsResponse> {
    const qs = new URLSearchParams();
    if (params.rating) qs.set('rating', String(params.rating));
    if (params.page) qs.set('page', String(params.page));
    if (params.page_size) qs.set('page_size', String(params.page_size));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    const res = await fetch(`${API_BASE_URL}/api/v1/products/${encodeURIComponent(productId)}/reviews${query}`);
    return parseEnvelope<ProductReviewsResponse>(res);
  },

  async create(input: { product_id: string; order_id: string; rating: number; comment: string }) {
    const res = await privateFetch(`${API_BASE_URL}/api/v1/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    return parseEnvelope<{ id: string; rating: number; comment: string }>(res);
  },

  async listMine(page = 1, pageSize = 10): Promise<PaginatedReviews<MyReviewItem>> {
    const res = await privateFetch(`${API_BASE_URL}/api/v1/reviews/me?page=${page}&page_size=${pageSize}`);
    return parseEnvelope<PaginatedReviews<MyReviewItem>>(res);
  },

  async adminList(params: {
    search?: string;
    rating?: number;
    product_id?: string;
    user_id?: string;
    page?: number;
    page_size?: number;
  } = {}): Promise<PaginatedReviews<AdminReviewItem>> {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.rating) qs.set('rating', String(params.rating));
    if (params.product_id) qs.set('product_id', params.product_id);
    if (params.user_id) qs.set('user_id', params.user_id);
    if (params.page) qs.set('page', String(params.page));
    if (params.page_size) qs.set('page_size', String(params.page_size));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    const res = await privateFetch(`${API_BASE_URL}/api/v1/admin/reviews${query}`);
    return parseEnvelope<PaginatedReviews<AdminReviewItem>>(res);
  },

  async adminSetHidden(reviewId: string, isHidden: boolean) {
    const res = await privateFetch(`${API_BASE_URL}/api/v1/admin/reviews/${encodeURIComponent(reviewId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_hidden: isHidden }),
    });
    return parseEnvelope<{ id: string; is_hidden: boolean }>(res);
  },

  async adminDelete(reviewId: string) {
    const res = await privateFetch(`${API_BASE_URL}/api/v1/admin/reviews/${encodeURIComponent(reviewId)}`, {
      method: 'DELETE',
    });
    return parseEnvelope<{ deleted: boolean; id: string }>(res);
  },
};
