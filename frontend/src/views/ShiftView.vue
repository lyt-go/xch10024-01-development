<template>
  <section class="page shift-page" data-module="shift">
    <header class="page-head">
      <div>
        <h2>班次交接</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn" data-testid="refresh-shift" type="button" @click="reload">刷新核查</button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">导出班次交接清单</button>
      </div>
    </header>

    <p v-if="notice" class="notice" data-testid="notice">{{ notice }}</p>
    <p v-if="errorMessage" class="error-text" data-testid="error">{{ errorMessage }}</p>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <div class="check-layout">
      <aside class="shift-list">
        <h3>待出发班次</h3>
        <div v-for="row in pending" :key="`p-${row.id}`" class="shift-card-wrap">
          <button
            type="button"
            class="shift-card"
            :class="{ active: selectedId === Number(row.id) }"
            :data-testid="`shift-pending-${row.id}`"
            @click="select(Number(row.id))"
          >
            <strong>#{{ row.id }} {{ row['出发人员'] }} → {{ row['接替人员'] }}</strong>
            <span>{{ row['交接地点'] }} · 登记 {{ row['登记编号'] }} · {{ row.status }}</span>
          </button>
          <div class="shift-card-actions">
            <button
              type="button"
              class="link"
              :data-testid="`action-${row.id}-确认出发`"
              @click="select(Number(row.id), 'normal')"
            >
              确认出发
            </button>
            <button
              type="button"
              class="link"
              :data-testid="`action-${row.id}-改走`"
              @click="select(Number(row.id), 'reroute')"
            >
              改走
            </button>
          </div>
        </div>
        <p v-if="!pending.length" class="empty-state">没有待出发的班次。</p>

        <h3>交接记录（已出发）</h3>
        <button
          v-for="row in departed"
          :key="`d-${row.id}`"
          type="button"
          class="shift-card"
          :class="{ active: selectedId === Number(row.id) }"
          :data-testid="`shift-departed-${row.id}`"
          @click="select(Number(row.id))"
        >
          <strong>#{{ row.id }} {{ row['出发人员'] }} → {{ row['接替人员'] }}</strong>
          <span>{{ row['出发时刻'] }} 出发 · {{ row['出发路线'] }} · 凭据 {{ row['出发凭据'] }}</span>
        </button>
      </aside>

      <main v-if="check" class="check-main" data-testid="shift-check">
        <article class="panel">
          <h3>
            出发核查 · #{{ check.shiftId }} {{ check.shift['出发人员'] }} → {{ check.shift['接替人员'] }}
            <span class="tag" :data-status="check.awaiting ? '待出发' : '已出发'">
              {{ check.awaiting ? '待出发' : '已出发' }}
            </span>
          </h3>
          <p class="muted">
            交接地点 {{ check.origin }} → 目的地 {{ check.destination }} · 登记 {{ check.shift['登记编号'] }}
          </p>

          <blockquote v-if="check.pendingRequest" class="warn" data-testid="pending-request">
            交接处还有待确认请求（编号 {{ check.pendingRequest.join('、') }}）。
            <template v-if="check.pendingConflicts.length">
              其中针对路段 {{ check.pendingConflicts.map((item) => item.code).join('、') }} 的请求还没办结，
              该路段的路线暂不能确认出发。
            </template>
            其余已确认可通行的路线不受影响。
          </blockquote>

          <section class="sub">
            <h4>已确认路况异常</h4>
            <p v-if="!check.blocked.length" class="muted" data-testid="no-block">没有生效中的封闭记录。</p>
            <p v-for="hazard in check.blocked" :key="hazard.code" class="warn" data-testid="blocked-hazard">
              {{ hazard.road }} · 路段 {{ hazard.code }} · {{ hazard.status }}（{{ hazard.time }} 发现）{{ hazard.reason }}
            </p>
            <p v-for="item in sameNameRows" :key="`same-${item.code}`" class="muted" data-testid="same-name-route">
              同名路线对照：路段 {{ item.code }}（{{ item.start }} → {{ item.end }}）{{ item.status }}，
              {{ item.blocked ? '该编号已封闭' : item.passing ? '该编号已确认可通行' : '该编号未确认，与已封闭的编号无关' }}。
            </p>
            <p class="muted" data-testid="block-scope">
              已确认的封闭只影响还没出发的班次（{{ check.affectsPending.length ? check.affectsPending.join('、') : '无' }}）；
              已出发班次 {{ check.alreadyDeparted.length ? check.alreadyDeparted.join('、') : '无' }} 仍从交接记录回溯。
            </p>
          </section>

          <section class="sub">
            <h4>可放行路线</h4>
            <p v-for="route in check.allowed" :key="route.code" class="route-row" :data-testid="`route-${route.code}`">
              <span class="tag ok">可通行</span>
              <strong>{{ route.code }}</strong> {{ route.corridor.join('；') }}
              <span class="muted">· 第一站 {{ route.firstStop }} · 约 {{ route.eta }} 分钟</span>
              <span v-if="firstStopNote(route)" class="muted">· {{ firstStopNote(route) }}</span>
            </p>
            <p v-for="route in check.availableWithPending" :key="`pc-${route.code}`" class="route-row" data-testid="route-pending-conflict">
              <span class="tag">有待确认请求</span>
              <strong>{{ route.code }}</strong> {{ route.corridor.join('；') }}
              <span class="muted">· 先办结 {{ route.conflictIds.join('、') }} 再出发</span>
            </p>
            <p v-for="route in check.shut" :key="`s-${route.code}`" class="route-row" :data-testid="`shut-${route.code}`">
              <span class="tag bad">不可放行</span>
              <strong>{{ route.code }}</strong> {{ route.corridor.join('；') }}
              <span class="muted">· {{ route.reason }}</span>
            </p>
          </section>

          <section class="sub">
            <h4>交接处接应</h4>
            <p v-for="item in check.handovers" :key="item.place" class="muted" data-testid="handover">
              {{ item.place }}：{{ item.role }} {{ item.person }}已就位。{{ item.detail }}
            </p>
          </section>

          <section v-if="check.awaiting" class="sub departure-form" data-testid="departure-form">
            <h4>{{ mode === 'reroute' ? '改走入口 · 确认本班出发' : '确认出发' }}</h4>
            <p v-if="mode === 'reroute'" class="muted" data-testid="reroute-hint">
              改走只换本班的实际路段；路线与核查理由会在同一次确认里写进交接记录和出发凭据。
            </p>
            <label class="field">
              <span>本班实际走的路线</span>
              <select v-model="selectedRouteCode" data-testid="route-select">
                <option value="">请选择路线（按路段编号）</option>
                <option v-for="route in check.allowed" :key="route.code" :value="route.code">
                  {{ route.code }} · 第一站 {{ route.firstStop }} · 约 {{ route.eta }} 分钟
                </option>
              </select>
            </label>
            <p v-if="selectedRoute" class="muted" data-testid="selected-route">
              实际路段：{{ selectedRoute.corridor.join('；') }}。第一站：{{ selectedRoute.firstStop }}。
            </p>
            <label class="field">
              <span>核查理由（会写进出发凭据）</span>
              <textarea
                v-model="reason"
                rows="3"
                data-testid="reason"
                placeholder="例如：北段已封闭，按已确认的南段 / 林站绕线核查通行"
              />
            </label>
            <label class="field">
              <span>出发时刻</span>
              <input v-model="departureTime" data-testid="departure-time" placeholder="留空则用当前时刻" />
            </label>
            <div class="page-actions">
              <button
                class="btn primary"
                data-testid="confirm-departure"
                type="button"
                :disabled="!selectedRouteCode || !reason.trim()"
                @click="confirmDepartureAction"
              >
                确认出发
              </button>
              <button class="btn ghost" type="button" data-testid="clear-route" @click="selectedRouteCode = ''">
                取消改走
              </button>
            </div>
          </section>

          <section v-if="check.archived" class="sub" data-testid="archive">
            <h4>出发凭据 {{ check.archived.credentialNo }}</h4>
            <dl class="archive">
              <dt>出发时刻</dt><dd data-testid="archive-time">{{ check.archived.time }}</dd>
              <dt>出发路线</dt><dd data-testid="archive-route">{{ check.archived.routeCode }}</dd>
              <dt>实际路段</dt><dd data-testid="archive-corridor">{{ check.archived.corridor }}</dd>
              <dt>第一站</dt><dd data-testid="archive-first-stop">{{ check.archived.firstStop }}</dd>
              <dt>核查理由</dt><dd data-testid="archive-reason">{{ check.archived.reason }}</dd>
              <dt>核查依据</dt><dd data-testid="archive-basis">{{ check.archived.basis }}</dd>
            </dl>
            <p class="muted">这条凭据是出发当时留下的快照，后续路况变化不会改写它。</p>
          </section>
        </article>
      </main>
      <p v-else class="muted">左侧选择一个班次查看出发核查。</p>
    </div>

    <footer class="page-foot">
      <span>共 {{ rows.length }} 条班次交接记录</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import { confirmDeparture, downloadEntries, listEntries, moduleMeta } from '@/api/local-service'
