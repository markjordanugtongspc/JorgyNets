import { investmentsApi, storageManager } from '../../../api/index.js'

const MONTH_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

function formatMoney(val) {
  const num = Number(val || 0)
  const prefix = num < 0 ? '-₱' : '₱'
  return `${prefix}${Math.abs(num).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`
}

function formatMonthShort(ym) {
  if (!/^\d{4}-\d{2}/.test(ym || '')) return '--'
  const [y, m] = ym.slice(0, 7).split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Dual-Table + Monthly Grid Matrix controller for Personal Investments.
 * Aggregates Gross & Profit using for-loops from logs and auto-syncs KPI cards & Capital Pool.
 */
export class InvestmentsTableController {
  constructor(parent) {
    this.parent = parent
    this.activeTab = 'portfolio' // 'portfolio' | 'logs' | 'grid'
    this.searchQuery = ''
    this.selectedCategory = 'all'
    this.selectedInvestmentId = 'all'
    this.selectedStatus = 'all'
    this.selectedYear = String(new Date().getFullYear())
    this.selectedMonth = 'all' // 'all' | '01'..'12'
    this.selectedDay = 'all' // 'all' | '01'..'31'
    this.sortKey = 'id'
    this.sortOrder = 'asc'
    this.currentPage = 1
    this.rowsPerPage = 10
    this.selectedIds = new Set()

    this.computedInvestments = []
    this.totals = {
      allocatedCapital: 0,
      netAllocatedCapital: 0,
      deductions: 0,
      collected: 0,
      remitted: 0,
      gross: 0,
      profit: 0
    }
  }

  init() {
    this.bindControls()
    this.bindTableActions()
  }

  bindControls() {
    document.querySelectorAll('[data-pi-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-pi-tab')
        this.switchTab(tab)
      })
    })

    const searchInput = document.getElementById('pi-search')
    searchInput?.addEventListener('input', (e) => {
      this.searchQuery = e.target.value.trim().toLowerCase()
      this.currentPage = 1
      this.renderActiveView()
    })

    this.bindFilterDropdowns()

    // Inline Starting Capital editor on KPI 4 (#kpi-remaining-cash)
    const capEditBtn = document.getElementById('remaining-cap-edit-btn')
    const capCancelBtn = document.getElementById('remaining-cap-cancel')
    const capSaveBtn = document.getElementById('remaining-cap-save')
    const capInput = document.getElementById('remaining-cap-input')

    capEditBtn?.addEventListener('click', () => {
      document.getElementById('remaining-display-wrap')?.classList.add('hidden')
      document.getElementById('remaining-cap-edit-wrap')?.classList.remove('hidden')
      if (capInput) {
        capInput.value = String(Number(this.parent.settings?.overall_capital_pool || 0))
        capInput.focus()
        capInput.select()
      }
    })

    capCancelBtn?.addEventListener('click', () => {
      document.getElementById('remaining-cap-edit-wrap')?.classList.add('hidden')
      document.getElementById('remaining-display-wrap')?.classList.remove('hidden')
    })

    capSaveBtn?.addEventListener('click', async () => {
      await this.saveStartingCapital()
    })

    capInput?.addEventListener('keydown', async (e) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        await this.saveStartingCapital()
      } else if (e.key === 'Escape') {
        document.getElementById('remaining-cap-edit-wrap')?.classList.add('hidden')
        document.getElementById('remaining-display-wrap')?.classList.remove('hidden')
      }
    })

    document.querySelectorAll('[data-pi-size]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.rowsPerPage = parseInt(btn.getAttribute('data-pi-size'), 10) || 10
        this.currentPage = 1
        this.renderActiveView()
      })
    })

    document.getElementById('prev-btn')?.addEventListener('click', () => {
      if (this.currentPage > 1) {
        this.currentPage -= 1
        this.renderActiveView()
      }
    })

    document.getElementById('next-btn')?.addEventListener('click', () => {
      this.currentPage += 1
      this.renderActiveView()
    })

    document.getElementById('batch-delete')?.addEventListener('click', async () => {
      await this.deleteSelectedBatch()
    })
    document.getElementById('batch-export')?.addEventListener('click', () => {
      this.exportCsv(true)
    })

    document.getElementById('export-btn')?.addEventListener('click', () => this.exportCsv(false))
    document.getElementById('print-btn')?.addEventListener('click', () => window.print())
  }

  bindTableActions() {
    const container = document.getElementById('pi-table-content')
    if (!container) return

    container.addEventListener('click', async (e) => {
      const sortTh = e.target.closest('[data-pi-sort]')
      if (sortTh) {
        const key = sortTh.getAttribute('data-pi-sort')
        if (this.sortKey === key) {
          this.sortOrder = this.sortOrder === 'asc' ? 'desc' : 'asc'
        } else {
          this.sortKey = key
          this.sortOrder = 'asc'
        }
        this.renderActiveView()
        return
      }

      const gridCell = e.target.closest('[data-grid-inv]')
      if (gridCell) {
        const invId = gridCell.getAttribute('data-grid-inv')
        const ym = gridCell.getAttribute('data-grid-ym')
        this.parent.drawer.openCreateLog(invId, ym)
        return
      }

      const quickLogBtn = e.target.closest('[data-action="quick-log"]')
      if (quickLogBtn) {
        const id = quickLogBtn.getAttribute('data-id')
        this.parent.drawer.openCreateLog(id)
        return
      }

      const viewBtn = e.target.closest('[data-action="view"]')
      if (viewBtn) {
        const id = viewBtn.getAttribute('data-id')
        const kind = viewBtn.getAttribute('data-kind')
        if (kind === 'log') {
          const log = this.parent.logs.find((l) => String(l.id) === String(id))
          this.parent.drawer.openViewLog(log)
        } else {
          const inv = this.computedInvestments.find((item) => String(item.id) === String(id))
          const invLogs = this.parent.logs.filter((l) => String(l.investment_id) === String(id))
          this.parent.drawer.openViewInvestment(inv, invLogs)
        }
        return
      }

      const editBtn = e.target.closest('[data-action="edit"]')
      if (editBtn) {
        const id = editBtn.getAttribute('data-id')
        const kind = editBtn.getAttribute('data-kind')
        if (kind === 'log') {
          const log = this.parent.logs.find((l) => String(l.id) === String(id))
          this.parent.drawer.openEditLog(log)
        } else {
          const inv = this.computedInvestments.find((item) => String(item.id) === String(id))
          this.parent.drawer.openEditInvestment(inv)
        }
        return
      }

      const deleteBtn = e.target.closest('[data-action="delete"]')
      if (deleteBtn) {
        const id = deleteBtn.getAttribute('data-id')
        const kind = deleteBtn.getAttribute('data-kind')
        if (kind === 'log') {
          await this.deleteLog(id)
        } else {
          await this.deleteInvestment(id)
        }
      }
    })

    container.addEventListener('change', (e) => {
      const cb = e.target.closest('[data-pi-row-check]')
      if (!cb) return
      const id = String(cb.getAttribute('data-pi-row-check'))
      if (cb.checked) this.selectedIds.add(id)
      else this.selectedIds.delete(id)
      this.updateBatchBar()
    })
  }

  getNumericYear() {
    if (this.selectedYear === 'all') return new Date().getFullYear()
    return parseInt(this.selectedYear, 10) || new Date().getFullYear()
  }

  async saveStartingCapital() {
    const username = storageManager.session.getUsername()
    const capInput = document.getElementById('remaining-cap-input')
    const val = Math.max(0, parseFloat(String(capInput?.value || '0').replace(/,/g, '')) || 0)

    const res = await investmentsApi.upsertSettings(username, {
      overall_capital_pool: val,
      default_year: this.getNumericYear()
    })

    if (res.success && res.data) {
      this.parent.settings = res.data
    } else {
      this.parent.settings = { ...this.parent.settings, overall_capital_pool: val }
    }

    document.getElementById('remaining-cap-edit-wrap')?.classList.add('hidden')
    document.getElementById('remaining-display-wrap')?.classList.remove('hidden')
    this.renderSummaryCards()
    this.parent?.animations?.toast?.show('Starting Capital updated!')
  }

  recomputeAndRender() {
    const investments = this.parent.investments || []
    const logs = this.parent.logs || []

    const logsByInv = new Map()
    for (let i = 0; i < logs.length; i++) {
      const log = logs[i]
      const key = String(log.investment_id)
      if (!logsByInv.has(key)) {
        logsByInv.set(key, [])
      }
      logsByInv.get(key).push(log)
    }

    const computed = []
    let totalAllocatedCapital = 0
    let totalGross = 0
    let totalCollected = 0
    let totalRemitted = 0
    let totalDeductions = 0

    for (let i = 0; i < investments.length; i++) {
      const inv = investments[i]
      const capital = Number(inv.capital || 0)
      const quantity = Math.max(1, parseInt(inv.quantity || 1, 10))
      const totalCapital = inv.total_capital !== undefined ? Number(inv.total_capital) : capital * quantity
      const invLogs = logsByInv.get(String(inv.id)) || []

      let collectedTotal = 0
      let remittedTotal = 0
      let deductionTotal = 0
      const monthMap = {}
      for (let j = 0; j < invLogs.length; j++) {
        const l = invLogs[j]
        const amt = Number(l.amount || 0)
        if (l.status === 'remitted') {
          remittedTotal += amt
        } else if (l.status === 'deduction') {
          deductionTotal += amt
        } else {
          collectedTotal += amt
        }

        const ym = l.for_month || (l.logged_date ? l.logged_date.slice(0, 7) : '')
        if (ym) {
          if (!monthMap[ym]) {
            monthMap[ym] = { total: 0, collected: 0, remitted: 0, deduction: 0, count: 0 }
          }
          monthMap[ym].count += 1
          if (l.status === 'remitted') {
            monthMap[ym].remitted += amt
            monthMap[ym].total += amt
          } else if (l.status === 'deduction') {
            monthMap[ym].deduction += amt
            monthMap[ym].total -= amt
          } else {
            monthMap[ym].collected += amt
            monthMap[ym].total += amt
          }
        }
      }

      const gross = collectedTotal + remittedTotal - deductionTotal
      const profit = gross - totalCapital
      const roiPct = totalCapital > 0 ? (profit / totalCapital) * 100 : 0

      totalAllocatedCapital += totalCapital
      totalCollected += collectedTotal
      totalRemitted += remittedTotal
      totalDeductions += deductionTotal
      totalGross += gross

      computed.push({
        ...inv,
        capital,
        quantity,
        total_capital: totalCapital,
        collectedTotal,
        remittedTotal,
        deductionTotal,
        gross,
        profit,
        roiPct,
        logCount: invLogs.length,
        monthMap
      })
    }

    const netAllocatedCapital = Math.max(0, totalAllocatedCapital - totalDeductions)

    this.computedInvestments = computed
    this.totals = {
      allocatedCapital: totalAllocatedCapital,
      netAllocatedCapital,
      deductions: totalDeductions,
      collected: totalCollected,
      remitted: totalRemitted,
      gross: totalGross,
      profit: totalGross - netAllocatedCapital
    }

    this.populateDynamicFilterOptions()
    const badgeEl = document.getElementById('badge-pool-status')
    if (badgeEl) {
      badgeEl.textContent = `${this.computedInvestments.length} Asset${this.computedInvestments.length === 1 ? '' : 's'} Active`
    }
    this.renderSummaryCards()
    this.renderActiveView()
    this.parent?.charts?.update(this.computedInvestments, logs, this.getNumericYear())
  }

  bindFilterDropdowns() {
    const closeAllFilterMenus = (exceptId = null) => {
      document.querySelectorAll('[data-pi-dd-toggle]').forEach((btn) => {
        const menuId = btn.getAttribute('data-pi-dd-toggle')
        if (menuId !== exceptId) {
          document.getElementById(menuId)?.classList.add('hidden')
        }
      })
    }

    document.querySelectorAll('[data-pi-dd-toggle]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation()
        const menuId = btn.getAttribute('data-pi-dd-toggle')
        const menu = document.getElementById(menuId)
        if (!menu) return
        const wasHidden = menu.classList.contains('hidden')
        closeAllFilterMenus(menuId)
        if (wasHidden) menu.classList.remove('hidden')
        else menu.classList.add('hidden')
      })
    })

    document.addEventListener('click', (e) => {
      if (!e.target.closest('[data-pi-dd-toggle]') && !e.target.closest('[id$="-menu"]')) {
        closeAllFilterMenus()
      }
    })
  }

  renderFilterMenu(prefix, items, activeValue, onSelect) {
    const listEl = document.getElementById(`${prefix}-list`)
    const labelEl = document.getElementById(`${prefix}-label`)
    const hiddenEl = document.getElementById(prefix)
    const menuEl = document.getElementById(`${prefix}-menu`)
    if (!listEl) return

    const activeItem = items.find((i) => String(i.value) === String(activeValue)) || items[0]
    if (hiddenEl && activeItem) hiddenEl.value = String(activeItem.value)
    if (labelEl && activeItem) labelEl.textContent = activeItem.label

    listEl.innerHTML = items
      .map((item) => {
        const isActive = String(item.value) === String(activeValue)
        return `
          <li>
            <button id="${prefix}-opt-${String(item.value).replace(/[^a-zA-Z0-9_-]/g, '_')}" type="button" data-dd-val="${escapeHtml(item.value)}"
              class="w-full text-left px-3 py-1.5 rounded-lg transition cursor-pointer ${
                isActive
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 font-bold'
                  : 'hover:bg-blue-50 dark:hover:bg-slate-700 font-medium'
              }">
              ${escapeHtml(item.label)}
            </button>
          </li>
        `
      })
      .join('')

    listEl.querySelectorAll('[data-dd-val]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation()
        const val = btn.getAttribute('data-dd-val')
        const chosen = items.find((i) => String(i.value) === String(val))
        if (hiddenEl) hiddenEl.value = val
        if (labelEl && chosen) labelEl.textContent = chosen.label
        menuEl?.classList.add('hidden')
        onSelect(val)
        this.renderFilterMenu(prefix, items, val, onSelect)
      })
    })
  }

  populateDynamicFilterOptions() {
    // 1. Category Dropdown
    const seenCats = new Set()
    const catItems = [{ value: 'all', label: 'All Categories' }]
    for (let i = 0; i < this.computedInvestments.length; i++) {
      const c = this.computedInvestments[i].category || 'Personal'
      if (!seenCats.has(c)) {
        seenCats.add(c)
        catItems.push({ value: c, label: c })
      }
    }
    if (!seenCats.has(this.selectedCategory)) this.selectedCategory = 'all'
    this.renderFilterMenu('pi-filter-category', catItems, this.selectedCategory, (val) => {
      this.selectedCategory = val
      this.currentPage = 1
      this.renderActiveView()
    })

    // 2. Specific Investment Dropdown
    const invItems = [{ value: 'all', label: 'All Investments' }]
    for (let i = 0; i < this.computedInvestments.length; i++) {
      const inv = this.computedInvestments[i]
      invItems.push({ value: String(inv.id), label: inv.name })
    }
    if (!this.computedInvestments.some((i) => String(i.id) === String(this.selectedInvestmentId))) {
      this.selectedInvestmentId = 'all'
    }
    this.renderFilterMenu('pi-filter-investment', invItems, this.selectedInvestmentId, (val) => {
      this.selectedInvestmentId = val
      this.currentPage = 1
      this.renderActiveView()
    })

    // 3. Status Dropdown
    const statusItems = [
      { value: 'all', label: 'All Status' },
      { value: 'collected', label: 'Collected (Cash)' },
      { value: 'remitted', label: 'Remitted (Banked)' },
      { value: 'deduction', label: 'Deduction' }
    ]
    this.renderFilterMenu('pi-filter-status', statusItems, this.selectedStatus, (val) => {
      this.selectedStatus = val
      this.currentPage = 1
      this.renderActiveView()
    })

    // 4. Year Dropdown
    const currentYr = new Date().getFullYear()
    const years = new Set([String(currentYr - 1), String(currentYr), String(currentYr + 1)])
    for (let i = 0; i < this.computedInvestments.length; i++) {
      const ym = this.computedInvestments[i].for_month
      if (ym && /^\d{4}/.test(ym)) years.add(ym.slice(0, 4))
    }
    const logs = this.parent.logs || []
    for (let i = 0; i < logs.length; i++) {
      const ym = logs[i].for_month || logs[i].logged_date
      if (ym && /^\d{4}/.test(ym)) years.add(ym.slice(0, 4))
    }
    const sortedYears = Array.from(years).sort((a, b) => Number(b) - Number(a))
    if (this.selectedYear !== 'all' && !years.has(this.selectedYear)) {
      this.selectedYear = String(currentYr)
    }
    const yearItems = [
      { value: 'all', label: 'All Years' },
      ...sortedYears.map((y) => ({ value: y, label: y }))
    ]
    this.renderFilterMenu('pi-filter-year', yearItems, this.selectedYear, (val) => {
      this.selectedYear = val
      this.currentPage = 1
      this.renderActiveView()
      this.parent?.charts?.update(this.computedInvestments, this.parent.logs, this.getNumericYear())
    })

    // 5. Month Dropdown
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    const monthItems = [
      { value: 'all', label: 'All Months' },
      ...monthNames.map((m, idx) => ({ value: String(idx + 1).padStart(2, '0'), label: m }))
    ]
    this.renderFilterMenu('pi-filter-month', monthItems, this.selectedMonth, (val) => {
      this.selectedMonth = val
      this.currentPage = 1
      this.renderActiveView()
    })

    // 6. Day Dropdown
    const dayItems = [{ value: 'all', label: 'All Days' }]
    for (let d = 1; d <= 31; d++) {
      const dd = String(d).padStart(2, '0')
      dayItems.push({ value: dd, label: `Day ${dd}` })
    }
    this.renderFilterMenu('pi-filter-day', dayItems, this.selectedDay, (val) => {
      this.selectedDay = val
      this.currentPage = 1
      this.renderActiveView()
    })
  }

  renderSummaryCards() {
    const totalEl = document.getElementById('stat-total')
    const countEl = document.getElementById('stat-count')
    const profitEl = document.getElementById('stat-avg')
    const remainingCashEl = document.getElementById('stat-remaining-cash')
    const remainingDescEl = document.getElementById('remaining-desc')
    const termDescEl = document.getElementById('terminals-desc')
    const monthlyBadgeEl = document.getElementById('monthly-badge')
    const monthlyDescEl = document.getElementById('monthly-desc')

    const isSkelVisible = document.getElementById('revenue-amount-skeleton') &&
      !document.getElementById('revenue-amount-skeleton').classList.contains('hidden')
    const delay = isSkelVisible ? 750 : 0

    // Card 1: Total Capital (sum of capital * qty across investment list)
    const totalCapital = this.totals.allocatedCapital
    // Card 2: Total Gained & Left after deductions
    const gainedAfterDeductions = this.totals.gross
    // Card 3: Amount to reach Total Capital (negative = remaining to reach, positive = business earning!)
    const recoveryBalance = gainedAfterDeductions - totalCapital
    // Card 4: Excel =D20+D46 => (Starting Capital - Total Capital) + Gained
    const startingCapital = Number(this.parent.settings?.overall_capital_pool || 0)
    const capitalGap = startingCapital - totalCapital
    const remainingCash = capitalGap + gainedAfterDeductions

    setTimeout(() => {
      if (totalEl) {
        totalEl.setAttribute('data-count-money', String(totalCapital))
        this.parent?.animations?.counter?.animate(totalEl, totalCapital, '₱', '', 2, 950)
      }
      if (countEl) {
        const prefix2 = gainedAfterDeductions < 0 ? '-₱' : '₱'
        countEl.setAttribute('data-count-money', String(Math.abs(gainedAfterDeductions)))
        countEl.setAttribute('data-prefix', prefix2)
        this.parent?.animations?.counter?.animate(countEl, Math.abs(gainedAfterDeductions), prefix2, '', 2, 950)
      }
      if (termDescEl) {
        termDescEl.textContent = this.totals.deductions > 0
          ? `After -${formatMoney(this.totals.deductions)} in deductions`
          : 'Collected + Remitted inflows (no deductions)'
      }
      if (profitEl) {
        const prefix3 = recoveryBalance < 0 ? '-₱' : '+₱'
        profitEl.setAttribute('data-count-money', String(Math.abs(recoveryBalance)))
        profitEl.setAttribute('data-prefix', prefix3)
        this.parent?.animations?.counter?.animate(profitEl, Math.abs(recoveryBalance), prefix3, '', 2, 950)
      }
      if (monthlyBadgeEl) {
        monthlyBadgeEl.textContent = recoveryBalance >= 0 ? 'Business Earning!' : 'To Reach Capital'
      }
      if (monthlyDescEl) {
        monthlyDescEl.textContent = recoveryBalance >= 0
          ? 'Exceeded Total Capital — business is earning!'
          : `${formatMoney(Math.abs(recoveryBalance))} more needed to match Total Capital`
      }
      if (remainingCashEl) {
        const prefix4 = remainingCash < 0 ? '-₱' : '₱'
        remainingCashEl.setAttribute('data-count-money', String(Math.abs(remainingCash)))
        remainingCashEl.setAttribute('data-prefix', prefix4)
        this.parent?.animations?.counter?.animate(remainingCashEl, Math.abs(remainingCash), prefix4, '', 2, 950)
      }
      if (remainingDescEl) {
        const gapStr = `${capitalGap < 0 ? '-₱' : '₱'}${Math.abs(capitalGap).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        remainingDescEl.textContent = `Cap (${formatMoney(startingCapital)}) Gap ${gapStr} + Gained (${formatMoney(gainedAfterDeductions)})`
      }
      const capEditBtn = document.getElementById('remaining-cap-edit-btn')
      if (capEditBtn) {
        capEditBtn.textContent = startingCapital > 0 ? `Cap: ${formatMoney(startingCapital)}` : 'Set Capital'
      }
    }, delay)
  }

  switchTab(tab) {
    this.activeTab = tab
    this.currentPage = 1
    this.selectedIds.clear()
    this.updateBatchBar()

    document.querySelectorAll('[data-pi-tab]').forEach((btn) => {
      const isTarget = btn.getAttribute('data-pi-tab') === tab
      if (isTarget) {
        btn.className = 'px-2 sm:px-3.5 py-2 text-[11px] sm:text-xs font-bold rounded-xl bg-white text-blue-700 shadow-sm transition cursor-pointer text-center truncate'
      } else {
        btn.className = 'px-2 sm:px-3.5 py-2 text-[11px] sm:text-xs font-semibold rounded-xl text-blue-100 hover:bg-blue-700/60 hover:text-white transition cursor-pointer text-center truncate'
      }
    })

    const catWrap = document.getElementById('pi-filter-category-wrap')
    const invWrap = document.getElementById('pi-filter-investment-wrap')
    const statusWrap = document.getElementById('pi-filter-status-wrap')
    const monthWrap = document.getElementById('pi-filter-month-wrap')
    const dayWrap = document.getElementById('pi-filter-day-wrap')
    const pagRow = document.getElementById('pagination-row')

    if (tab === 'portfolio') {
      catWrap?.classList.remove('hidden')
      invWrap?.classList.add('hidden')
      statusWrap?.classList.add('hidden')
      monthWrap?.classList.remove('hidden')
      dayWrap?.classList.add('hidden')
      pagRow?.classList.remove('hidden')
    } else if (tab === 'logs') {
      catWrap?.classList.add('hidden')
      invWrap?.classList.remove('hidden')
      statusWrap?.classList.remove('hidden')
      monthWrap?.classList.remove('hidden')
      dayWrap?.classList.remove('hidden')
      pagRow?.classList.remove('hidden')
    } else {
      catWrap?.classList.remove('hidden')
      invWrap?.classList.add('hidden')
      statusWrap?.classList.add('hidden')
      monthWrap?.classList.add('hidden')
      dayWrap?.classList.add('hidden')
      pagRow?.classList.add('hidden')
    }

    this.renderActiveView()
  }

  getFilteredInvestments() {
    const out = []
    for (let i = 0; i < this.computedInvestments.length; i++) {
      const item = this.computedInvestments[i]
      if (this.selectedCategory !== 'all' && item.category !== this.selectedCategory) continue
      if (this.selectedYear !== 'all' && item.for_month && !item.for_month.startsWith(this.selectedYear)) {
        const hasLogInYear = Object.keys(item.monthMap || {}).some((ym) => ym.startsWith(this.selectedYear))
        if (!hasLogInYear) continue
      }
      if (this.selectedMonth !== 'all' && item.for_month && item.for_month.slice(5, 7) !== this.selectedMonth) {
        const hasLogInMonth = Object.keys(item.monthMap || {}).some((ym) => ym.slice(5, 7) === this.selectedMonth)
        if (!hasLogInMonth) continue
      }
      if (this.searchQuery) {
        const hay = `${item.name} ${item.category} ${item.ref_code} ${item.notes}`.toLowerCase()
        if (!hay.includes(this.searchQuery)) continue
      }
      out.push(item)
    }

    out.sort((a, b) => {
      let va = a[this.sortKey]
      let vb = b[this.sortKey]
      if (typeof va === 'string') va = va.toLowerCase()
      if (typeof vb === 'string') vb = vb.toLowerCase()
      if (va < vb) return this.sortOrder === 'asc' ? -1 : 1
      if (va > vb) return this.sortOrder === 'asc' ? 1 : -1
      return 0
    })

    return out
  }

  getFilteredLogs() {
    const logs = this.parent.logs || []
    const out = []
    for (let i = 0; i < logs.length; i++) {
      const l = logs[i]
      if (this.selectedInvestmentId !== 'all' && String(l.investment_id) !== String(this.selectedInvestmentId)) continue
      if (this.selectedStatus !== 'all' && l.status !== this.selectedStatus) continue
      const ym = l.for_month || (l.logged_date ? l.logged_date.slice(0, 7) : '')
      if (this.selectedYear !== 'all' && ym && !ym.startsWith(this.selectedYear)) continue
      if (this.selectedMonth !== 'all' && ym && ym.slice(5, 7) !== this.selectedMonth) continue
      if (this.selectedDay !== 'all') {
        const logDay = l.logged_date ? l.logged_date.slice(8, 10) : ''
        if (logDay !== this.selectedDay) continue
      }
      if (this.searchQuery) {
        const invName = l.personal_investments?.name || ''
        const hay = `${invName} ${l.notes} ${l.status} ${ym} ${l.logged_date}`.toLowerCase()
        if (!hay.includes(this.searchQuery)) continue
      }
      out.push(l)
    }

    out.sort((a, b) => {
      const key = this.sortKey === 'amount' ? 'amount' : 'logged_date'
      const va = key === 'amount' ? Number(a.amount || 0) : String(a.logged_date || '')
      const vb = key === 'amount' ? Number(b.amount || 0) : String(b.logged_date || '')
      if (va < vb) return this.sortOrder === 'asc' ? -1 : 1
      if (va > vb) return this.sortOrder === 'asc' ? 1 : -1
      return 0
    })

    return out
  }

  renderActiveView() {
    if (this.activeTab === 'logs') {
      this.renderLogsTable()
    } else if (this.activeTab === 'grid') {
      this.renderMonthlyGrid()
    } else {
      this.renderPortfolioTable()
    }

    if (window.initFlowbite) {
      window.initFlowbite()
    }
  }

  renderPortfolioTable() {
    const container = document.getElementById('pi-table-content')
    if (!container) return

    const filtered = this.getFilteredInvestments()
    const total = filtered.length
    const totalPages = Math.max(1, Math.ceil(total / this.rowsPerPage))
    if (this.currentPage > totalPages) this.currentPage = totalPages

    const start = (this.currentPage - 1) * this.rowsPerPage
    const pageItems = filtered.slice(start, start + this.rowsPerPage)

    let sumCapital = 0
    let sumGross = 0
    let sumProfit = 0
    for (let i = 0; i < filtered.length; i++) {
      sumCapital += filtered[i].total_capital
      sumGross += filtered[i].gross
      sumProfit += filtered[i].profit
    }

    let rowsHtml = ''
    if (pageItems.length === 0) {
      rowsHtml = `
        <tr id="inv-empty-row" class="block sm:table-row">
          <td id="inv-empty-cell" colspan="9" class="block sm:table-cell px-6 py-12 text-center text-slate-500 dark:text-slate-400">
            <p class="font-semibold text-sm">No investments found.</p>
            <p class="text-xs text-slate-400 mt-1">Click "+ Add Investment" to track motorcycles, pisonet units, bags, or personal assets.</p>
          </td>
        </tr>
      `
    } else {
      for (let i = 0; i < pageItems.length; i++) {
        const item = pageItems[i]
        const isChecked = this.selectedIds.has(String(item.id))
        const profitColor = item.profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'

        rowsHtml += `
          <tr id="inv-row-${item.id}" class="block sm:table-row p-4 sm:p-0 mb-3 sm:mb-0 rounded-2xl sm:rounded-none bg-white sm:bg-transparent dark:bg-slate-900 sm:dark:bg-transparent border border-slate-200/90 sm:border-0 sm:border-b sm:border-slate-200 dark:border-slate-800/90 sm:dark:border-slate-800/80 shadow-xs sm:shadow-none hover:bg-blue-50/70 dark:hover:bg-slate-800/70 transition">
            <!-- Mobile Card -->
            <td id="inv-mobile-cell-${item.id}" class="block sm:hidden p-0 border-0">
              <div class="space-y-2.5">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <button id="inv-mobile-view-${item.id}" type="button" data-action="view" data-kind="inv" data-id="${item.id}" class="text-left font-bold text-sm text-slate-900 dark:text-white font-averta hover:text-blue-600 cursor-pointer">
                      ${escapeHtml(item.name)}
                    </button>
                    <span class="block text-[11px] text-slate-400">${escapeHtml(item.category)} • ${formatMonthShort(item.for_month)}</span>
                  </div>
                  <span class="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                    #${item.id} • ${escapeHtml(item.ref_code || 'INV')}
                  </span>
                </div>

                <div class="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <div>
                    <span class="block text-[10px] text-slate-400 uppercase">Capital (×${item.quantity})</span>
                    <span class="font-money font-bold text-slate-800 dark:text-slate-200">${formatMoney(item.total_capital)}</span>
                  </div>
                  <div>
                    <span class="block text-[10px] text-slate-400 uppercase">Gross</span>
                    <span class="font-money font-bold text-blue-600 dark:text-blue-400">${formatMoney(item.gross)}</span>
                  </div>
                  <div>
                    <span class="block text-[10px] text-slate-400 uppercase">Profit</span>
                    <span class="font-money font-extrabold ${profitColor}">${formatMoney(item.profit)}</span>
                  </div>
                </div>

                <div class="flex items-center justify-end gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button id="inv-mobile-log-${item.id}" type="button" data-action="quick-log" data-id="${item.id}" class="flex-1 py-1.5 px-3 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition cursor-pointer text-center">+ Log</button>
                  <button id="inv-mobile-edit-${item.id}" type="button" data-action="edit" data-kind="inv" data-id="${item.id}" class="px-2.5 py-1.5 text-[11px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-600 hover:text-white dark:bg-blue-950/60 dark:text-blue-300 rounded-lg transition cursor-pointer">Edit</button>
                  <button id="inv-mobile-del-${item.id}" type="button" data-action="delete" data-kind="inv" data-id="${item.id}" class="px-2.5 py-1.5 text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-600 hover:text-white dark:bg-rose-950/60 dark:text-rose-300 rounded-lg transition cursor-pointer">Delete</button>
                </div>
              </div>
            </td>

            <!-- Desktop Cells -->
            <td id="inv-check-cell-${item.id}" class="hidden sm:table-cell p-4 bg-slate-100/60 dark:bg-slate-800/40">
              <input id="inv-check-${item.id}" type="checkbox" data-pi-row-check="${item.id}" ${isChecked ? 'checked' : ''} class="w-4 h-4 text-blue-600 bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 rounded-sm focus:ring-blue-500 cursor-pointer" />
            </td>
            <td id="inv-name-cell-${item.id}" class="hidden sm:table-cell px-5 py-3.5">
              <button id="inv-view-btn-${item.id}" type="button" data-action="view" data-kind="inv" data-id="${item.id}" class="text-left font-bold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 transition cursor-pointer">
                ${escapeHtml(item.name)}
              </button>
              <span class="block text-[10px] font-mono text-slate-400">#${item.id} • ${escapeHtml(item.ref_code || '')}</span>
            </td>
            <td id="inv-cat-cell-${item.id}" class="hidden sm:table-cell px-4 py-3.5 bg-slate-200/40 dark:bg-slate-800/40 text-xs font-semibold text-slate-700 dark:text-slate-300">
              ${escapeHtml(item.category)}
            </td>
            <td id="inv-cap-cell-${item.id}" class="hidden sm:table-cell px-4 py-3.5 font-money text-xs font-semibold text-slate-700 dark:text-slate-200">
              ${formatMoney(item.capital)}
            </td>
            <td id="inv-qty-cell-${item.id}" class="hidden sm:table-cell px-4 py-3.5 bg-slate-200/40 dark:bg-slate-800/40 text-xs font-bold text-center text-slate-800 dark:text-slate-200">
              ${item.quantity}
            </td>
            <td id="inv-totalcap-cell-${item.id}" class="hidden sm:table-cell px-4 py-3.5 font-money text-xs font-bold text-slate-900 dark:text-white">
              ${formatMoney(item.total_capital)}
            </td>
            <td id="inv-gross-cell-${item.id}" class="hidden sm:table-cell px-4 py-3.5 bg-slate-200/40 dark:bg-slate-800/40 font-money text-xs font-extrabold text-blue-600 dark:text-blue-400">
              ${formatMoney(item.gross)}
            </td>
            <td id="inv-profit-cell-${item.id}" class="hidden sm:table-cell px-4 py-3.5 font-money text-xs font-black ${profitColor}">
              ${formatMoney(item.profit)}
            </td>
            <td id="inv-actions-cell-${item.id}" class="hidden sm:table-cell px-4 py-3.5 bg-slate-200/40 dark:bg-slate-800/40 text-right whitespace-nowrap">
              <div class="inline-flex items-center space-x-1.5">
                <button id="inv-quicklog-${item.id}" type="button" data-action="quick-log" data-id="${item.id}" title="Log Payment" class="px-3.5 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition cursor-pointer">+ Log</button>
                <button id="inv-edit-${item.id}" type="button" data-action="edit" data-kind="inv" data-id="${item.id}" title="Edit Investment" class="p-1.5 text-blue-600 hover:bg-blue-600 hover:text-white dark:text-blue-400 rounded-lg transition cursor-pointer">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
                </button>
                <button id="inv-del-${item.id}" type="button" data-action="delete" data-kind="inv" data-id="${item.id}" title="Delete Investment" class="p-1.5 text-rose-600 hover:bg-rose-600 hover:text-white dark:text-rose-400 rounded-lg transition cursor-pointer">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                </button>
              </div>
            </td>
          </tr>
        `
      }
    }

    container.innerHTML = `
      <table id="pi-portfolio-table" class="pi-table-body-surface w-full text-sm text-left text-slate-600 dark:text-slate-300 bg-dirty-white dark:bg-slate-900">
        <thead id="pi-portfolio-thead" class="pi-table-head hidden sm:table-header-group text-xs text-slate-700 dark:text-slate-300 uppercase border-b border-slate-200 dark:border-slate-800 bg-dirty-white dark:bg-slate-900">
          <tr id="pi-portfolio-head-row">
            <th id="th-inv-check" class="p-4 bg-slate-100/60 dark:bg-slate-800/40"><input id="check-all" type="checkbox" class="w-4 h-4 text-blue-600 rounded-sm cursor-pointer" /></th>
            <th id="th-inv-name" class="px-5 py-3.5 font-bold cursor-pointer select-none" data-pi-sort="name">Investment</th>
            <th id="th-inv-category" class="px-4 py-3.5 font-bold bg-slate-200/50 dark:bg-slate-800/40 cursor-pointer select-none" data-pi-sort="category">Category</th>
            <th id="th-inv-capital" class="px-4 py-3.5 font-bold cursor-pointer select-none" data-pi-sort="capital">Capital</th>
            <th id="th-inv-qty" class="px-4 py-3.5 font-bold bg-slate-200/50 dark:bg-slate-800/40 text-center cursor-pointer select-none" data-pi-sort="quantity">Qty</th>
            <th id="th-inv-total-capital" data-tooltip-target="tt-inv-totalcap" data-tooltip-placement="top" class="px-4 py-3.5 font-bold cursor-pointer select-none" data-pi-sort="total_capital">
              <span class="inline-flex items-center gap-1">Total Capital <span class="text-blue-500 text-[10px]">ⓘ</span></span>
            </th>
            <th id="th-inv-gross" data-tooltip-target="tt-inv-gross" data-tooltip-placement="top" class="px-4 py-3.5 font-bold bg-slate-200/50 dark:bg-slate-800/40 cursor-pointer select-none" data-pi-sort="gross">
              <span class="inline-flex items-center gap-1">Gross <span class="text-blue-500 text-[10px]">ⓘ</span></span>
            </th>
            <th id="th-inv-profit" data-tooltip-target="tt-inv-profit" data-tooltip-placement="top" class="px-4 py-3.5 font-bold cursor-pointer select-none" data-pi-sort="profit">
              <span class="inline-flex items-center gap-1">Profit <span class="text-blue-500 text-[10px]">ⓘ</span></span>
            </th>
            <th id="th-inv-actions" class="px-4 py-3.5 font-bold bg-slate-200/50 dark:bg-slate-800/40 text-right">Actions</th>
          </tr>
        </thead>
        <tbody id="pi-portfolio-tbody">${rowsHtml}</tbody>
        <tfoot id="pi-portfolio-tfoot" class="hidden sm:table-footer-group bg-slate-100 dark:bg-slate-800/80 border-t-2 border-slate-300 dark:border-slate-700 text-xs font-black">
          <tr id="pi-portfolio-total-row">
            <td colspan="5" class="px-5 py-3.5 uppercase tracking-wider text-slate-700 dark:text-slate-200">Total (Filtered Portfolio)</td>
            <td id="inv-foot-capital" class="px-4 py-3.5 font-money text-slate-900 dark:text-white">${formatMoney(sumCapital)}</td>
            <td id="inv-foot-gross" class="px-4 py-3.5 font-money text-blue-600 dark:text-blue-400">${formatMoney(sumGross)}</td>
            <td id="inv-foot-profit" class="px-4 py-3.5 font-money ${sumProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">${formatMoney(sumProfit)}</td>
            <td></td>
          </tr>
        </tfoot>
      </table>

      <div id="tt-inv-totalcap" role="tooltip" class="absolute z-50 invisible inline-block px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg shadow-xl opacity-0 tooltip dark:bg-slate-800 border border-slate-700 pointer-events-none">
        Auto-calculated: Capital × Quantity
        <div class="tooltip-arrow" data-popper-arrow></div>
      </div>
      <div id="tt-inv-gross" role="tooltip" class="absolute z-50 invisible inline-block px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg shadow-xl opacity-0 tooltip dark:bg-slate-800 border border-slate-700 pointer-events-none">
        Auto-summed from all Payment Logs for this investment
        <div class="tooltip-arrow" data-popper-arrow></div>
      </div>
      <div id="tt-inv-profit" role="tooltip" class="absolute z-50 invisible inline-block px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg shadow-xl opacity-0 tooltip dark:bg-slate-800 border border-slate-700 pointer-events-none">
        Net gain or recovery: Gross − Total Capital
        <div class="tooltip-arrow" data-popper-arrow></div>
      </div>
    `

    document.getElementById('check-all')?.addEventListener('change', (e) => {
      const checked = e.target.checked
      document.querySelectorAll('[data-pi-row-check]').forEach((cb) => {
        cb.checked = checked
        const id = String(cb.getAttribute('data-pi-row-check'))
        if (checked) this.selectedIds.add(id)
        else this.selectedIds.delete(id)
      })
      this.updateBatchBar()
    })

    this.updatePaginationUI(total, start, pageItems.length, 'investments')
  }

  renderLogsTable() {
    const container = document.getElementById('pi-table-content')
    if (!container) return

    const filtered = this.getFilteredLogs()
    const total = filtered.length
    const totalPages = Math.max(1, Math.ceil(total / this.rowsPerPage))
    if (this.currentPage > totalPages) this.currentPage = totalPages

    const start = (this.currentPage - 1) * this.rowsPerPage
    const pageItems = filtered.slice(start, start + this.rowsPerPage)

    let sumLogs = 0
    for (let i = 0; i < filtered.length; i++) {
      const amt = Number(filtered[i].amount || 0)
      sumLogs += filtered[i].status === 'deduction' ? -amt : amt
    }

    let rowsHtml = ''
    if (pageItems.length === 0) {
      rowsHtml = `
        <tr id="log-empty-row" class="block sm:table-row">
          <td id="log-empty-cell" colspan="8" class="block sm:table-cell px-6 py-12 text-center text-slate-500 dark:text-slate-400">
            <p class="font-semibold text-sm">No payment logs found.</p>
            <p class="text-xs text-slate-400 mt-1">Click "+ Log Payment" to record a monthly collection or remittance.</p>
          </td>
        </tr>
      `
    } else {
      for (let i = 0; i < pageItems.length; i++) {
        const log = pageItems[i]
        const isChecked = this.selectedIds.has(String(log.id))
        const invName = log.personal_investments?.name || 'Investment'
        let statusBadge = 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800'
        let statusLabel = 'Collected'
        let amtColor = 'text-emerald-600 dark:text-emerald-400'
        let amtPrefix = ''
        if (log.status === 'remitted') {
          statusBadge = 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800'
          statusLabel = 'Remitted'
          amtColor = 'text-amber-600 dark:text-amber-400'
        } else if (log.status === 'deduction') {
          statusBadge = 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-800'
          statusLabel = 'Deduction'
          amtColor = 'text-rose-600 dark:text-rose-400'
          amtPrefix = '-'
        }

        rowsHtml += `
          <tr id="log-row-${log.id}" class="block sm:table-row p-4 sm:p-0 mb-3 sm:mb-0 rounded-2xl sm:rounded-none bg-white sm:bg-transparent dark:bg-slate-900 sm:dark:bg-transparent border border-slate-200/90 sm:border-0 sm:border-b sm:border-slate-200 dark:border-slate-800/90 sm:dark:border-slate-800/80 shadow-xs sm:shadow-none hover:bg-blue-50/70 dark:hover:bg-slate-800/70 transition">
            <!-- Mobile Card -->
            <td id="log-mobile-cell-${log.id}" class="block sm:hidden p-0 border-0">
              <div class="space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-money text-lg font-black ${amtColor}">${amtPrefix}${formatMoney(log.amount)}</span>
                  <span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${statusBadge}">${statusLabel}</span>
                </div>
                <div id="log-mobile-view-${log.id}" class="text-xs font-bold text-slate-900 dark:text-white cursor-pointer" data-action="view" data-kind="log" data-id="${log.id}">
                  #${log.id} • ${escapeHtml(invName)}
                </div>
                <div class="flex items-center justify-between text-[11px] text-slate-400">
                  <span>For: <strong class="text-indigo-600 dark:text-indigo-400">${formatMonthShort(log.for_month)}</strong></span>
                  <span class="font-mono">${escapeHtml(log.logged_date)}${log.logged_time ? ` ${String(log.logged_time).slice(0, 5)}` : ''}</span>
                </div>
                <div class="flex items-center justify-end gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button id="log-mobile-edit-${log.id}" type="button" data-action="edit" data-kind="log" data-id="${log.id}" class="px-2.5 py-1 text-[11px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-600 hover:text-white dark:bg-blue-950/60 dark:text-blue-300 rounded-lg transition cursor-pointer">Edit</button>
                  <button id="log-mobile-del-${log.id}" type="button" data-action="delete" data-kind="log" data-id="${log.id}" class="px-2.5 py-1 text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-600 hover:text-white dark:bg-rose-950/60 dark:text-rose-300 rounded-lg transition cursor-pointer">Delete</button>
                </div>
              </div>
            </td>

            <!-- Desktop Cells -->
            <td id="log-check-cell-${log.id}" class="hidden sm:table-cell p-4 bg-slate-100/60 dark:bg-slate-800/40">
              <input id="log-check-${log.id}" type="checkbox" data-pi-row-check="${log.id}" ${isChecked ? 'checked' : ''} class="w-4 h-4 text-blue-600 rounded-sm cursor-pointer" />
            </td>
            <td id="log-inv-cell-${log.id}" class="hidden sm:table-cell px-5 py-3.5">
              <button id="log-view-btn-${log.id}" type="button" data-action="view" data-kind="log" data-id="${log.id}" class="font-bold text-slate-900 dark:text-white hover:text-blue-600 transition cursor-pointer">
                ${escapeHtml(invName)}
              </button>
              <span class="block text-[10px] font-mono text-slate-400">Log #${log.id}</span>
            </td>
            <td id="log-amt-cell-${log.id}" class="hidden sm:table-cell px-4 py-3.5 bg-slate-200/40 dark:bg-slate-800/40 font-money text-xs font-extrabold ${amtColor}">
              ${amtPrefix}${formatMoney(log.amount)}
            </td>
            <td id="log-status-cell-${log.id}" class="hidden sm:table-cell px-4 py-3.5">
              <span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${statusBadge}">${statusLabel}</span>
            </td>
            <td id="log-month-cell-${log.id}" class="hidden sm:table-cell px-4 py-3.5 bg-slate-200/40 dark:bg-slate-800/40 text-xs font-bold text-indigo-600 dark:text-indigo-400">
              ${formatMonthShort(log.for_month)}
            </td>
            <td id="log-datetime-cell-${log.id}" class="hidden sm:table-cell px-4 py-3.5 text-xs font-mono text-slate-500 dark:text-slate-400">
              ${escapeHtml(log.logged_date)}${log.logged_time ? ` • ${String(log.logged_time).slice(0, 5)}` : ''}
            </td>
            <td id="log-notes-cell-${log.id}" class="hidden sm:table-cell px-4 py-3.5 bg-slate-200/40 dark:bg-slate-800/40 text-xs text-slate-500 dark:text-slate-400 max-w-[180px] truncate">
              ${escapeHtml(log.notes || '--')}
            </td>
            <td id="log-actions-cell-${log.id}" class="hidden sm:table-cell px-4 py-3.5 text-right whitespace-nowrap">
              <div class="inline-flex items-center space-x-1">
                <button id="log-edit-${log.id}" type="button" data-action="edit" data-kind="log" data-id="${log.id}" title="Edit Log" class="p-1.5 text-blue-600 hover:bg-blue-600 hover:text-white dark:text-blue-400 rounded-lg transition cursor-pointer">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
                </button>
                <button id="log-del-${log.id}" type="button" data-action="delete" data-kind="log" data-id="${log.id}" title="Delete Log" class="p-1.5 text-rose-600 hover:bg-rose-600 hover:text-white dark:text-rose-400 rounded-lg transition cursor-pointer">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                </button>
              </div>
            </td>
          </tr>
        `
      }
    }

    container.innerHTML = `
      <table id="pi-logs-table" class="pi-table-body-surface w-full text-sm text-left text-slate-600 dark:text-slate-300 bg-dirty-white dark:bg-slate-900">
        <thead id="pi-logs-thead" class="pi-table-head hidden sm:table-header-group text-xs text-slate-700 dark:text-slate-300 uppercase border-b border-slate-200 dark:border-slate-800 bg-dirty-white dark:bg-slate-900">
          <tr id="pi-logs-head-row">
            <th id="th-log-check" class="p-4 bg-slate-100/60 dark:bg-slate-800/40"><input id="check-all" type="checkbox" class="w-4 h-4 text-blue-600 rounded-sm cursor-pointer" /></th>
            <th id="th-log-investment" class="px-5 py-3.5 font-bold">Investment</th>
            <th id="th-log-amount" class="px-4 py-3.5 font-bold bg-slate-200/50 dark:bg-slate-800/40 cursor-pointer select-none" data-pi-sort="amount">Amount (₱)</th>
            <th id="th-log-status" data-tooltip-target="tt-log-status" data-tooltip-placement="top" class="px-4 py-3.5 font-bold cursor-help">
              <span class="inline-flex items-center gap-1">Status <span class="text-blue-500 text-[10px]">ⓘ</span></span>
            </th>
            <th id="th-log-for-month" data-tooltip-target="tt-log-formonth" data-tooltip-placement="top" class="px-4 py-3.5 font-bold bg-slate-200/50 dark:bg-slate-800/40 cursor-help">
              <span class="inline-flex items-center gap-1">For the Month <span class="text-blue-500 text-[10px]">ⓘ</span></span>
            </th>
            <th id="th-log-date-time" data-tooltip-target="tt-log-datetime" data-tooltip-placement="top" class="px-4 py-3.5 font-bold cursor-pointer select-none" data-pi-sort="logged_date">
              <span class="inline-flex items-center gap-1">Date &amp; Time <span class="text-blue-500 text-[10px]">ⓘ</span></span>
            </th>
            <th id="th-log-notes" class="px-4 py-3.5 font-bold bg-slate-200/50 dark:bg-slate-800/40">Notes</th>
            <th id="th-log-actions" class="px-4 py-3.5 font-bold text-right">Actions</th>
          </tr>
        </thead>
        <tbody id="pi-logs-tbody">${rowsHtml}</tbody>
        <tfoot id="pi-logs-tfoot" class="hidden sm:table-footer-group bg-slate-100 dark:bg-slate-800/80 border-t-2 border-slate-300 dark:border-slate-700 text-xs font-black">
          <tr id="pi-logs-total-row">
            <td colspan="2" class="px-5 py-3.5 uppercase tracking-wider text-slate-700 dark:text-slate-200">Total (Filtered Logs)</td>
            <td id="log-foot-total" class="px-4 py-3.5 font-money text-emerald-600 dark:text-emerald-400">${formatMoney(sumLogs)}</td>
            <td colspan="5"></td>
          </tr>
        </tfoot>
      </table>

      <div id="tt-log-status" role="tooltip" class="absolute z-50 invisible inline-block px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg shadow-xl opacity-0 tooltip dark:bg-slate-800 border border-slate-700 pointer-events-none">
        Collected = Cash received | Remitted = Pushed to bank | Deduction = Deducted from collected &amp; allocated capital
        <div class="tooltip-arrow" data-popper-arrow></div>
      </div>
      <div id="tt-log-formonth" role="tooltip" class="absolute z-50 invisible inline-block px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg shadow-xl opacity-0 tooltip dark:bg-slate-800 border border-slate-700 pointer-events-none">
        Applicable Month &amp; Year this payment counts toward in the Monthly Grid
        <div class="tooltip-arrow" data-popper-arrow></div>
      </div>
      <div id="tt-log-datetime" role="tooltip" class="absolute z-50 invisible inline-block px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg shadow-xl opacity-0 tooltip dark:bg-slate-800 border border-slate-700 pointer-events-none">
        Actual date &amp; optional time when this payment was logged
        <div class="tooltip-arrow" data-popper-arrow></div>
      </div>
    `

    document.getElementById('check-all')?.addEventListener('change', (e) => {
      const checked = e.target.checked
      document.querySelectorAll('[data-pi-row-check]').forEach((cb) => {
        cb.checked = checked
        const id = String(cb.getAttribute('data-pi-row-check'))
        if (checked) this.selectedIds.add(id)
        else this.selectedIds.delete(id)
      })
      this.updateBatchBar()
    })

    this.updatePaginationUI(total, start, pageItems.length, 'payment logs')
  }

  renderMonthlyGrid() {
    const container = document.getElementById('pi-table-content')
    if (!container) return

    const year = this.getNumericYear()
    const items = this.getFilteredInvestments()
    const monthlyTotals = Array(12).fill(0)
    let grandCapital = 0
    let grandGross = 0
    let grandProfit = 0

    let bodyHtml = ''
    if (items.length === 0) {
      bodyHtml = `
        <tr id="grid-empty-row">
          <td id="grid-empty-cell" colspan="16" class="px-6 py-12 text-center text-slate-500 dark:text-slate-400">
            No investments to display in the ${year} monthly grid.
          </td>
        </tr>
      `
    } else {
      for (let i = 0; i < items.length; i++) {
        const inv = items[i]
        grandCapital += inv.total_capital
        grandGross += inv.gross
        grandProfit += inv.profit

        let cellsHtml = ''
        for (let m = 0; m < 12; m++) {
          const mm = String(m + 1).padStart(2, '0')
          const ym = `${year}-${mm}`
          const cell = inv.monthMap?.[ym]
          const val = cell ? cell.total : 0
          monthlyTotals[m] += val

          let cellClasses = 'text-slate-300 dark:text-slate-700 hover:bg-blue-50 dark:hover:bg-slate-800'
          if (cell && cell.count > 0) {
            if (val < 0 || (cell.deduction > 0 && cell.collected === 0 && cell.remitted === 0)) {
              cellClasses = 'bg-rose-100 text-rose-800 font-bold dark:bg-rose-500/25 dark:text-rose-300 hover:ring-2 hover:ring-rose-400'
            } else if (cell.remitted > 0 && cell.collected === 0) {
              cellClasses = 'bg-amber-200/90 text-amber-950 font-bold dark:bg-amber-500/30 dark:text-amber-200 hover:ring-2 hover:ring-amber-400'
            } else if (cell.collected > 0 && cell.remitted === 0) {
              cellClasses = 'bg-emerald-100 text-emerald-900 font-bold dark:bg-emerald-500/25 dark:text-emerald-300 hover:ring-2 hover:ring-emerald-400'
            } else {
              cellClasses = 'bg-sky-100 text-sky-900 font-bold dark:bg-sky-500/25 dark:text-sky-200 hover:ring-2 hover:ring-sky-400'
            }
          }

          cellsHtml += `
            <td id="grid-cell-${inv.id}-${ym}" data-grid-inv="${inv.id}" data-grid-ym="${ym}" title="Click to add log for ${escapeHtml(inv.name)} (${MONTH_SHORT[m]} ${year})"
              class="px-2.5 py-2.5 text-right font-money text-[11px] border-l border-slate-100 dark:border-slate-800 cursor-pointer transition whitespace-nowrap ${cellClasses}">
              ${cell && cell.count > 0 ? formatMoney(val) : '—'}
            </td>
          `
        }

        const profitColor = inv.profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
        bodyHtml += `
          <tr id="grid-row-${inv.id}" class="border-b border-slate-200 dark:border-slate-800 hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
            <td id="grid-name-${inv.id}" class="sticky left-0 z-10 bg-white dark:bg-slate-900 px-4 py-2.5 font-bold text-xs text-slate-900 dark:text-white border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
              <button id="grid-view-${inv.id}" type="button" data-action="view" data-kind="inv" data-id="${inv.id}" class="hover:text-blue-600 cursor-pointer text-left">
                ${escapeHtml(inv.name)}
              </button>
            </td>
            <td id="grid-cap-${inv.id}" class="px-3 py-2.5 text-right font-money text-[11px] font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">${formatMoney(inv.total_capital)}</td>
            <td id="grid-gross-${inv.id}" class="px-3 py-2.5 text-right font-money text-[11px] font-bold text-blue-600 dark:text-blue-400 whitespace-nowrap">${formatMoney(inv.gross)}</td>
            <td id="grid-profit-${inv.id}" class="px-3 py-2.5 text-right font-money text-[11px] font-black ${profitColor} whitespace-nowrap">${formatMoney(inv.profit)}</td>
            ${cellsHtml}
          </tr>
        `
      }
    }

    const monthTotalCells = monthlyTotals
      .map((val, idx) => `<td id="grid-foot-m-${idx + 1}" class="px-2.5 py-3 text-right font-money text-[11px] text-rose-600 dark:text-rose-400 border-l border-slate-200 dark:border-slate-700 whitespace-nowrap">${formatMoney(val)}</td>`)
      .join('')

    container.innerHTML = `
      <div id="grid-legend-bar" class="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div class="flex items-center gap-3">
          <span class="font-bold text-slate-600 dark:text-slate-300">Grid Legend (${year}):</span>
          <span class="inline-flex items-center gap-1"><span class="w-3 h-3 rounded bg-emerald-200 border border-emerald-400"></span> Collected</span>
          <span class="inline-flex items-center gap-1"><span class="w-3 h-3 rounded bg-amber-300 border border-amber-500"></span> Remitted</span>
          <span class="inline-flex items-center gap-1"><span class="w-3 h-3 rounded bg-rose-200 border border-rose-400"></span> Deduction</span>
        </div>
        <span class="text-slate-400">Tap any month cell to log a payment</span>
      </div>
      <div id="grid-scroll-wrap" class="overflow-x-auto scrollbar-subtle">
        <table id="pi-grid-table" class="pi-table-body-surface w-full text-xs text-left text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900">
          <thead id="pi-grid-thead" class="pi-table-head text-[11px] uppercase border-b border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
            <tr id="pi-grid-head-row">
              <th id="th-grid-investment" class="sticky left-0 z-20 bg-slate-100 dark:bg-slate-800 px-4 py-3 font-extrabold border-r border-slate-200 dark:border-slate-700">Investment</th>
              <th id="th-grid-capital" class="px-3 py-3 text-right font-bold">Capital</th>
              <th id="th-grid-gross" class="px-3 py-3 text-right font-bold">Gross</th>
              <th id="th-grid-profit" class="px-3 py-3 text-right font-bold">Profit</th>
              ${MONTH_SHORT.map((m, idx) => `<th id="th-grid-month-${String(idx + 1).padStart(2, '0')}" class="px-2.5 py-3 text-right font-bold border-l border-slate-200 dark:border-slate-700">${m}</th>`).join('')}
            </tr>
          </thead>
          <tbody id="pi-grid-tbody">${bodyHtml}</tbody>
          <tfoot id="pi-grid-tfoot" class="bg-slate-100 dark:bg-slate-800/90 border-t-2 border-slate-300 dark:border-slate-700 font-black">
            <tr id="pi-grid-total-row">
              <td class="sticky left-0 z-10 bg-slate-100 dark:bg-slate-800 px-4 py-3 uppercase text-slate-800 dark:text-white border-r border-slate-200 dark:border-slate-700">Total</td>
              <td id="grid-foot-capital" class="px-3 py-3 text-right font-money text-slate-900 dark:text-white whitespace-nowrap">${formatMoney(grandCapital)}</td>
              <td id="grid-foot-gross" class="px-3 py-3 text-right font-money text-blue-600 dark:text-blue-400 whitespace-nowrap">${formatMoney(grandGross)}</td>
              <td id="grid-foot-profit" class="px-3 py-3 text-right font-money ${grandProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'} whitespace-nowrap">${formatMoney(grandProfit)}</td>
              ${monthTotalCells}
            </tr>
          </tfoot>
        </table>
      </div>
    `
  }

  updatePaginationUI(total, start, count, noun) {
    const label = document.getElementById('page-size-label')
    const totalEl = document.getElementById('total-count')
    const nounEl = document.getElementById('total-noun')
    const pageNums = document.getElementById('page-numbers')
    const prevBtn = document.getElementById('prev-btn')
    const nextBtn = document.getElementById('next-btn')

    const end = count > 0 ? start + count : 0
    const displayStart = count > 0 ? start + 1 : 0
    if (label) label.textContent = `${displayStart}-${end}`
    if (totalEl) totalEl.textContent = String(total)
    if (nounEl) nounEl.textContent = noun

    const totalPages = Math.max(1, Math.ceil(total / this.rowsPerPage))
    if (prevBtn) prevBtn.disabled = this.currentPage <= 1
    if (nextBtn) nextBtn.disabled = this.currentPage >= totalPages

    if (pageNums) {
      let html = ''
      for (let p = 1; p <= totalPages; p++) {
        const active = p === this.currentPage
        html += `
          <button id="pi-page-btn-${p}" type="button" data-pi-page="${p}" class="px-2.5 py-1 text-xs font-bold rounded-lg transition cursor-pointer ${
            active
              ? 'bg-white text-blue-700 shadow-sm'
              : 'bg-blue-700/70 dark:bg-slate-800 text-white hover:bg-blue-800'
          }">${p}</button>
        `
      }
      pageNums.innerHTML = html
      pageNums.querySelectorAll('[data-pi-page]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.currentPage = parseInt(btn.getAttribute('data-pi-page'), 10) || 1
          this.renderActiveView()
        })
      })
    }
  }

  updateBatchBar() {
    const bar = document.getElementById('batch-bar')
    const countEl = document.getElementById('batch-count')
    if (!bar || !countEl) return
    if (this.selectedIds.size > 0) {
      bar.classList.remove('hidden')
      countEl.textContent = `${this.selectedIds.size} selected`
    } else {
      bar.classList.add('hidden')
    }
  }

  async deleteInvestment(id) {
    const res = await investmentsApi.deleteInvestment(id)
    if (!res.success) {
      this.parent?.animations?.toast?.show(res.error || 'Could not delete investment.', 'error')
      return
    }
    this.selectedIds.delete(String(id))
    this.updateBatchBar()
    await this.parent?.reloadData()
    this.parent?.animations?.toast?.show('Investment deleted!', 'delete')
  }

  async deleteLog(id) {
    const res = await investmentsApi.deleteLog(id)
    if (!res.success) {
      this.parent?.animations?.toast?.show(res.error || 'Could not delete payment log.', 'error')
      return
    }
    this.selectedIds.delete(String(id))
    this.updateBatchBar()
    await this.parent?.reloadData()
    this.parent?.animations?.toast?.show('Payment log deleted! Gross & Profit updated.', 'delete')
  }

  async deleteSelectedBatch() {
    const ids = Array.from(this.selectedIds)
    if (ids.length === 0) return

    for (let i = 0; i < ids.length; i++) {
      if (this.activeTab === 'logs') {
        await investmentsApi.deleteLog(ids[i])
      } else {
        await investmentsApi.deleteInvestment(ids[i])
      }
    }

    this.selectedIds.clear()
    this.updateBatchBar()
    await this.parent?.reloadData()
    this.parent?.animations?.toast?.show(`Deleted ${ids.length} selected record(s).`, 'delete')
  }

  exportCsv(selectedOnly = false) {
    let headers = []
    let rows = []

    if (this.activeTab === 'logs') {
      headers = ['ID', 'Investment', 'Amount', 'Status', 'For Month', 'Logged Date', 'Logged Time', 'Notes']
      const list = this.getFilteredLogs().filter((l) => !selectedOnly || this.selectedIds.has(String(l.id)))
      for (let i = 0; i < list.length; i++) {
        const l = list[i]
        rows.push([
          l.id,
          l.personal_investments?.name || '',
          l.amount,
          l.status,
          l.for_month,
          l.logged_date,
          l.logged_time || '',
          l.notes || ''
        ])
      }
    } else {
      headers = ['ID', 'Ref Code', 'Name', 'Category', 'Capital', 'Quantity', 'Total Capital', 'Gross', 'Profit', 'Month/Year', 'Notes']
      const list = this.getFilteredInvestments().filter((item) => !selectedOnly || this.selectedIds.has(String(item.id)))
      for (let i = 0; i < list.length; i++) {
        const item = list[i]
        rows.push([
          item.id,
          item.ref_code || '',
          item.name,
          item.category,
          item.capital,
          item.quantity,
          item.total_capital,
          item.gross,
          item.profit,
          item.for_month,
          item.notes || ''
        ])
      }
    }

    const csv = [headers, ...rows]
      .map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n')

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `personal-investments-${this.activeTab}-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    this.parent?.animations?.toast?.show('CSV exported!')
  }
}
