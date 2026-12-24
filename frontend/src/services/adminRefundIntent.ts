export interface AdminRefundIntent { key: string; amount: string; reason: string }
const storageKey = (actor: string, payment: string) => `vfit-admin-refund-v1:${actor}:${payment}`;

export const adminRefundIntent = {
  read(actor: string, payment: string): AdminRefundIntent | null {
    const raw = sessionStorage.getItem(storageKey(actor, payment));
    if (!raw) return null;
    const value = JSON.parse(raw) as AdminRefundIntent;
    if (!value || typeof value.key !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(value.key) ||
        typeof value.amount !== 'string' || !/^[1-9][0-9]{0,18}$/.test(value.amount) ||
        typeof value.reason !== 'string' || !value.reason.trim() || value.reason.length > 180) {
      throw new Error('Yêu cầu hoàn tiền đang lưu không hợp lệ. Cần kiểm tra trước khi gửi lại.');
    }
    return value;
  },
  save(actor: string, payment: string, value: AdminRefundIntent) {
    sessionStorage.setItem(storageKey(actor, payment), JSON.stringify(value));
  },
  clear(actor: string, payment: string) { sessionStorage.removeItem(storageKey(actor, payment)); },
};
