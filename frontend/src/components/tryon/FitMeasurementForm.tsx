import { FitMeasurement } from '../../api/productFitApi';

export const FIT_DIMENSIONS = [
  ['bust', 'Vòng ngực tại điểm đầy nhất', 'full_bust'],
  ['shoulder', 'Rộng thẳng giữa hai điểm vai', 'across_shoulder'],
  ['waist', 'Vòng eo (chỉ nhập khi muốn ghi đè)', 'natural_waist'],
  ['hip', 'Vòng hông tại điểm đầy nhất', 'full_hip'],
] as const;

export function manualFitMeasurement(key: string, value: number, position: string): FitMeasurement {
  return { value, position, unit: 'cm', kind: key === 'shoulder' ? 'linear_length' : 'circumference',
    method: 'manual_tape', provenance: 'user_entered' };
}

interface Props {
  values: Record<string, string>;
  category: 'tops' | 'pants';
  change: (key: string, value: string) => void;
  waistPosition: string;
  setWaistPosition: (value: string) => void;
  confirmedGarment: boolean;
  setConfirmedGarment: (value: boolean) => void;
  hasManualChart: boolean;
  preference: string;
  setPreference: (value: string) => void;
  onEvaluate: () => void;
  needsMeasurements?: boolean;
  busy: boolean;
}

export function FitMeasurementForm(props: Props) {
  const dimensions = props.category === 'pants'
    ? FIT_DIMENSIONS.filter(([key]) => key === 'waist' || key === 'hip')
    : FIT_DIMENSIONS.filter(([key]) => key === 'bust' || key === 'shoulder' || key === 'waist');
  return <details open={props.needsMeasurements}>
    <summary>Số đo dùng để đánh giá fit</summary>
    <p>Fit tự dùng số đo đã lưu của body model; bạn không cần nhập lại. Số đo suy ra từ model là ước lượng. Form này chỉ để xem hoặc ghi đè thủ công. Với quần, Fit tự chọn số đo eo ở vị trí tương thích với cạp của chart.</p>
    {dimensions.map(([key, label]) => <label key={key}>
      {label} (cm)
      <input type="number" min="0.1" step="any" value={props.values[key] ?? ''}
        onChange={(event) => props.change(key, event.target.value)} />
    </label>)}
    <label>Vị trí đo eo
      <select value={props.waistPosition} onChange={(event) => props.setWaistPosition(event.target.value)}>
        <option value="natural_waist">Eo tự nhiên</option>
        <option value="waistband_low_rise">Cao độ cạp thấp</option>
        <option value="waistband_mid_rise">Cao độ cạp giữa</option>
        <option value="waistband_high_rise">Cao độ cạp cao</option>
      </select>
    </label>
    <label>Gu mặc
      <select value={props.preference} onChange={(event) => props.setPreference(event.target.value)}>
        <option value="regular">Vừa tiêu chuẩn</option>
        <option value="slim">Ôm</option>
        <option value="oversized">Rộng</option>
      </select>
    </label>
    {props.hasManualChart && <label>
      <input type="checkbox" checked={props.confirmedGarment}
        onChange={(event) => props.setConfirmedGarment(event.target.checked)} />
      Tôi xác nhận chart nhập là số đo thành phẩm bằng cm (ngực, eo, hông đo vòng, vai đo thẳng)
      và có cùng vị trí đo với số đo cơ thể ở trên.
    </label>}
    <button type="button" disabled={props.busy} onClick={props.onEvaluate}>Đánh giá theo số đo</button>
  </details>;
}
