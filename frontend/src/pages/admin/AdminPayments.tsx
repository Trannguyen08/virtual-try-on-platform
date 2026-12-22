import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Download, Eye, History, RefreshCw, RotateCcw, Search, X, XCircle } from 'lucide-react';
import { API_BASE_URL } from '../../api/config';
import { privateFetch } from '../../api/privateClient';
import { downloadCsv } from '../../api/adminApi';
import { OrderDetail, OrderStatus, ordersApi } from '../../api/ordersApi';
import { ShipmentData, ShipmentPanel } from '../../components/commerce/ShipmentPanel';
import { ReturnPanel } from '../../components/commerce/ReturnPanel';
import { OrderAppliedVouchers } from '../../components/commerce/OrderAppliedVouchers';
import { AdminRefundActions } from '../../components/commerce/AdminRefundActions';
import { formatMoney } from '../../api/money';
import {
  AdminRefundEventsResponse,
  AdminRefundItem,
  PaymentApiError,
  PaymentAttempt,
  PaymentEvent,
  paymentsApi,
  Refund,
} from '../../api/paymentsApi';
import { authService } from '../../api/authService';
import { adminRefundIntent } from '../../services/adminRefundIntent';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { useToast } from '../../context/ToastContext';

function getVisiblePages(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push('ellipsis');
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (end < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: 'Chờ xác nhận',
  confirmed: 'Đã xác nhận',
  packing: 'Đang đóng gói',
  shipping: 'Đang giao',
  delivered: 'Đã giao',
  cancelled: 'Đã hủy',
};

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  unpaid: 'Chưa thanh toán',
  pending: 'Đang xử lý',
  paid: 'Đã thanh toán',
  succeeded: 'Đã xác nhận',
  failed: 'Không thành công',
  expired: 'Hết hạn',
  cancelled: 'Đã hủy',
  requires_reconciliation: 'Cần đối soát',
  late_success_exception: 'Ngoại lệ thanh toán',
};

const REFUND_STATUS_LABELS: Record<string, string> = {
  pending_external: 'Chờ duyệt ban đầu',
  approved: 'Đã duyệt (chưa hoàn)',
  rejected: 'Đã từ chối',
  processing: 'Đang xử lý (chưa xác nhận)',
  failed: 'Thất bại',
  requires_reconciliation: 'Cần đối soát (chưa xác minh)',
};

const ORDER_STEPS: { key: OrderStatus; label: string }[] = [
  { key: 'pending', label: '1. Chờ xác nhận' },
  { key: 'packing', label: '2. Đang đóng gói' },
  { key: 'shipping', label: '3. Đang giao' },
  { key: 'delivered', label: '4. Đã giao' },
];

const NEXT_ORDER_STATUS: Partial<Record<OrderStatus, { next: OrderStatus; label: string }>> = {
  pending: { next: 'confirmed', label: 'Xác nhận đơn' },
  confirmed: { next: 'packing', label: 'Đóng gói' },
  packing: { next: 'shipping', label: 'Bàn giao vận chuyển' },
  shipping: { next: 'delivered', label: 'Đánh dấu đã giao' },
};

function orderStatusClass(status: string): string {
  if (status === 'delivered') return 'ok';
  if (status === 'cancelled') return 'danger';
  if (status === 'shipping' || status === 'packing' || status === 'confirmed') return 'admin';
  return 'warn';
}

function paymentStatusClass(status: string): string {
  if (status === 'paid' || status === 'succeeded') return 'ok';
  if (status === 'failed' || status === 'cancelled' || status === 'expired') return 'danger';
  return 'neutral';
}

function refundStatusClass(status: string): string {
  if (status === 'rejected' || status === 'failed') return 'danger';
  if (status === 'approved' || status === 'processing') return 'admin';
  return 'warn';
}

