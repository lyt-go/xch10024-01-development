import { MODULE_BY_KEY } from '@/data/modules'
import { allRows, listRows, resetRows, saveMany, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow, ModuleMeta, OverviewResult, PageResult } from '@/data/types'
import { domainFor } from '@/domain'
import {
  CREDENTIAL_MODULE,
  buildCredential,
  departureCheck,
  handoverConfirmations,
  pendingConflictsFor,
} from '@/domain/shift'

// 会写进数据的「往回走」动作：命中就把这条记录标成异常态，看板上能一眼看出来。
const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

export function moduleMeta(key: string): ModuleMeta {
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) {
    throw new Error(`没有登记名为 ${key} 的业务模块`)
  }
  return meta
}

export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  if (pairs.length === 0) {
    return rows
  }
  return rows.filter((row) =>
    pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())),
  )
}

export function listEntries(key: string, filters: Record<string, string> = {}): PageResult {
  const matched = filterRows(listRows(key), filters)
  return { items: matched, total: matched.length, page: 1, size: matched.length }
}

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  if (meta.readonly) {
    return { ok: false, message: `${meta.entity}是只读留档，只能由确认出发生成` }
  }
  const missing = domainFor(key).validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  // 到访记录登记的点位必须和本班出发凭据的第一站一致：别把另一条路线的站点登记成第一站。
  if (key === 'visit') {
    const point = (values['点位名称'] ?? '').trim()
    const mismatch = firstStopMismatch(point)
    if (mismatch) return { ok: false, message: mismatch }
  }
  const rows = listRows(key)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: meta.statuses[0],
    pending: true,
    abnormal: false,
  }
  saveRows(key, [...rows, entry])
  return { ok: true, message: `${meta.entity}已登记` }
}

/**
 * 到访记录点位与最近一次出发凭据的第一站不一致时给出提示；
 * 另一条路线的落脚点（东门 / 林站）不能顶替本班第一站。
 */
function firstStopMismatch(point: string): string | null {
  if (!point) return null
  const latest = [...listRows('credential')].sort((a, b) => Number(b.id) - Number(a.id))[0]
    ?? [...listRows('shift')]
      .filter((row) => row['出发凭据'])
      .sort((a, b) => Number(b.id) - Number(a.id))[0]
  if (!latest) return null
  const firstStop = String(latest['第一站'] ?? '').trim()
  if (!firstStop || point === firstStop) return null
  const alternatives = handoverConfirmations().map((item) => item.place)
  if (alternatives.includes(point)) {
    return `本班出发凭据的第一站是「${firstStop}」，另一条路线的「${point}」不能登记为本班第一站`
  }
  return null
}

export function runAction(key: string, id: number, action: string): ActionResult {
  const meta = moduleMeta(key)
  const target = domainFor(key).actionTarget(action)
  if (!target) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  const hold = meta.hold
  if (hold && action === hold.action) {
    const link = rows[index][hold.match_field]
    if (!link || listRows(hold.source).some(row => row[hold.match_field] === link && row.status === hold.source_status)) {
      return { ok: false, message: hold.message }
    }
  }
  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const updated: EntryRow = {
    ...rows[index],
    status: target,
    pending: target !== lastStatus && target !== '已确认',
    abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
  }
  const next = [...rows]
  next[index] = updated
  saveRows(key, next)
  return { ok: true, message: `${meta.entity}已${action}，当前状态「${target}」` }
}

/** 确认出发的入参：实际走的路线（按路段编号）、核查理由与出发时刻。 */
export type DepartureInput = {
  routeCode: string
  reason: string
  departureTime?: string
}