import { storageKey } from '@/data/local-store'
import { departureCheck } from '@/domain/shift'
import type { EntryRow } from '@/data/types'
import type { DepartureCheck } from '@/domain/shift'

const meta = moduleMeta('shift')
const rows = ref<EntryRow[]>([])
const selectedId = ref<number | null>(null)
const selectedRouteCode = ref('')
const reason = ref('')
const departureTime = ref('')
const notice = ref('')
const errorMessage = ref('')
const mode = ref<'normal' | 'reroute'>('normal')

const check = ref<DepartureCheck | null>(null)

// 核查页要对照的同名路线：封闭记录提到同名路线的，按路段编号逐条列出。
// 两条路线都能到同一终点时，说明先到哪一站、由谁接应。
function firstStopNote(route: { firstStop: string; end: string; code: string }): string {
  const state = check.value
  if (!state) return ''
  const sameEnd = state.routes.filter((item) => item.end === route.end && item.available)
  if (sameEnd.length < 2) return ''
  if (route.firstStop === '东门') return '南段先到东门，由原交接人员接应'
  if (sameEnd.some((item) => item.firstStop === '东门')) {
    return '先到林站，由改接人员接应，比走南段早十分钟到终点'
  }
  return ''
}

const sameNameRows = computed(() => {
  const rows = check.value?.sameNameRecords ?? []
  const referenced = check.value?.blocked.map((item) => item.road) ?? []
  return rows.filter((item) => referenced.some((road) => item.note.includes(road)))
})

