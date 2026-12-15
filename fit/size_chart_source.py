"""Resolve explicitly selected size-chart sources for fit."""
import hashlib
import json
from pathlib import Path

CHARTS = {
    "tshirt": "tshirt.json",
    "t_shirt": "tshirt.json",
    "shirt": "shirt.json",
    "pants": "pants.json",
    "trousers": "pants.json",
}
CHART_DIRECTORY = Path(__file__).resolve().parents[1] / "garment" / "size_chart" / "charts"


def resolve_external_chart(category, size, supplied_chart=None):
    if supplied_chart is not None:
        if not supplied_chart:
            raise ValueError("Bảng size được cung cấp đang trống.")
        chart = supplied_chart
        source = "customer"
        version = None
    else:
        filename = CHARTS.get(category.lower())
        if filename is None:
            raise ValueError("Chưa có bảng size chung cho loại trang phục này.")
        data = (CHART_DIRECTORY / filename).read_bytes()
        chart = json.loads(data)["sizes"]
        source = "category_default"
        version = hashlib.sha256(data).hexdigest()
    specs = chart.get(size)
    if not isinstance(specs, dict) or not specs:
        raise ValueError(f"Không có thông số cho size {size}.")
    return specs, {"source": source, "version": version, "size": size,
                   "unit": "cm", "measurement_type": "garment"}