export function AdminPayments({
  canWriteOrders = false,
  canWritePayments = false,
  canReceiveReturns = false,
  refundPermissions = [],
  initialStatus = '',
}: {
  canWriteOrders?: boolean;
  canWritePayments?: boolean;
  canReceiveReturns?: boolean;
  refundPermissions?: string[];
  initialStatus?: OrderStatus | '';
}) {
  const { showToast } = useToast();
  const [subTab, setSubTab] = useState<'orders' | 'refunds' | 'reconciliation'>('orders');
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: 'primary' | 'danger';
    action: () => Promise<void>;
  } | null>(null);
  const [orders, setOrders] = useState<OrderDetail[]>([]);
  const [reconItems, setReconItems] = useState<PaymentAttempt[]>([]);
  const [reconTotal, setReconTotal] = useState(0);
  const [selected, setSelected] = useState<OrderDetail | null>(null);
  const [selectedShipment, setSelectedShipment] = useState<ShipmentData | null>(null);
  const [shipmentVersion, setShipmentVersion] = useState(0);

  const handleShipmentChange = useCallback((ship: ShipmentData | null) => {
    setSelectedShipment(ship);
    if (ship && (ship.status === 'returned' || ship.status === 'voided')) {
      setCancelNote((prev) => prev || (ship.status === 'returned' ? 'Hoàn hàng về kho' : 'Hủy vận đơn'));
    }
  }, []);
  const [events, setEvents] = useState<PaymentEvent[]>([]);
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [refundStatusFilter, setRefundStatusFilter] = useState('all');
  const [refundFrom, setRefundFrom] = useState('');
  const [refundTo, setRefundTo] = useState('');
  const [inlineRefundEvents, setInlineRefundEvents] = useState<Record<string, AdminRefundEventsResponse>>({});
  const [inlineEventsLoadingId, setInlineEventsLoadingId] = useState<string | null>(null);

  // System-wide refund queue state (server-side filters + pagination)
  const [allRefunds, setAllRefunds] = useState<AdminRefundItem[]>([]);
  const [allRefundsTotal, setAllRefundsTotal] = useState(0);
  const [allRefundsPage, setAllRefundsPage] = useState(1);
  const [allRefundOrderSearch, setAllRefundOrderSearch] = useState('');
  const [allRefundStatus, setAllRefundStatus] = useState('');
  const [allRefundFrom, setAllRefundFrom] = useState('');
  const [allRefundTo, setAllRefundTo] = useState('');
  const [selectedRefundDetail, setSelectedRefundDetail] = useState<AdminRefundEventsResponse | null>(null);
  const [refundDetailLoading, setRefundDetailLoading] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<OrderStatus | ''>(initialStatus);
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<'unpaid' | 'pending' | 'paid' | ''>('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [reason, setReason] = useState('');
  const [cancelNote, setCancelNote] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [pendingRefund, setPendingRefund] = useState(false);
  const refundSubmitLock = useRef(false);
  const codSectionRef = useRef<HTMLDivElement | null>(null);
  const [codHighlight, setCodHighlight] = useState(false);

  useEffect(() => {
    setStatusFilter(initialStatus);
    setPage(1);
  }, [initialStatus]);

  const handleRequireCodConfirm = useCallback(() => {
    setCodHighlight(true);
    codSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => setCodHighlight(false), 3200);
  }, []);
  const actorId = authService.getStoredSession().user?.id;
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const result = await ordersApi.adminList({
      page,
      page_size: 10,
      ...(search.trim() ? { order_number: search.trim() } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(paymentStatusFilter ? { payment_status: paymentStatusFilter } : {}),
    });
    setOrders(result.items);
    setTotal(result.total);
  }, [page, search, statusFilter, paymentStatusFilter]);

  const loadAllRefunds = useCallback(async () => {
    if (typeof paymentsApi.adminListRefunds !== 'function') return;
    setLoading(true);
    setError('');
    try {
      const res = await paymentsApi.adminListRefunds({
        page: allRefundsPage,
        page_size: 10,
        ...(allRefundStatus ? { status: allRefundStatus } : {}),
        ...(allRefundOrderSearch.trim() ? { order_number: allRefundOrderSearch.trim() } : {}),
        ...(allRefundFrom ? { date_from: `${allRefundFrom}T00:00:00Z` } : {}),
        ...(allRefundTo ? { date_to: `${allRefundTo}T23:59:59Z` } : {}),
      });
      setAllRefunds(res.items);
      setAllRefundsTotal(res.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể tải danh sách hoàn tiền');
    } finally {
      setLoading(false);
    }
  }, [allRefundsPage, allRefundStatus, allRefundOrderSearch, allRefundFrom, allRefundTo]);

  const loadRefundDetail = useCallback(async (refundId: string) => {
    if (typeof paymentsApi.refundEvents !== 'function') return;
    setRefundDetailLoading(true);
    setError('');
    try {
      const data = await paymentsApi.refundEvents(refundId);
      setSelectedRefundDetail(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể tải lịch sử hoàn tiền');
    } finally {
      setRefundDetailLoading(false);
    }
  }, []);

  const loadInlineRefundHistory = async (refundId: string) => {
    if (typeof paymentsApi.refundEvents !== 'function') return;
    setInlineEventsLoadingId(refundId);
    setError('');
    try {
      const data = await paymentsApi.refundEvents(refundId);
      setInlineRefundEvents((prev) => ({ ...prev, [refundId]: data }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể tải lịch sử hoàn tiền');
    } finally {
      setInlineEventsLoadingId(null);
    }
  };

  const loadReconciliation = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await paymentsApi.reconciliation(1, 30);
      setReconItems(res.items);
      setReconTotal(res.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể tải hàng đợi đối soát');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (subTab === 'reconciliation') {
      void loadReconciliation();
      return;
    }
    if (subTab === 'refunds') {
      void loadAllRefunds();
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    ordersApi
      .adminList({
        page,
        page_size: 10,
        ...(search.trim() ? { order_number: search.trim() } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(paymentStatusFilter ? { payment_status: paymentStatusFilter } : {}),
      })
      .then((result) => {
        if (active) {
          setOrders(result.items);
          setTotal(result.total);
        }
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : 'Không thể tải đơn hàng');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, search, statusFilter, paymentStatusFilter, subTab, loadReconciliation, loadAllRefunds]);

  const detail = async (id: string) => {
    setBusy(true);
    setError('');
    setInlineRefundEvents({});
    try {
      const order = await ordersApi.adminGet(id);
      setSelected(order);
      setReason('');
      const intent = actorId && order.payment_id ? adminRefundIntent.read(actorId, order.payment_id) : null;
      setRefundAmount(intent?.amount || '');
      setRefundReason(intent?.reason || '');
      setPendingRefund(!!intent);
      if (order.payment_id) {
        const [history, requests] = await Promise.all([
          paymentsApi.events(order.payment_id),
          paymentsApi.refunds(order.payment_id),
        ]);
        setEvents(history);
        setRefunds(requests);
      } else {
        setEvents([]);
        setRefunds([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể tải chi tiết');
    } finally {
      setBusy(false);
    }
  };

  const executeConfirmCod = async () => {
    if (!selected?.payment_id || !reason.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await ordersApi.adminConfirmCod(selected.payment_id, reason.trim());
      setSelected(result);
      setEvents(await paymentsApi.events(selected.payment_id));
      await load();
      setReason('');
      showToast(`Đã xác nhận thu COD cho đơn ${selected.order_number}.`, 'success');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Không thể xác nhận thu tiền';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const confirmCod = () => {
    if (!selected?.payment_id || !reason.trim() || busy) return;
    setConfirmState({
      title: 'Xác nhận đã thu tiền COD?',
      description: `Xác nhận đã thu ${formatMoney(selected.total_amount)} cho đơn ${selected.order_number}?`,
      confirmLabel: 'Xác nhận đã thu',
      tone: 'primary',
      action: executeConfirmCod,
    });
  };

  const postShipmentEvent = async (shipmentId: string, status: string, note: string) => {
    const response = await privateFetch(
      `${API_BASE_URL}/api/v1/admin/shipments/${encodeURIComponent(shipmentId)}/events`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, note }),
      },
    );
    const body = await response.json();
    if (!response.ok || body.error) {
      throw new Error(body.error?.message || 'Không cập nhật được trạng thái vận đơn.');
    }
    return body.data as ShipmentData;
  };

  const advanceOrderStatus = async (nextStatus: OrderStatus, note?: string) => {
    if (!selected || busy || typeof ordersApi.adminUpdateStatus !== 'function') return;
    setBusy(true);
    setError('');
    try {
      // Auto-sync shipment when marking delivered from in_transit (1-click UX)
      if (nextStatus === 'delivered' && selectedShipment && selectedShipment.status === 'in_transit') {
        const updatedShip = await postShipmentEvent(selectedShipment.id, 'delivered', 'Giao hàng thành công');
        setSelectedShipment(updatedShip);
        setShipmentVersion((v) => v + 1);
      }

      const updated = await ordersApi.adminUpdateStatus(selected.id, nextStatus, note);
      setSelected(updated);

      // Auto-sync shipment to in_transit right after dispatching (1-click UX)
      if (nextStatus === 'shipping' && selectedShipment && selectedShipment.status === 'created') {
        const updatedShip = await postShipmentEvent(
          selectedShipment.id,
          'in_transit',
          'Đã bàn giao cho đơn vị vận chuyển',
        );
        setSelectedShipment(updatedShip);
        setShipmentVersion((v) => v + 1);
      }

      setCancelNote('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể cập nhật trạng thái đơn hàng');
    } finally {
      setBusy(false);
    }
  };

  const handleDeliveryFailed = async () => {
    if (!selectedShipment || busy) return;
    setBusy(true);
    setError('');
    try {
      const updatedShip = await postShipmentEvent(
        selectedShipment.id,
        'delivery_failed',
        'Giao hàng không thành công',
      );
      setSelectedShipment(updatedShip);
      setShipmentVersion((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không cập nhật được trạng thái giao hàng');
    } finally {
      setBusy(false);
    }
  };

  const handleRetryDelivery = async () => {
    if (!selectedShipment || busy) return;
    setBusy(true);
    setError('');
    try {
      const updatedShip = await postShipmentEvent(
        selectedShipment.id,
        'in_transit',
        'Đang giao lại cho khách',
      );
      setSelectedShipment(updatedShip);
      setShipmentVersion((v) => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không cập nhật được trạng thái giao lại');
    } finally {
      setBusy(false);
    }
  };

  const executeReturnToWarehouse = async () => {
    if (!selectedShipment || busy) return;
    setBusy(true);
    setError('');
    try {
      let current = selectedShipment;
      if (current.status !== 'returning' && current.status !== 'returned') {
        current = await postShipmentEvent(current.id, 'returning', 'Đang hoàn hàng về kho');
      }
      if (current.status === 'returning') {
        current = await postShipmentEvent(current.id, 'returned', 'Đã hoàn hàng về kho');
      }
      setSelectedShipment(current);
      setCancelNote((prev) => prev || 'Hoàn hàng về kho');
      setShipmentVersion((v) => v + 1);
      showToast('Đã xác nhận hoàn hàng về kho.', 'success');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Không thể chuyển trạng thái hoàn hàng';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleReturnToWarehouse = () => {
    if (!selectedShipment || busy) return;
    setConfirmState({
      title: 'Xác nhận hoàn hàng về kho?',
      description: 'Vận đơn sẽ được chuyển sang trạng thái Đã hoàn hàng về kho.',
      confirmLabel: 'Xác nhận hoàn kho',
      tone: 'danger',
      action: executeReturnToWarehouse,
    });
  };

  const handleCancelOrder = () => {
    if (!selected || busy || !cancelNote.trim()) return;
    setConfirmState({
      title: `Hủy đơn hàng ${selected.order_number}?`,
      description: `Lý do hủy: "${cancelNote.trim()}". Tồn kho sẽ được hoàn trả lại hệ thống.`,
      confirmLabel: 'Xác nhận hủy đơn',
      tone: 'danger',
      action: async () => {
        await advanceOrderStatus('cancelled', cancelNote.trim());
        showToast(`Đã hủy đơn hàng ${selected.order_number}.`, 'success');
      },
    });
  };

  const executeCreateRefund = async () => {
    if (!selected?.payment_id || !refundAmount.trim() || !refundReason.trim() || busy || refundSubmitLock.current) return;
    refundSubmitLock.current = true;
    setBusy(true);
    setError('');
    try {
      if (!actorId) throw new Error('Vui lòng đăng nhập lại để xác nhận người tạo yêu cầu.');
      const existing = adminRefundIntent.read(actorId, selected.payment_id);
      const intent = existing || { key: crypto.randomUUID(), amount: BigInt(refundAmount.trim()).toString(), reason: refundReason.trim() };
      adminRefundIntent.save(actorId, selected.payment_id, intent);
      setPendingRefund(true);
      if (existing) {
        try {
          await paymentsApi.refundByKey(selected.payment_id, intent.key);
        } catch (lookupError) {
          if (!(lookupError instanceof PaymentApiError) || lookupError.status !== 404) throw lookupError;
          await paymentsApi.createRefund(selected.payment_id, intent.amount, intent.reason, intent.key);
        }
      } else {
        await paymentsApi.createRefund(selected.payment_id, intent.amount, intent.reason, intent.key);
      }
      adminRefundIntent.clear(actorId, selected.payment_id);
      setPendingRefund(false);
      setRefundAmount('');
      setRefundReason('');
      setRefunds(await paymentsApi.refunds(selected.payment_id));
    } catch (e) {
      if (actorId && e instanceof PaymentApiError && (e.status === 422 || e.code === 'REFUND_AMOUNT_EXCEEDED')) {
        adminRefundIntent.clear(actorId, selected.payment_id);
        setPendingRefund(false);
      }
      setError(e instanceof Error ? e.message : 'Không thể tạo yêu cầu hoàn tiền');
    } finally {
      refundSubmitLock.current = false;
      setBusy(false);
    }
  };

  const handleCreateRefund = () => {
    if (!selected?.payment_id || !refundAmount.trim() || !refundReason.trim() || busy || refundSubmitLock.current) return;
    setConfirmState({
      title: 'Tạo yêu cầu hoàn tiền?',
      description: `Tạo yêu cầu hoàn tiền ${formatMoney(refundAmount.trim())} cho đơn ${selected.order_number}?`,
      confirmLabel: 'Tạo hoàn tiền',
      tone: 'danger',
      action: executeCreateRefund,
    });
  };

  const handleExportCsv = () => {
    downloadCsv(
      `orders-page-${page}.csv`,
      ['Mã đơn', 'Trạng thái đơn', 'Phương thức', 'Thanh toán', 'Tổng tiền (VND)', 'Tạo lúc'],
      orders.map((o) => [
        o.order_number,
        ORDER_STATUS_LABELS[o.order_status] || o.order_status,
        o.payment_method || '',
        PAYMENT_STATUS_LABELS[o.payment_status] || o.payment_status,
        o.total_amount,
        new Date(o.created_at).toLocaleString('vi-VN'),
      ]),
    );
  };

  const totalPages = Math.max(1, Math.ceil(total / 10));
  const totalRefundPages = Math.max(1, Math.ceil(allRefundsTotal / 10));
  const nextTransition = selected ? NEXT_ORDER_STATUS[selected.order_status] : undefined;

  return (
    <div className="adm-payments-layout">
      <div className="adm-panel">
        <div className="adm-panel-head">
          <div>
            <h2 className="adm-panel-title">Đơn hàng và thanh toán</h2>
            <p className="adm-panel-sub">Quản lý vòng đời đơn hàng, yêu cầu hoàn tiền toàn hệ thống, đối soát và xác nhận thu tiền COD.</p>
          </div>
          <div className="adm-actions">
            {subTab === 'orders' && (
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                disabled={busy || loading || !orders.length}
                onClick={handleExportCsv}
              >
                <Download className="vfit-svg-visible" size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>Xuất CSV</span>
              </button>
            )}
            <button
              type="button"
              className="ds-btn ds-btn--secondary ds-btn--sm"
              disabled={busy || loading}
              onClick={() =>
                void (
                  subTab === 'orders'
                    ? load()
                    : subTab === 'refunds'
                      ? loadAllRefunds()
                      : loadReconciliation()
                )
              }
            >
              <RefreshCw className="vfit-svg-visible" size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>Làm mới</span>
            </button>
          </div>
        </div>

        <div style={{ marginBottom: '1rem' }}>
          <div className="adm-subtabs">
            <button
              type="button"
              className={`adm-subtab${subTab === 'orders' ? ' active' : ''}`}
              onClick={() => setSubTab('orders')}
            >
              Danh sách đơn hàng ({total})
            </button>
            <button
              type="button"
              className={`adm-subtab${subTab === 'refunds' ? ' active' : ''}`}
              onClick={() => setSubTab('refunds')}
            >
              Yêu cầu hoàn tiền ({allRefundsTotal})
            </button>
            <button
              type="button"
              className={`adm-subtab${subTab === 'reconciliation' ? ' active' : ''}`}
              onClick={() => setSubTab('reconciliation')}
            >
              Hàng đợi đối soát ({reconTotal})
            </button>
          </div>
        </div>

        {error ? (
          <div style={{ marginBottom: '1rem' }}>
            <p role="alert" className="ds-alert ds-alert--error" style={{ margin: 0 }}>
              {error}
            </p>
          </div>
        ) : null}

        {subTab === 'orders' ? (
          <>
            <div className="adm-toolbar">
              <div className="adm-search-wrap">
                <span className="adm-search-icon">
                  <Search className="vfit-svg-visible" size={15} />
                </span>
                <input
                  id="adm-order-search"
                  type="text"
                  className="adm-input"
                  placeholder="Tìm theo mã đơn hàng..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                />
              </div>

              <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
                <select
                  id="adm-order-status-filter"
                  className="adm-select"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as OrderStatus | '');
                    setPage(1);
                  }}
                >
                  <option value="">Tất cả trạng thái</option>
                  {Object.entries(ORDER_STATUS_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>

                <select
                  id="adm-payment-status-filter"
                  className="adm-select"
                  value={paymentStatusFilter}
                  onChange={(e) => {
                    setPaymentStatusFilter(e.target.value as 'unpaid' | 'pending' | 'paid' | '');
                    setPage(1);
                  }}
                >
                  <option value="">Tất cả thanh toán</option>
                  <option value="unpaid">Chưa thanh toán</option>
                  <option value="pending">Đang xử lý</option>
                  <option value="paid">Đã thanh toán</option>
                </select>
              </div>
            </div>

            {loading ? (
              <p role="status" style={{ padding: '1rem 1.25rem', color: 'var(--color-text-secondary)', margin: 0 }}>
                Đang tải đơn hàng…
              </p>
            ) : !error && !orders.length ? (
              <div className="adm-empty-box" style={{ margin: '0 1.25rem 1.25rem' }}>
                Không có đơn hàng phù hợp.
              </div>
            ) : (
              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Mã đơn hàng</th>
                      <th>Trạng thái đơn</th>
                      <th>Phương thức</th>
                      <th>Thanh toán</th>
                      <th>Tổng tiền</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((o) => (
                      <tr key={o.id}>
                        <td>
                          <strong className="tabular-nums">{o.order_number}</strong>
                        </td>
                        <td>
                          <span className={`adm-tag ${orderStatusClass(o.order_status)}`}>
                            {ORDER_STATUS_LABELS[o.order_status] || o.order_status}
                          </span>
                        </td>
                        <td>
                          <span className={`adm-tag ${o.payment_method === 'online' ? 'admin' : 'neutral'}`}>
                            {o.payment_method === 'cod'
                              ? 'COD'
                              : o.payment_method === 'online'
                                ? 'PayOS'
                                : o.payment_method || 'Khác'}
                          </span>
                        </td>
                        <td>
                          <span className={`adm-tag ${paymentStatusClass(o.payment_status)}`}>
                            {PAYMENT_STATUS_LABELS[o.payment_status] || o.payment_status}
                          </span>
                        </td>
                        <td className="tabular-nums" style={{ fontWeight: 700 }}>
                          {formatMoney(o.total_amount)}
                        </td>
                        <td>
                          <div className="adm-actions">
                            {canWriteOrders && o.order_status === 'pending' && typeof ordersApi.adminUpdateStatus === 'function' ? (
                              <button
                                type="button"
                                className="adm-icon-btn success"
                                disabled={busy}
                                onClick={() => {
                                  setConfirmState({
                                    title: `Xác nhận đơn ${o.order_number}?`,
                                    description: `Duyệt nhanh đơn hàng trị giá ${formatMoney(o.total_amount)} sang trạng thái Đã xác nhận.`,
                                    confirmLabel: 'Xác nhận đơn',
                                    tone: 'primary',
                                    action: async () => {
                                      setBusy(true);
                                      try {
                                        await ordersApi.adminUpdateStatus(o.id, 'confirmed', 'Duyệt nhanh từ danh sách đơn hàng');
                                        showToast(`Đã xác nhận đơn ${o.order_number}.`, 'success');
                                        await load();
                                      } catch (err) {
                                        showToast(err instanceof Error ? err.message : 'Không thể xác nhận đơn.', 'error');
                                      } finally {
                                        setBusy(false);
                                      }
                                    },
                                  });
                                }}
                                title="Duyệt nhanh đơn hàng"
                                aria-label={`Duyệt nhanh ${o.order_number}`}
                              >
                                <CheckCircle2 className="vfit-svg-visible" size={16} />
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="adm-icon-btn"
                              disabled={busy}
                              onClick={() => void detail(o.id)}
                              title="Xem chi tiết đơn hàng"
                              aria-label={`Chi tiết đơn ${o.order_number}`}
                            >
                              <Eye className="vfit-svg-visible" size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="adm-pagination" data-testid="admin-orders-pagination">
              <div className="adm-pagination-info">
                {total === 0 ? (
                  <span>Không có bản ghi nào</span>
                ) : (
                  <span>
                    Hiển thị <strong>{(page - 1) * 10 + 1}–{Math.min(total, page * 10)}</strong> /{' '}
                    <strong>{total}</strong> bản ghi (10 bản/trang)
                  </span>
                )}
              </div>
              <div className="adm-pagination-controls">
                <button
                  type="button"
                  className="adm-page-btn"
                  disabled={loading || page <= 1}
                  onClick={() => setPage(page - 1)}
                  aria-label="Trang trước"
                >
                  <ChevronLeft className="vfit-svg-visible" size={15} />
                </button>
                {getVisiblePages(page, totalPages).map((p, idx) =>
                  p === 'ellipsis' ? (
                    <span key={`eo-${idx}`} className="adm-page-ellipsis">…</span>
                  ) : (
                    <button
                      key={p}
                      type="button"
                      className={`adm-page-btn${p === page ? ' active' : ''}`}
                      disabled={loading}
                      onClick={() => setPage(p)}
                      aria-current={p === page ? 'page' : undefined}
                    >
                      {p}
                    </button>
                  ),
                )}
                <button
                  type="button"
                  className="adm-page-btn"
                  disabled={loading || page >= totalPages}
                  onClick={() => setPage(page + 1)}
                  aria-label="Trang sau"
                >
                  <ChevronRight className="vfit-svg-visible" size={15} />
                </button>
              </div>
            </div>
          </>
        ) : subTab === 'refunds' ? (
          <>
            <div className="adm-toolbar" style={{ padding: '0 1.25rem 1rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'end' }}>
              <div className="ds-field" style={{ flex: '1 1 200px', maxWidth: '260px' }}>
                <label htmlFor="adm-all-refund-order" className="ds-label">
                  Mã đơn hàng
                </label>
                <input
                  id="adm-all-refund-order"
                  className="ds-input"
                  placeholder="Lọc theo mã đơn…"
                  value={allRefundOrderSearch}
                  onChange={(e) => {
                    setAllRefundOrderSearch(e.target.value);
                    setAllRefundsPage(1);
                  }}
                />
              </div>

              <div className="ds-field" style={{ minWidth: '190px' }}>
                <label htmlFor="adm-all-refund-status" className="ds-label">
                  Trạng thái hoàn tiền
                </label>
                <select
                  id="adm-all-refund-status"
                  className="ds-select"
                  value={allRefundStatus}
                  onChange={(e) => {
                    setAllRefundStatus(e.target.value);
                    setAllRefundsPage(1);
                  }}
                >
                  <option value="">Tất cả trạng thái</option>
                  {Object.entries(REFUND_STATUS_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="ds-field" style={{ minWidth: '150px' }}>
                <label htmlFor="adm-all-refund-from" className="ds-label">
                  Từ ngày
                </label>
                <input
                  id="adm-all-refund-from"
                  type="date"
                  className="ds-input"
                  value={allRefundFrom}
                  onChange={(e) => {
                    setAllRefundFrom(e.target.value);
                    setAllRefundsPage(1);
                  }}
                />
              </div>

              <div className="ds-field" style={{ minWidth: '150px' }}>
                <label htmlFor="adm-all-refund-to" className="ds-label">
                  Đến ngày
                </label>
                <input
                  id="adm-all-refund-to"
                  type="date"
                  className="ds-input"
                  value={allRefundTo}
                  onChange={(e) => {
                    setAllRefundTo(e.target.value);
                    setAllRefundsPage(1);
                  }}
                />
              </div>
            </div>

            <p style={{ margin: '0 1.25rem 0.75rem', fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
              Danh sách toàn hệ thống lọc trực tiếp từ server. Mọi trạng thái hiện tại đều chưa xác nhận hoàn tất thanh toán ngân hàng.
            </p>

            {loading ? (
              <p role="status" style={{ padding: '1rem 1.25rem', color: 'var(--color-text-secondary)', margin: 0 }}>
                Đang tải danh sách hoàn tiền…
              </p>
            ) : !allRefunds.length ? (
              <div className="adm-empty-box" style={{ margin: '0 1.25rem 1.25rem' }}>
                Không có yêu cầu hoàn tiền phù hợp bộ lọc.
              </div>
            ) : (
              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Mã đơn</th>
                      <th>Số tiền</th>
                      <th>Trạng thái</th>
                      <th>Phương thức</th>
                      <th>Trả hàng liên kết</th>
                      <th>Chứng từ</th>
                      <th>Tạo lúc</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allRefunds.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <strong className="tabular-nums">{item.order_number}</strong>
                        </td>
                        <td className="tabular-nums" style={{ fontWeight: 700 }}>
                          {formatMoney(item.amount)}
                        </td>
                        <td>
                          <span className={`adm-tag ${refundStatusClass(item.status)}`}>
                            {REFUND_STATUS_LABELS[item.status] || item.status}
                          </span>
                        </td>
                        <td>{item.payment_method === 'cod' ? 'COD' : item.payment_method}</td>
                        <td>
                          {item.return_request_id ? (
                            <span className="adm-tag neutral">
                              Return · {item.return_status || 'linked'}
                            </span>
                          ) : (
                            <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Thủ công</span>
                          )}
                        </td>
                        <td>
                          {item.evidence_recorded ? (
                            <span className="adm-tag warn">Đã ghi nhận (chưa xác minh)</span>
                          ) : (
                            <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Chưa có</span>
                          )}
                        </td>
                        <td style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                          {new Date(item.created_at).toLocaleString('vi-VN')}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="ds-btn ds-btn--secondary ds-btn--sm"
                            disabled={refundDetailLoading}
                            onClick={() => void loadRefundDetail(item.id)}
                          >
                            <History size={14} strokeWidth={1.75} aria-hidden="true" />
                            <span>Chi tiết hoàn tiền</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="adm-pagination" data-testid="admin-refunds-pagination">
              <div className="adm-pagination-info">
                {allRefundsTotal === 0 ? (
                  <span>Không có bản ghi nào</span>
                ) : (
                  <span>
                    Hiển thị <strong>{(allRefundsPage - 1) * 10 + 1}–{Math.min(allRefundsTotal, allRefundsPage * 10)}</strong> /{' '}
                    <strong>{allRefundsTotal}</strong> bản ghi (10 bản/trang)
                  </span>
                )}
              </div>
              <div className="adm-pagination-controls">
                <button
                  type="button"
                  className="adm-page-btn"
                  disabled={loading || allRefundsPage <= 1}
                  onClick={() => setAllRefundsPage((p) => p - 1)}
                  aria-label="Trang trước"
                >
                  <ChevronLeft className="vfit-svg-visible" size={15} />
                </button>
                {getVisiblePages(allRefundsPage, totalRefundPages).map((p, idx) =>
                  p === 'ellipsis' ? (
                    <span key={`er-${idx}`} className="adm-page-ellipsis">…</span>
                  ) : (
                    <button
                      key={p}
                      type="button"
                      className={`adm-page-btn${p === allRefundsPage ? ' active' : ''}`}
                      disabled={loading}
                      onClick={() => setAllRefundsPage(p)}
                      aria-current={p === allRefundsPage ? 'page' : undefined}
                    >
                      {p}
                    </button>
                  ),
                )}
                <button
                  type="button"
                  className="adm-page-btn"
                  disabled={loading || allRefundsPage >= totalRefundPages}
                  onClick={() => setAllRefundsPage((p) => p + 1)}
                  aria-label="Trang sau"
                >
                  <ChevronRight className="vfit-svg-visible" size={15} />
                </button>
              </div>
            </div>
          </>
        ) : (
          <div style={{ padding: '0 1.25rem 1.25rem' }}>
            {loading ? (
              <p role="status" style={{ color: 'var(--color-text-secondary)', margin: 0 }}>Đang tải hàng đợi đối soát…</p>
            ) : reconItems.length === 0 ? (
              <div className="adm-empty-box">Không có giao dịch nào đang chờ đối soát.</div>
            ) : (
              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Payment ID</th>
                      <th>Order ID</th>
                      <th>Cổng / Phương thức</th>
                      <th>Trạng thái</th>
                      <th>Số tiền</th>
                      <th>Thời gian</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reconItems.map((p) => (
                      <tr key={p.id}>
                        <td><code>{p.id.slice(0, 12)}…</code></td>
                        <td><code>{p.order_id.slice(0, 12)}…</code></td>
                        <td>{p.provider || p.payment_method}</td>
                        <td>
                          <span className="adm-tag warn">{PAYMENT_STATUS_LABELS[p.status] || p.status}</span>
                        </td>
                        <td style={{ fontWeight: 600 }}>{formatMoney(p.amount)}</td>
                        <td style={{ fontSize: '0.8rem', color: '#64748b' }}>
                          {new Date(p.created_at).toLocaleString('vi-VN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {subTab === 'refunds' && selectedRefundDetail ? (
        <div className="adm-panel" style={{ padding: '1.375rem' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', paddingBottom: '1rem', borderBottom: '1px solid var(--color-border)' }}>
            <div>
              <h2 className="adm-panel-title" style={{ margin: 0 }}>
                Hoàn tiền · {selectedRefundDetail.refund.order_number}
              </h2>
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
                Mã tham chiếu nội bộ: <code>{selectedRefundDetail.refund.refund_reference.slice(0, 16)}…</code> · Phương thức: {selectedRefundDetail.refund.payment_method.toUpperCase()}
              </p>
            </div>
            <span className={`adm-tag ${refundStatusClass(selectedRefundDetail.refund.status)}`}>
              {REFUND_STATUS_LABELS[selectedRefundDetail.refund.status] || selectedRefundDetail.refund.status}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', margin: '1rem 0' }}>
            <strong className="tabular-nums" style={{ fontSize: '1.125rem' }}>
              Số tiền yêu cầu hoàn: {formatMoney(selectedRefundDetail.refund.amount)}
            </strong>
            <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
              Lý do: {selectedRefundDetail.refund.reason}
            </span>
          </div>

          {selectedRefundDetail.return_request && (
            <div style={{ padding: '0.75rem', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)', marginBottom: '0.875rem', fontSize: '0.8125rem' }}>
              <strong style={{ display: 'block', marginBottom: '0.25rem' }}>Liên kết Yêu cầu Trả hàng (Return)</strong>
              <span>
                Mã trả hàng: <code>{selectedRefundDetail.return_request.id.slice(0, 12)}…</code> · Trạng thái: <strong>{selectedRefundDetail.return_request.status}</strong> · Lý do: {selectedRefundDetail.return_request.reason}
              </span>
            </div>
          )}

          {selectedRefundDetail.evidence && (
            <div style={{ padding: '0.75rem', borderRadius: 'var(--radius-md)', backgroundColor: '#fffbeb', border: '1px solid #fde68a', marginBottom: '0.875rem', fontSize: '0.8125rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.25rem' }}>
                <strong>Chứng từ chuyển khoản thủ công</strong>
                <span className="ds-badge ds-badge--warning">manual_recorded_unverified</span>
              </div>
              <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
                Người ghi nhận: {selectedRefundDetail.evidence.recorded_by_email || selectedRefundDetail.evidence.recorded_by} · Thời điểm chuyển: {new Date(selectedRefundDetail.evidence.transfer_recorded_at).toLocaleString('vi-VN')} · Ghi nhận lúc: {new Date(selectedRefundDetail.evidence.recorded_at).toLocaleString('vi-VN')}.
              </p>
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                Mã tham chiếu gốc không bao giờ hiển thị lại; chứng từ này chưa được đối soát độc lập với ngân hàng.
              </p>
            </div>
          )}

          <AdminRefundActions
            key={`${selectedRefundDetail.refund.id}:${selectedRefundDetail.refund.status}:${selectedRefundDetail.refund.evidence_recorded ? 'ev' : 'noev'}`}
            refund={selectedRefundDetail.refund}
            actorId={actorId}
            permissions={refundPermissions}
            onUpdate={async () => {
              await Promise.all([
                loadRefundDetail(selectedRefundDetail.refund.id),
                loadAllRefunds(),
              ]);
            }}
          />

          <div style={{ marginTop: '1rem' }}>
            <h3 style={{ margin: '0 0 0.5rem', fontSize: '0.875rem' }}>Lịch sử luồng hoàn tiền ({selectedRefundDetail.events.length})</h3>
            {selectedRefundDetail.events.length ? (
              <ul className="cm-timeline">
                {selectedRefundDetail.events.map((ev) => (
                  <li key={ev.id}>
                    <strong>{REFUND_STATUS_LABELS[ev.old_status] || ev.old_status}</strong> →{' '}
                    <strong>{REFUND_STATUS_LABELS[ev.new_status] || ev.new_status}</strong> ·{' '}
                    {ev.actor_email || ev.actor_id} · {new Date(ev.created_at).toLocaleString('vi-VN')}
                    {ev.note ? ` · ${ev.note}` : ''}
                  </li>
                ))}
              </ul>
            ) : (
              <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
                Chưa có sự kiện chuyển trạng thái nào.
              </p>
            )}
          </div>
        </div>
      ) : null}

      {subTab === 'orders' && selected ? (
        <div
          className="adm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Chi tiết đơn hàng ${selected.order_number}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSelected(null);
              setSelectedShipment(null);
            }
          }}
        >
          <div className="adm-modal adm-modal--wide" style={{ maxWidth: '880px' }}>
            <div className="adm-modal-head">
              <div>
                <h2 className="adm-panel-title" style={{ margin: 0 }}>{selected.order_number}</h2>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                  Phương thức: {selected.payment_method === 'cod' ? 'Thanh toán khi nhận hàng' : selected.payment_method || 'Chưa xác định'}
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span className={`adm-tag ${orderStatusClass(selected.order_status)}`}>
                  {ORDER_STATUS_LABELS[selected.order_status] || selected.order_status}
                </span>
                <span className={`adm-tag ${paymentStatusClass(selected.payment_status)}`}>
                  {PAYMENT_STATUS_LABELS[selected.payment_status] || selected.payment_status}
                </span>
                <button
                  type="button"
                  className="adm-icon-btn"
                  onClick={() => {
                    setSelected(null);
                    setSelectedShipment(null);
                  }}
                  aria-label="Đóng chi tiết đơn hàng"
                >
                  <X className="vfit-svg-visible" size={16} />
                </button>
              </div>
            </div>

            <div className="adm-modal-body">

          {/* Visual Order Progress Stepper */}
          {selected.order_status === 'cancelled' ? (
            <div style={{ margin: '0.85rem 0', padding: '0.6rem 0.85rem', borderRadius: 8, backgroundColor: '#fff1f2', border: '1px solid #fecdd3', color: '#9f1239', fontSize: '0.82rem', fontWeight: 600 }}>
              Đơn hàng này đã bị hủy.
            </div>
          ) : (
            <div className="adm-order-stepper" aria-label="Tiến trình đơn hàng">
              {ORDER_STEPS.map((st, idx) => {
                const mappedStatus: OrderStatus =
                  selected.order_status === 'confirmed' ? 'pending' : selected.order_status;
                const currentIdx = ORDER_STEPS.findIndex((s) => s.key === mappedStatus);
                const stateClass = idx < currentIdx ? 'done' : idx === currentIdx ? 'current' : '';
                return (
                  <div key={st.key} className={`adm-step ${stateClass}`}>
                    {st.label}
                  </div>
                );
              })}
            </div>
          )}

          {(() => {
            const shipmentStatus = selectedShipment?.status;
            const shipmentTerminal = shipmentStatus === 'returned' || shipmentStatus === 'voided';
            const shipmentReturning = shipmentStatus === 'returning';
            const blocksPacking = nextTransition?.next === 'packing' && (!selectedShipment || shipmentTerminal);
            const blocksDispatch = nextTransition?.next === 'shipping' && (shipmentTerminal || shipmentReturning);
            const canAutoDeliver = shipmentStatus === 'in_transit' || shipmentStatus === 'delivered' || !selectedShipment;
            const blocksDelivered = nextTransition?.next === 'delivered' && !canAutoDeliver;

            let stepHint = '';
            if (selected.order_status === 'pending') {
              stepHint = 'Bấm "Xác nhận đơn" để mở mục thêm đơn vị vận chuyển.';
            } else if (selected.order_status === 'confirmed' && !selectedShipment) {
              stepHint = 'Hãy thêm đơn vị vận chuyển & mã vận đơn ở khung bên dưới để mở nút "Đóng gói".';
            } else if (selected.order_status === 'confirmed' && selectedShipment && !shipmentTerminal) {
              stepHint = 'Đã có vận đơn — bấm "Đóng gói" để chuyển sang bước 2.';
            } else if (selected.order_status === 'packing' && selectedShipment?.status === 'created') {
              stepHint = 'Bấm "Bàn giao vận chuyển" sẽ tự động chuyển cả vận đơn sang "Đang vận chuyển".';
            } else if (selected.order_status === 'shipping' && selectedShipment?.status === 'in_transit') {
              stepHint = 'Bấm "Đánh dấu đã giao" sẽ tự động cập nhật cả vận đơn sang "Đã giao".';
            } else if (selected.order_status === 'delivered' && selected.payment_method === 'cod' && selected.payment_status === 'unpaid') {
              stepHint = 'Bước cuối: xác nhận đã thu tiền COD ở khung màu xanh bên dưới.';
            }

            return (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '1rem',
                  margin: '0.85rem 0 1.15rem',
                  padding: '0.95rem 1.15rem',
                  borderRadius: '12px',
                  backgroundColor: '#f8fafc',
                  border: '1px solid #e2e8f0',
                }}
              >
                <div style={{ flex: '1 1 280px', minWidth: 0 }}>
                  <div style={{ fontSize: '0.73rem', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    Tổng giá trị đơn hàng
                  </div>
                  <strong className="tabular-nums" style={{ fontSize: '1.2rem', color: '#0f172a' }}>
                    {formatMoney(selected.total_amount)}
                  </strong>
                  {stepHint ? (
                    <div style={{ fontSize: '0.79rem', color: blocksPacking ? '#b45309' : '#475569', marginTop: '0.25rem' }}>
                      {stepHint}
                    </div>
                  ) : null}
                </div>

                {canWriteOrders && nextTransition && typeof ordersApi.adminUpdateStatus === 'function' ? (
                  shipmentTerminal && selected.order_status !== 'cancelled' && selected.order_status !== 'delivered' ? (
                    <span className="adm-tag warn">
                      Vận đơn đã {shipmentStatus === 'returned' ? 'hoàn hàng' : 'hủy'} — bấm Hủy đơn hàng bên dưới để đóng đơn & hoàn kho
                    </span>
                  ) : blocksDispatch ? (
                    <span className="adm-tag warn">
                      Vận đơn đang hoàn hàng — không thể bàn giao vận chuyển
                    </span>
                  ) : (
                    <div style={{ flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.35rem' }}>
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        {selected.order_status === 'shipping' && shipmentStatus === 'in_transit' ? (
                          <button
                            type="button"
                            className="ds-btn ds-btn--secondary ds-btn--sm"
                            style={{ color: '#b45309', borderColor: '#fcd34d' }}
                            disabled={busy}
                            onClick={() => void handleDeliveryFailed()}
                          >
                            Giao không thành công
                          </button>
                        ) : null}

                        {selected.order_status === 'shipping' && shipmentStatus === 'delivery_failed' ? (
                          <>
                            <button
                              type="button"
                              className="ds-btn ds-btn--secondary ds-btn--sm"
                              disabled={busy}
                              onClick={() => void handleRetryDelivery()}
                            >
                              Giao lại
                            </button>
                            <button
                              type="button"
                              className="ds-btn ds-btn--secondary ds-btn--sm"
                              style={{ color: '#be123c', borderColor: '#fda4af' }}
                              disabled={busy}
                              onClick={() => void handleReturnToWarehouse()}
                            >
                              Hoàn hàng về kho
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="ds-btn ds-btn--accent ds-btn--sm"
                            disabled={busy || blocksPacking || blocksDelivered}
                            title={
                              blocksPacking
                                ? 'Cần thêm đơn vị vận chuyển (tạo vận đơn) ở mục Vận chuyển bên dưới trước'
                                : blocksDelivered
                                  ? 'Cần chuyển vận đơn sang "Đang vận chuyển" hoặc "Đã giao" trước'
                                  : undefined
                            }
                            onClick={() => void advanceOrderStatus(nextTransition.next)}
                          >
                            {nextTransition.label}
                          </button>
                        )}
                      </div>
                      {blocksDelivered && shipmentStatus !== 'delivery_failed' ? (
                        <span style={{ fontSize: '0.75rem', color: '#92400e' }}>
                          Vận đơn đang ở trạng thái &ldquo;{shipmentStatus}&rdquo; — chưa thể đánh dấu đã giao
                        </span>
                      ) : null}
                    </div>
                  )
                ) : null}
              </div>
            );
          })()}

          {/* 2-Column Order Overview: Products + Shipping Address FIRST */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
              gap: '1rem',
              marginBottom: '1.15rem',
            }}
          >
            {selected.items && selected.items.length > 0 ? (
              <div style={{ padding: '1rem 1.1rem', borderRadius: '12px', backgroundColor: '#ffffff', border: '1px solid #e2e8f0' }}>
                <h3 style={{ margin: '0 0 0.7rem', fontSize: '0.86rem', fontWeight: 700, color: '#0f172a' }}>
                  Sản phẩm trong đơn ({selected.items.length})
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                  {selected.items.map((item) => (
                    <div
                      key={item.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: '0.65rem',
                        paddingBottom: '0.55rem',
                        borderBottom: '1px solid #f1f5f9',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: '0.84rem', color: '#0f172a' }}>
                          {item.product_name_snapshot}
                        </div>
                        <div style={{ fontSize: '0.76rem', color: '#64748b', marginTop: '0.15rem' }}>
                          Size {item.size_snapshot} · {item.color_snapshot} × {item.quantity}
                        </div>
                      </div>
                      <strong className="tabular-nums" style={{ fontSize: '0.84rem', color: '#0f172a', whiteSpace: 'nowrap' }}>
                        {formatMoney(item.subtotal)}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {selected.shipping_address_snapshot ? (
              <div style={{ padding: '1rem 1.1rem', borderRadius: '12px', backgroundColor: '#ffffff', border: '1px solid #e2e8f0' }}>
                <h3 style={{ margin: '0 0 0.7rem', fontSize: '0.86rem', fontWeight: 700, color: '#0f172a' }}>
                  Người nhận & Địa chỉ giao hàng
                </h3>
                <div style={{ fontSize: '0.85rem', color: '#334155', lineHeight: 1.6 }}>
                  <div style={{ fontWeight: 600, color: '#0f172a' }}>
                    {selected.shipping_address_snapshot.recipient_name}{' '}
                    <span style={{ fontWeight: 500, color: '#64748b' }}>
                      · {selected.shipping_address_snapshot.phone}
                    </span>
                  </div>
                  <div style={{ marginTop: '0.2rem' }}>
                    {selected.shipping_address_snapshot.address_detail}, {selected.shipping_address_snapshot.ward},{' '}
                    {selected.shipping_address_snapshot.district}, {selected.shipping_address_snapshot.province}
                  </div>
                  {selected.customer_note ? (
                    <div style={{ marginTop: '0.55rem', padding: '0.45rem 0.65rem', borderRadius: '8px', background: '#f8fafc', fontSize: '0.78rem', color: '#475569' }}>
                      <strong>Ghi chú:</strong> {selected.customer_note}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          {/* Applied vouchers summary */}
          {selected.promotion_snapshot ? (
            <div style={{ marginBottom: '1rem' }}>
              <OrderAppliedVouchers order={selected} />
            </div>
          ) : null}

          {/* Shipment & Return panels only when relevant to the current stage */}
          {selected.order_status !== 'pending' ? (
            <div style={{ marginBottom: '1rem' }}>
              <ShipmentPanel
                key={`${selected.id}-${shipmentVersion}`}
                orderId={selected.id}
                orderStatus={selected.order_status}
                admin
                hideTransitionControls
                canWrite={canWriteOrders}
                canReconcile={canWritePayments}
                paymentStatus={selected.payment_status}
                paymentMethod={selected.payment_method}
                totalAmount={selected.total_amount}
                onShipmentChange={handleShipmentChange}
              />
            </div>
          ) : null}

          {selected.order_status === 'delivered' || selected.payment_status === 'paid' ? (
            <div style={{ marginBottom: '1rem' }}>
              <ReturnPanel
                key={`return-${selected.id}`}
                order={selected}
                admin
                canDecide={canWriteOrders}
                canReceive={canReceiveReturns}
                canRefund={canWritePayments}
                onRequireCodConfirm={handleRequireCodConfirm}
              />
            </div>
          ) : null}

          {canWritePayments &&
          selected.payment_method === 'cod' &&
          selected.payment_status === 'unpaid' &&
          selected.order_status === 'delivered' &&
          selected.payment_id ? (
            <div
              ref={codSectionRef}
              className={codHighlight ? 'adm-cod-highlight' : undefined}
              style={{ padding: '1rem', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--color-success-bg)', border: '1px solid var(--color-success-border)', marginBottom: '1rem', display: 'flex', flexDirection: 'column', gap: '0.625rem' }}
            >
              <div className="ds-field">
                <label htmlFor="adm-cod-reason" className="ds-label">
                  Lý do xác nhận
                </label>
                <input
                  id="adm-cod-reason"
                  className="ds-input"
                  value={reason}
                  maxLength={180}
                  placeholder="Ví dụ: Đối soát bưu tá đã thu đủ tiền mặt…"
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
              <div>
                <button
                  type="button"
                  className="ds-btn ds-btn--primary ds-btn--sm"
                  disabled={busy || !reason.trim()}
                  onClick={() => void confirmCod()}
                >
                  <CheckCircle2 size={15} strokeWidth={1.75} aria-hidden="true" />
                  <span>{busy ? 'Đang xử lý…' : 'Xác nhận đã thu COD'}</span>
                </button>
              </div>
            </div>
          ) : null}

          {canWriteOrders && selected.order_status !== 'delivered' && selected.order_status !== 'cancelled' ? (() => {
            const shipmentBlocksCancel = Boolean(
              selectedShipment && selectedShipment.status !== 'returned' && selectedShipment.status !== 'voided',
            );
            const paidBlocksCancel = selected.payment_status === 'paid';
            const cancelBlockedReason = paidBlocksCancel
              ? 'Đơn đã thanh toán không thể hủy trực tiếp — hãy xử lý qua quy trình trả hàng / hoàn tiền.'
              : shipmentBlocksCancel
                ? 'Vận đơn đang hoạt động — cần hủy vận đơn hoặc hoàn hàng ở mục Theo dõi vận chuyển trước khi hủy đơn.'
                : '';

            return (
              <div style={{ padding: '0.85rem', borderRadius: 'var(--radius-md)', backgroundColor: '#fff1f2', border: '1px solid #fecdd3', marginBottom: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {cancelBlockedReason ? (
                  <p style={{ margin: 0, fontSize: '0.8rem', color: '#9f1239' }}>{cancelBlockedReason}</p>
                ) : null}
                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'end' }}>
                  <div className="ds-field" style={{ flex: '1 1 220px' }}>
                    <label htmlFor="adm-cancel-note" className="ds-label">
                      Hủy đơn hàng (nhập lý do bắt buộc)
                    </label>
                    <input
                      id="adm-cancel-note"
                      className="ds-input"
                      value={cancelNote}
                      maxLength={255}
                      disabled={Boolean(cancelBlockedReason)}
                      placeholder="Ví dụ: Khách yêu cầu hủy / Hoàn hàng về kho…"
                      onChange={(e) => setCancelNote(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="ds-btn ds-btn--secondary ds-btn--sm"
                    style={{ color: '#be123c', borderColor: '#fda4af' }}
                    disabled={busy || !cancelNote.trim() || Boolean(cancelBlockedReason)}
                    onClick={() => void handleCancelOrder()}
                  >
                    <XCircle size={15} aria-hidden="true" />
                    <span>Hủy đơn</span>
                  </button>
                </div>
              </div>
            );
          })() : null}

          {canWritePayments && selected.payment_status === 'paid' && selected.payment_id ? (
            <div style={{ padding: '0.85rem', borderRadius: 'var(--radius-md)', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', marginBottom: '1rem', display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'end' }}>
              <div className="ds-field" style={{ width: '160px' }}>
                <label htmlFor="adm-refund-amount" className="ds-label">Số tiền hoàn (VND)</label>
                <input
                  id="adm-refund-amount"
                  disabled={pendingRefund}
                  className="ds-input"
                  placeholder={String(selected.total_amount)}
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value.replace(/[^0-9]/g, ''))}
                />
              </div>
              <div className="ds-field" style={{ flex: '1 1 220px' }}>
                <label htmlFor="adm-refund-reason" className="ds-label">Lý do hoàn tiền</label>
                <input
                  id="adm-refund-reason"
                  disabled={pendingRefund}
                  className="ds-input"
                  maxLength={180}
                  placeholder="Ví dụ: Hoàn tiền sản phẩm lỗi size…"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="ds-btn ds-btn--secondary ds-btn--sm"
                disabled={busy || !refundAmount.trim() || !refundReason.trim()}
                onClick={() => void handleCreateRefund()}
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>{pendingRefund ? 'Kiểm tra / thử lại yêu cầu hoàn tiền' : 'Tạo hoàn tiền'}</span>
              </button>
            </div>
          ) : null}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
            <div>
              <h3 style={{ margin: '0 0 0.5rem', fontSize: '0.875rem' }}>Lịch sử thanh toán</h3>
              {events.length ? (
                <ul className="cm-timeline">
                  {events.map((e) => (
                    <li key={e.id}>
                      {PAYMENT_STATUS_LABELS[e.old_status] || e.old_status} →{' '}
                      {PAYMENT_STATUS_LABELS[e.new_status] || e.new_status} ·{' '}
                      {new Date(e.created_at).toLocaleString('vi-VN')}
                      {e.reason ? ` · ${e.reason}` : ''}
                    </li>
                  ))}
                </ul>
              ) : (
                <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>Chưa có sự kiện.</p>
              )}
            </div>

            <div>
              <h3 style={{ margin: '0 0 0.35rem', fontSize: '0.875rem' }}>Yêu cầu hoàn tiền</h3>
              <p style={{ margin: '0 0 0.625rem', fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                Các yêu cầu của đơn đang chọn. Số tiền chờ xử lý chưa được xác nhận hoàn.
              </p>

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
                <div className="ds-field" style={{ minWidth: '140px', flex: '1 1 140px' }}>
                  <label htmlFor="adm-order-refund-status" className="ds-label">Trạng thái hoàn tiền</label>
                  <select
                    id="adm-order-refund-status"
                    className="ds-select"
                    value={refundStatusFilter}
                    onChange={(e) => setRefundStatusFilter(e.target.value)}
                  >
                    <option value="all">Tất cả</option>
                    <option value="pending_external">Chờ xử lý</option>
                    <option value="approved">Đã duyệt</option>
                    <option value="rejected">Từ chối</option>
                    <option value="processing">Đang xử lý</option>
                    <option value="failed">Thất bại</option>
                    <option value="requires_reconciliation">Cần đối soát</option>
                  </select>
                </div>
                <div className="ds-field" style={{ minWidth: '130px' }}>
                  <label htmlFor="adm-order-refund-from" className="ds-label">Từ ngày</label>
                  <input id="adm-order-refund-from" className="ds-input" type="date" value={refundFrom} onChange={(e) => setRefundFrom(e.target.value)} />
                </div>
                <div className="ds-field" style={{ minWidth: '130px' }}>
                  <label htmlFor="adm-order-refund-to" className="ds-label">Đến ngày</label>
                  <input id="adm-order-refund-to" className="ds-input" type="date" value={refundTo} onChange={(e) => setRefundTo(e.target.value)} />
                </div>
              </div>

              {refunds.length ? (
                <ul className="cm-timeline">
                  {refunds
                    .filter(
                      (r) =>
                        (refundStatusFilter === 'all' || r.status === refundStatusFilter) &&
                        (!refundFrom || new Date(r.created_at).getTime() >= new Date(`${refundFrom}T00:00:00`).getTime()) &&
                        (!refundTo || new Date(r.created_at).getTime() <= new Date(`${refundTo}T23:59:59.999`).getTime()),
                    )
                    .map((r) => {
                      const detailData = inlineRefundEvents[r.id];
                      return (
                        <li key={r.id} style={{ paddingBottom: '0.625rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem' }}>
                            <div>
                              <strong className="tabular-nums">{formatMoney(r.amount)}</strong> ·{' '}
                              <span className={`adm-tag ${refundStatusClass(r.status)}`}>
                                {REFUND_STATUS_LABELS[r.status] || r.status}
                              </span>{' '}
                              · {r.reason}
                            </div>
                            {typeof paymentsApi.refundEvents === 'function' && (
                              <button
                                type="button"
                                className="ds-btn ds-btn--ghost ds-btn--sm"
                                disabled={inlineEventsLoadingId === r.id}
                                onClick={() => void loadInlineRefundHistory(r.id)}
                              >
                                <History size={13} aria-hidden="true" />
                                <span>{detailData ? 'Cập nhật lịch sử' : 'Xem lịch sử'}</span>
                              </button>
                            )}
                          </div>

                          <AdminRefundActions
                            key={`${r.id}:${r.status}:${detailData?.refund.evidence_recorded ? 'ev' : 'noev'}`}
                            refund={{
                              ...r,
                              payment_method: selected.payment_method ?? undefined,
                              evidence_recorded: detailData?.refund.evidence_recorded,
                              approved_by: detailData?.refund.approved_by,
                            }}
                            actorId={actorId}
                            permissions={refundPermissions}
                            onUpdate={async () => {
                              if (selected.payment_id) {
                                setRefunds(await paymentsApi.refunds(selected.payment_id));
                              }
                              if (detailData && typeof paymentsApi.refundEvents === 'function') {
                                const updatedDetail = await paymentsApi.refundEvents(r.id);
                                setInlineRefundEvents((prev) => ({ ...prev, [r.id]: updatedDetail }));
                              }
                            }}
                          />

                          {detailData && (
                            <div style={{ marginTop: '0.5rem', padding: '0.625rem', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)', fontSize: '0.75rem' }}>
                              {detailData.return_request && (
                                <p style={{ margin: '0 0 0.35rem' }}>
                                  <strong>Liên kết trả hàng:</strong> <code>{detailData.return_request.id.slice(0, 12)}…</code> ({detailData.return_request.status})
                                </p>
                              )}
                              {detailData.evidence && (
                                <p style={{ margin: '0 0 0.35rem', color: '#92400e' }}>
                                  <strong>Chứng từ thủ công (chưa xác minh):</strong> {detailData.evidence.recorded_by_email || detailData.evidence.recorded_by} · {new Date(detailData.evidence.transfer_recorded_at).toLocaleString('vi-VN')}
                                </p>
                              )}
                              {detailData.events.length > 0 ? (
                                <ul style={{ margin: 0, paddingLeft: '1rem' }}>
                                  {detailData.events.map((ev) => (
                                    <li key={ev.id}>
                                      {ev.old_status} → {ev.new_status} · {ev.actor_email || ev.actor_id} · {new Date(ev.created_at).toLocaleString('vi-VN')}
                                      {ev.note ? ` · ${ev.note}` : ''}
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <p style={{ margin: 0, color: 'var(--color-text-muted)' }}>Chưa có sự kiện chuyển trạng thái.</p>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                </ul>
              ) : (
                <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
                  Chưa có yêu cầu hoàn tiền.
                </p>
              )}
            </div>
          </div>
            </div>
          </div>
        </div>
      ) : null}
      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        description={confirmState?.description ?? ''}
        confirmLabel={confirmState?.confirmLabel ?? 'Xác nhận'}
        tone={confirmState?.tone ?? 'primary'}
        busy={busy}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          const fn = confirmState?.action;
          setConfirmState(null);
          if (fn) void fn();
        }}
      />
    </div>
  );
}