const selectedRoute = computed(() =>
  check.value?.allowed.find((route) => route.code === selectedRouteCode.value),
)

const pending = computed(() => rows.value.filter((row) => !row['出发凭据'] && !(row.status === '已确认' && row['出发时刻'])))
const departed = computed(() => rows.value.filter((row) => row['出发凭据'] || (row.status === '已确认' && row['出发时刻'])))

const stats = computed(() => [
  { label: '班次交接总数', value: rows.value.length },
  { label: '待出发班次', value: pending.value.length },
  { label: '已留凭据', value: departed.value.length },
])

function refreshCheck() {
  check.value = selectedId.value === null ? null : departureCheck(selectedId.value) ?? null
}

function select(id: number, nextMode: 'normal' | 'reroute' = 'normal') {
  selectedId.value = id
  mode.value = nextMode
  selectedRouteCode.value = ''
  reason.value = ''
  departureTime.value = ''
  notice.value = ''
  errorMessage.value = ''
  refreshCheck()
  // 改走入口默认带上最快的可放行路线，值班员仍可以按实际路段改选。
  if (nextMode === 'reroute' && check.value?.allowed.length) {
    selectedRouteCode.value = check.value.allowed[0].code
    reason.value = '北段封闭，按已确认的路线改走'
  }
}

function reload() {
  rows.value = listEntries('shift').items
  if (selectedId.value !== null && !rows.value.some((row) => Number(row.id) === selectedId.value)) {
    selectedId.value = Number(rows.value[0]?.id ?? -1) || null
  }
  if (selectedId.value === null && rows.value.length) selectedId.value = Number(rows.value[0].id)
  refreshCheck()
  // 已经出发的班次不再提示「改走」表单。
  if (check.value && !check.value.awaiting) selectedRouteCode.value = ''
}

function confirmDepartureAction() {
  errorMessage.value = ''
  notice.value = ''
  if (selectedId.value === null) return
  if (!selectedRouteCode.value) {
    errorMessage.value = '请先选择本班实际走的路线'
    return
  }
  if (!reason.value.trim()) {
    errorMessage.value = '请填写核查理由'
    return
  }
  const result = confirmDeparture(selectedId.value, {
    routeCode: selectedRouteCode.value,
    reason: reason.value,
    departureTime: departureTime.value,
  })
  if (!result.ok) {
    errorMessage.value = result.message
    // 冲突时按最新落盘数据重算，界面不能继续列出已封闭的北段。
    reload()
    if (!check.value?.allowed.some((route) => route.code === selectedRouteCode.value)) {
      selectedRouteCode.value = ''
    }
    return
  }
  notice.value = result.message
  selectedRouteCode.value = ''
  reason.value = ''
  departureTime.value = ''
  reload()
}

function exportRows() {
  errorMessage.value = ''
  try {
    downloadEntries('shift')
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function onExternalChange(event: Event) {
  const keys = (event as CustomEvent<{ keys?: string[] }>).detail?.keys ?? []
  if (keys.length && !['shift', 'hazard', 'route', 'credential'].some((key) => keys.includes(key))) return
  const previous = selectedId.value
  reload()
  if (previous !== null) {
    selectedId.value = previous
    refreshCheck()
  }
}

function onStorage(event: StorageEvent) {
  if (event.key !== storageKey()) return
  reload()
  const previous = selectedId.value
  if (previous !== null) {
    selectedId.value = previous
    refreshCheck()
  }
}

onMounted(() => {
  reload()
  window.addEventListener('field-notebook:changed', onExternalChange)
  window.addEventListener('storage', onStorage)
})

onBeforeUnmount(() => {
  window.removeEventListener('field-notebook:changed', onExternalChange)
  window.removeEventListener('storage', onStorage)
})
</script>
