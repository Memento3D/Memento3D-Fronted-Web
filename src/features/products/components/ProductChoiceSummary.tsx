import { Alert, Button } from 'antd';
import { formatCurrency } from '../../orders/utils/orderFormatters';
import type { ProductChoice } from '../utils/productChoice';

/** Shows the product a custom print order started from, with the listed price marked as a reference only. */
export function ProductChoiceSummary({ choice, onRemove }: {
  choice: Omit<ProductChoice, 'productId'>; onRemove?: () => void;
}) {
  const options = [choice.size, choice.material, choice.base].filter(Boolean).join(' · ');
  return <Alert type="info" showIcon style={{ marginBottom: 16 }}
    title={`Món đã chọn: ${choice.name}, số lượng ${choice.quantity}`}
    description={<>
      {options && <div>{options}</div>}
      {choice.note && <div>Ghi chú chế tác: {choice.note}</div>}
      <div>Giá niêm yết {formatCurrency(choice.listedPrice, 'VND')} chỉ để tham khảo. Xưởng sẽ báo giá trước khi thanh toán.</div>
    </>}
    action={onRemove && <Button size="small" onClick={onRemove}>Bỏ món này</Button>} />;
}
