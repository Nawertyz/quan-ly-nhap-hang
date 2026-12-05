/** Nhập hàng loạt sản phẩm từ file Excel. Phần phân tích thuần (dễ kiểm thử), phần đọc/ghi file ở dưới. */
export interface ParsedProduct {
  sku: string
  name: string
  category: string | null
  selling_price_vnd: number
  low_stock_threshold: number
}

export interface ParseResult {
  products: ParsedProduct[]
  errors: string[]
}

export const TEMPLATE_HEADERS = ['SKU', 'Tên sản phẩm', 'Nhóm', 'Giá bán (VND)', 'Ngưỡng cảnh báo tồn']

const norm = (v: unknown) => String(v ?? '').trim()
const stripAccents = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase()

function toNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  const t = String(v).replace(/[\s₫đ]/gi, '')
  // "1.5" / "12,50" là số thập phân (sẽ bị báo không hợp lệ); "120.000" / "1,200,000" là dấu phân cách hàng nghìn
  if (/^\d+[.,]\d{1,2}$/.test(t)) return Number(t.replace(',', '.'))
  const n = Number(t.replace(/[.,]/g, ''))
  return Number.isFinite(n) ? n : null
}

/** rows: mảng các dòng (mỗi dòng là mảng ô), dòng đầu là tiêu đề. existingSkus: SKU đã có để báo trùng. */
export function parseProductRows(rows: unknown[][], existingSkus: Set<string> = new Set(), defaultThreshold = 5): ParseResult {
  const errors: string[] = []
  const products: ParsedProduct[] = []
  if (rows.length < 2) return { products, errors: ['File không có dòng dữ liệu nào.'] }

  const header = rows[0].map((h) => stripAccents(norm(h)))
  const find = (...keys: string[]) => header.findIndex((h) => keys.some((k) => h.includes(k)))
  const idx = {
    sku: find('sku', 'ma'),
    name: find('ten'),
    category: find('nhom', 'danh muc', 'loai'),
    price: find('gia ban', 'gia'),
    threshold: find('nguong', 'canh bao'),
  }
  if (idx.sku < 0 || idx.name < 0 || idx.price < 0) {
    return { products, errors: ['Thiếu cột bắt buộc. File cần có: SKU, Tên sản phẩm, Giá bán (VND). Hãy tải file mẫu.'] }
  }

  const seen = new Set<string>()
  rows.slice(1).forEach((r, i) => {
    const line = i + 2
    if (r.every((c) => norm(c) === '')) return
    const sku = norm(r[idx.sku])
    const name = norm(r[idx.name])
    const price = toNumber(r[idx.price])
    const th = idx.threshold >= 0 ? toNumber(r[idx.threshold]) : null
    if (!sku) return void errors.push(`Dòng ${line}: thiếu SKU.`)
    if (!name) return void errors.push(`Dòng ${line}: thiếu tên sản phẩm.`)
    if (price === null || price < 0 || !Number.isInteger(price)) return void errors.push(`Dòng ${line} (${sku}): giá bán không hợp lệ.`)
    if (th !== null && (th < 0 || !Number.isInteger(th))) return void errors.push(`Dòng ${line} (${sku}): ngưỡng cảnh báo không hợp lệ.`)
    const key = sku.toLowerCase()
    if (existingSkus.has(key)) return void errors.push(`Dòng ${line}: SKU "${sku}" đã có trong hệ thống, bỏ qua.`)
    if (seen.has(key)) return void errors.push(`Dòng ${line}: SKU "${sku}" bị trùng trong file, bỏ qua.`)
    seen.add(key)
    products.push({ sku, name, category: idx.category >= 0 ? norm(r[idx.category]) || null : null, selling_price_vnd: price, low_stock_threshold: th ?? defaultThreshold })
  })
  return { products, errors }
}

export async function readProductFile(file: File): Promise<unknown[][]> {
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await file.arrayBuffer())
  const ws = wb.worksheets[0]
  if (!ws) return []
  const rows: unknown[][] = []
  ws.eachRow({ includeEmpty: false }, (row) => {
    const cells: unknown[] = []
    for (let c = 1; c <= TEMPLATE_HEADERS.length + 3; c++) {
      const v = row.getCell(c).value
      cells.push(v && typeof v === 'object' && 'text' in v ? (v as { text: string }).text : v && typeof v === 'object' && 'result' in v ? (v as { result: unknown }).result : v)
    }
    rows.push(cells)
  })
  return rows
}

export async function downloadProductTemplate(): Promise<void> {
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Sản phẩm')
  ws.addRow(TEMPLATE_HEADERS).font = { bold: true }
  ws.addRow(['XE-001', 'Xe đẩy mini', 'Đồ chơi', 120000, 5])
  ws.columns = [{ width: 14 }, { width: 36 }, { width: 18 }, { width: 16 }, { width: 22 }]
  const buf = await wb.xlsx.writeBuffer()
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'mau-nhap-san-pham.xlsx'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