function clockNow(): string {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(now.getHours())}:${pad(now.getMinutes())}`
}

/**
 * 确认出发：先按当前落盘的数据重新核查一遍再落盘。
 * 这样即使另一个窗口刚把北段改回封闭、或刚发出确认请求，
 * 这里也不会再给出北段的出发凭据；核查通过时，把实际路段、
 * 第一站与核查理由一次写进班次记录和一条只读出发凭据。
 */
export function confirmDeparture(shiftId: number, input: DepartureInput): ActionResult {
  const meta = moduleMeta('shift')
  const check = departureCheck(shiftId)
  if (!check) {
    return { ok: false, message: `没有找到编号为 ${shiftId} 的${meta.entity}` }
  }
  if (!check.awaiting) {
    return { ok: false, message: '本班已出发，出发凭据已留档，不能再重复确认出发' }
  }
  const route = check.routes.find((item) => item.code === input.routeCode)
  if (!route) {
    return { ok: false, message: `没有找到路段编号为 ${input.routeCode} 的步行路线` }
  }
  if (!route.available) {
    return { ok: false, message: `不能放行 ${route.code}：${route.reason || '路线尚未确认可通行'}` }
  }
  // 交接处针对这条路线的待确认请求，先办结再走，避免和刚发出的请求冲突。
  const conflicts = pendingConflictsFor(route)
  if (conflicts.length) {
    return {
      ok: false,
      message: `交接处还有针对 ${route.code} 的待确认请求（编号 ${conflicts
        .map((item) => item.hazardId)
        .join('、')}），请先办结再确认出发`,
    }
  }
  const reason = input.reason.trim()
  if (!reason) {
    return { ok: false, message: '请填写核查理由' }
  }
  const departureTime = input.departureTime?.trim() || clockNow()
  const basis = [
    `步行路线 ${route.code}（已确认可通行）`,
    ...route.passing.map((code) => `路况异常 ${code}：可通行`),
    '交接处无待确认请求',
  ].join('；')
  const credential = buildCredential(route, reason, basis, departureTime)

  const credentialRows = listRows(CREDENTIAL_MODULE)
  const credentialId = Math.max(0, ...credentialRows.map((row) => Number(row.id) || 0)) + 1
  const credentialNo = `CRED-${String(credentialId).padStart(4, '0')}`
  const credentialEntry: EntryRow = {
    id: credentialId,
    班次编号: String(shiftId),
    出发人员: String(check.shift['出发人员'] ?? ''),
    出发时刻: departureTime,
    实际路段: credential['实际路段'],
    第一站: credential['第一站'],
    核查理由: credential['核查理由'],
    核查依据: credential['核查依据'],
    凭据编号: credentialNo,
    status: '已留档',
    pending: false,
    abnormal: false,
  }

  const shifts = listRows('shift')
  const index = shifts.findIndex((row) => Number(row.id) === shiftId)
  const updated: EntryRow = {
    ...shifts[index],
    status: '已确认',
    pending: false,
    abnormal: false,
    出发时刻: departureTime,
    出发路线: route.code,
    实际路段: credential['实际路段'],
    第一站: credential['第一站'],
    核查理由: credential['核查理由'],
    核查依据: credential['核查依据'],
    出发凭据: credentialNo,
  }
  const next = [...shifts]
  next[index] = updated
  saveMany({ shift: next, [CREDENTIAL_MODULE]: [...credentialRows, credentialEntry] })
  return {
    ok: true,
    message: `本班已确认出发（${route.code}，第一站 ${route.firstStop}），出发凭据 ${credentialNo} 已留档`,
  }
}

export function resetModule(key: string): PageResult {
  resetRows(key)
  return listEntries(key)
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function exportEntries(
  key: string,
  filters: Record<string, string> = {},
): { filename: string; content: string } {
  const meta = moduleMeta(key)
  const header = ['id', ...meta.fields, 'status']
  const lines = [header.map(csvCell).join(',')]
  for (const row of filterRows(listRows(key), filters)) {
    lines.push([row.id, ...meta.fields.map((field) => row[field] ?? ''), row.status].map(csvCell).join(','))
  }
  return { filename: `${meta.key}.csv`, content: `\uFEFF${lines.join('\n')}` }
}

export function downloadEntries(key: string, filters: Record<string, string> = {}): void {
  const { filename, content } = exportEntries(key, filters)
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function loadOverview(): OverviewResult {
  const rows = allRows()
  const modules = [...MODULE_BY_KEY.values()].map((meta) => {
    const entries = rows[meta.key] ?? []
    return {
      name: meta.name,
      created: entries.length,
      pending: entries.filter((row) => row.pending).length,
      abnormal: entries.filter((row) => row.abnormal).length,
    }
  })
  const cards = [
    { label: '业务模块', value: modules.length },
    { label: '登记总量', value: modules.reduce((sum, item) => sum + item.created, 0) },
    { label: '待处理', value: modules.reduce((sum, item) => sum + item.pending, 0) },
    { label: '异常量', value: modules.reduce((sum, item) => sum + item.abnormal, 0) },
  ]
  return { cards, modules }
}
