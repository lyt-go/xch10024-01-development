<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button v-if="!meta.readonly" class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据{{ meta.readonly ? '，确认出发后会在这里生成' : `，可先登记${meta.entity}` }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <div v-if="departureId !== null && departureRow" class="modal-backdrop" data-testid="departure-modal">
      <div class="modal">
        <h3>出发核查 · {{ departureRow['出发人员'] }} → {{ departureRow['接替人员'] }}</h3>
        <p class="muted">交接地点 {{ departureRow['交接地点'] }}，从本页直接核查并放行本班。</p>
        <template v-if="departureCheck">
          <p v-if="!departureCheck.awaiting" class="muted" data-testid="departure-already">
            本班已出发（{{ departureCheck.archived?.time }}），凭据 {{ departureCheck.archived?.credentialNo }} 已留档，不能再重复确认。
          </p>
          <p v-if="departureCheck.pendingRequest" class="warn" data-testid="pending-request">
            交接处还有待确认请求（编号 {{ departureCheck.pendingRequest.join('、') }}）。请先办结再确认出发。
          </p>
          <p data-testid="departure-allowed" class="muted">
            可放行：{{ departureCheck.allowed.length ? departureCheck.allowed.map((item) => `${item.code}（第一站 ${item.firstStop}）`).join('；') : '无' }}
          </p>
          <p v-for="route in departureCheck.shut" :key="`shut-${route.code}`" class="warn" :data-testid="`shut-${route.code}`">
            {{ route.code }} 不可放行：{{ route.reason }}
          </p>
          <label v-if="departureCheck.awaiting && departureCheck.allowed.length" class="create-field">
            <span>本班实际走的路线（按路段编号）</span>
            <select v-model="departureRoute" data-testid="departure-route">
              <option value="">请选择路线</option>
              <option v-for="route in departureCheck.allowed" :key="route.code" :value="route.code">
                {{ route.code }} · 第一站 {{ route.firstStop }} · 约 {{ route.eta }} 分钟
              </option>
            </select>
          </label>
          <label v-if="departureCheck.awaiting && departureCheck.allowed.length" class="create-field">
            <span>核查理由（会写进出发凭据）</span>
            <textarea v-model="departureReason" rows="3" data-testid="departure-reason" />
          </label>
          <p v-if="departureCheck.archived" class="muted" data-testid="departure-archive">
            实际路段：{{ departureCheck.archived.corridor }}；第一站：{{ departureCheck.archived.firstStop }}；核查理由：{{ departureCheck.archived.reason }}
          </p>
        </template>
        <div class="page-actions">
          <button class="btn" type="button" @click="closeDeparture">关闭</button>
          <button
            v-if="departureCheck?.awaiting && departureCheck.allowed.length"
            class="btn primary"
            data-testid="departure-confirm"
            type="button"
            @click="confirmDepartureAction"
          >
            确认出发
          </button>
        </div>
      </div>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  confirmDeparture,
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
} from '@/api/local-service'
import { departureCheck as readDepartureCheck } from '@/domain/shift'
import type { DepartureCheck } from '@/domain/shift'
import type { EntryRow } from '@/data/types'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const departureId = ref<number | null>(null)
const departureRoute = ref('')
const departureReason = ref('')
const departureCheck = ref<DepartureCheck | null>(null)
const departureRow = computed(() =>
  departureId.value === null ? undefined : rows.value.find((row) => Number(row.id) === departureId.value),
)
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

function openDeparture(row: EntryRow) {
  departureId.value = Number(row.id)
  departureRoute.value = ''
  departureReason.value = ''
  departureCheck.value = readDepartureCheck(Number(row.id)) ?? null
  errorMessage.value = ''
}

function closeDeparture() {
  departureId.value = null
  departureCheck.value = null
}

function confirmDepartureAction() {
  if (departureId.value === null) return
  errorMessage.value = ''
  if (!departureRoute.value) {
    errorMessage.value = '请先选择本班实际走的路线'
    return
  }
  if (!departureReason.value.trim()) {
    errorMessage.value = '请填写核查理由'
    return
  }
  const result = confirmDeparture(departureId.value, {
    routeCode: departureRoute.value,
    reason: departureReason.value,
  })
  if (!result.ok) {
    errorMessage.value = result.message
    departureCheck.value = readDepartureCheck(departureId.value) ?? null
    return
  }
  closeDeparture()
  void reload()
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  if (action === '确认出发') {
    openDeparture(row)
    return
  }
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(reload)
</script>
