import { investmentsApi, storageManager } from '../../../api/index.js'

const CATEGORY_SUGGESTIONS = ['Motorcycle', 'Pisonet', 'Merchandise', 'Gadgets', 'Personal']
const INVESTMENT_DRAFT_KEY = 'pi_add_investment'
const LOG_DRAFT_KEY = 'pi_add_log'
const DRAFT_TTL_MS = 90000 // 1.5 minutes auto-expiry

function formatMoney(val) {
  const num = Number(val || 0)
  const prefix = num < 0 ? '-₱' : '₱'
  return `${prefix}${Math.abs(num).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`
}

function parseFormattedNumber(str) {
  const cleaned = String(str || '').replace(/,/g, '').trim()
  const num = parseFloat(cleaned)
  return Number.isFinite(num) ? num : 0
}

function formatMonthLabel(ym) {
  if (!/^\d{4}-\d{2}/.test(ym || '')) return '--'
  const [y, m] = ym.slice(0, 7).split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

/**
 * Manages off-canvas drawers for Personal Investments:
 * - Add / Edit Investment (#drawer-investment)
 * - Add / Edit Monthly Payment Log (#drawer-log)
 * - View Details (#drawer-view)
 */
export class InvestmentsDrawerController {
  constructor(parent) {
    this.parent = parent
    this.editingInvestmentId = null
    this.editingLogId = null
    this.logStatus = 'collected'
  }

  init() {
    this.ensureBackdrop()
    this.bindInvestmentDrawer()
    this.bindLogDrawer()
    this.bindViewDrawer()
  }

  ensureBackdrop() {
    if (document.getElementById('pi-drawer-backdrop')) return
    const backdrop = document.createElement('div')
    backdrop.id = 'pi-drawer-backdrop'
    backdrop.className = 'fixed inset-0 z-40 bg-slate-950/45 backdrop-blur-xs transition-opacity duration-200 hidden opacity-0'
    document.body.appendChild(backdrop)

    backdrop.addEventListener('click', () => {
      this.closeAllDrawers()
    })

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.closeAllDrawers()
      }
    })
  }

  showBackdrop() {
    this.ensureBackdrop()
    const backdrop = document.getElementById('pi-drawer-backdrop')
    if (!backdrop) return
    backdrop.classList.remove('hidden')
    requestAnimationFrame(() => {
      backdrop.classList.remove('opacity-0')
      backdrop.classList.add('opacity-100')
    })
  }

  isAnyDrawerOpen() {
    const invEl = document.getElementById('drawer-investment')
    const logEl = document.getElementById('drawer-log')
    const customEl = document.getElementById('drawer-customizer')
    const viewEl = document.getElementById('drawer-view')
    const isInvOpen = invEl?.classList.contains('translate-y-0') || invEl?.classList.contains('sm:translate-x-0')
    const isLogOpen = logEl?.classList.contains('translate-y-0') || logEl?.classList.contains('sm:translate-x-0')
    const isCustomOpen = customEl?.classList.contains('translate-x-0')
    const isViewOpen = viewEl?.classList.contains('translate-y-0') || viewEl?.classList.contains('sm:translate-x-0')
    return Boolean(isInvOpen || isLogOpen || isCustomOpen || isViewOpen)
  }

  hideBackdropIfNoneOpen() {
    if (!this.isAnyDrawerOpen()) {
      const backdrop = document.getElementById('pi-drawer-backdrop')
      if (backdrop) {
        backdrop.classList.remove('opacity-100')
        backdrop.classList.add('opacity-0')
        setTimeout(() => {
          if (!document.body.classList.contains('overflow-hidden')) {
            backdrop.classList.add('hidden')
          }
        }, 200)
      }
    }
  }

  closeAllDrawers() {
    this.closeInvestmentDrawer()
    this.closeLogDrawer()
    this.closeViewDrawer()
    this.parent?.customizer?.closeDrawer?.()
  }

  lockBodyScroll() {
    document.body.classList.add('overflow-hidden')
    this.showBackdrop()
  }

  unlockBodyScroll() {
    if (!this.isAnyDrawerOpen()) {
      document.body.classList.remove('overflow-hidden')
      this.hideBackdropIfNoneOpen()
    }
  }

  attachCommaFormatter(inputEl, onChangeCallback = null) {
    if (!inputEl) return
    inputEl.addEventListener('input', (e) => {
      const value = e.target.value.replace(/[^0-9.]/g, '')
      const parts = value.split('.')
      let integerPart = parts[0]
      const decimalPart = parts.length > 1 ? `.${parts[1].slice(0, 2)}` : ''
      if (integerPart) {
        integerPart = parseInt(integerPart, 10).toLocaleString('en-US')
      }
      e.target.value = `${integerPart}${decimalPart}`
      if (onChangeCallback) onChangeCallback()
    })

    inputEl.addEventListener('blur', (e) => {
      const raw = parseFormattedNumber(e.target.value)
      if (raw > 0) {
        e.target.value = raw.toLocaleString('en-US', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2
        })
      }
      if (onChangeCallback) onChangeCallback()
    })
  }

  bindDatepicker(inputEl, drawerId, customOptions = {}) {
    if (!inputEl || inputEl._piPickerBound || !window.Datepicker) return
    inputEl._piPickerBound = true
    if (!customOptions.allowTyping) {
      inputEl.setAttribute('inputmode', 'none')
    }

    const picker = new window.Datepicker(inputEl, {
      autohide: true,
      format: customOptions.format || 'yyyy-mm-dd',
      orientation: 'auto',
      ...(customOptions.pickLevel !== undefined ? { pickLevel: customOptions.pickLevel } : {})
    })
    inputEl._datepicker = picker

    const adjustPosition = () => {
      const pickerEl = picker?.picker?.element || document.querySelector('.datepicker.dropdown.active')
      if (!pickerEl) return
      const rect = inputEl.getBoundingClientRect()
      const pickerRect = pickerEl.getBoundingClientRect()
      const calH = pickerRect.height || 305
      const calW = pickerRect.width || 280
      pickerEl.style.position = 'fixed'
      pickerEl.style.zIndex = '70'
      pickerEl.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - calW - 8))}px`
      if (window.innerHeight - rect.bottom < calH + 10 && rect.top > calH) {
        pickerEl.style.top = `${Math.max(8, rect.top - calH - 6)}px`
      } else {
        pickerEl.style.top = `${Math.max(8, Math.min(window.innerHeight - calH - 8, rect.bottom + 6))}px`
      }
    }

    inputEl.addEventListener('click', () => {
      picker.show?.()
      setTimeout(adjustPosition, 15)
    })
    inputEl.addEventListener('focus', () => setTimeout(adjustPosition, 15))
    document.getElementById(drawerId)?.addEventListener('scroll', () => requestAnimationFrame(adjustPosition), { passive: true })
  }

  // ========================================================================
  // DRAWER 1: ADD / EDIT INVESTMENT
  // ========================================================================
  bindInvestmentDrawer() {
    const addBtn = document.getElementById('add-investment-btn')
    const closeBtn = document.getElementById('close-investment-drawer')
    const cancelBtn = document.getElementById('cancel-investment-btn')
    const form = document.getElementById('investment-form')
    const capitalEl = document.getElementById('inv-capital')
    const suggestedEl = document.getElementById('inv-suggested-payment')
    const qtyEl = document.getElementById('inv-qty')

    addBtn?.addEventListener('click', () => this.openCreateInvestment())
    closeBtn?.addEventListener('click', () => this.closeInvestmentDrawer())
    cancelBtn?.addEventListener('click', () => {
      storageManager.tempDraft.clearDraft(INVESTMENT_DRAFT_KEY)
      this.closeInvestmentDrawer()
    })

    const updateTotalPreview = () => {
      const cap = parseFormattedNumber(capitalEl?.value)
      const qty = Math.max(1, parseInt(qtyEl?.value || '1', 10) || 1)
      const previewEl = document.getElementById('inv-total-preview')
      if (previewEl) {
        previewEl.textContent = formatMoney(cap * qty)
      }
    }

    const persistInvestmentDraft = () => {
      if (this.editingInvestmentId !== null) return
      storageManager.tempDraft.setDraft(
        INVESTMENT_DRAFT_KEY,
        {
          name: document.getElementById('inv-name')?.value || '',
          category: document.getElementById('inv-category')?.value || 'Personal',
          capital: document.getElementById('inv-capital')?.value || '',
          suggested_payment: document.getElementById('inv-suggested-payment')?.value || '',
          quantity: document.getElementById('inv-qty')?.value || '1',
          for_month: document.getElementById('inv-for-month')?.value || '',
          notes: document.getElementById('inv-notes')?.value || ''
        },
        DRAFT_TTL_MS
      )
    }

    this.attachCommaFormatter(capitalEl, () => {
      updateTotalPreview()
      persistInvestmentDraft()
    })
    this.attachCommaFormatter(suggestedEl, persistInvestmentDraft)
    qtyEl?.addEventListener('input', () => {
      updateTotalPreview()
      persistInvestmentDraft()
    })
    ;['inv-name', 'inv-category', 'inv-for-month', 'inv-notes'].forEach((id) => {
      const el = document.getElementById(id)
      el?.addEventListener('input', persistInvestmentDraft)
      el?.addEventListener('change', persistInvestmentDraft)
    })

    this.bindInvCategoryDropdown(persistInvestmentDraft)

    form?.addEventListener('submit', async (e) => {
      e.preventDefault()
      await this.saveInvestment()
    })
  }

  getAvailableCategories() {
    const set = new Set(CATEGORY_SUGGESTIONS)
    const list = this.parent?.investments || []
    for (let i = 0; i < list.length; i++) {
      const cat = String(list[i].category || '').trim()
      if (cat) set.add(cat)
    }
    return Array.from(set)
  }

  bindInvCategoryDropdown(onSelectCallback = null) {
    const btn = document.getElementById('inv-category-btn')
    const menu = document.getElementById('inv-category-menu')
    const search = document.getElementById('inv-category-search')
    const listEl = document.getElementById('inv-category-list')
    const addBtn = document.getElementById('inv-category-add-btn')

    btn?.addEventListener('click', (e) => {
      e.stopPropagation()
      const isHidden = menu?.classList.contains('hidden')
      if (isHidden) {
        menu?.classList.remove('hidden')
        btn.setAttribute('aria-expanded', 'true')
        this.renderInvCategoryItems('')
        if (search) {
          search.value = ''
          setTimeout(() => search.focus(), 30)
        }
      } else {
        menu?.classList.add('hidden')
        btn.setAttribute('aria-expanded', 'false')
      }
    })

    search?.addEventListener('input', (e) => {
      this.renderInvCategoryItems(e.target.value)
    })

    listEl?.addEventListener('click', (e) => {
      const itemBtn = e.target.closest('[data-inv-cat-val]')
      if (!itemBtn) return
      const val = itemBtn.getAttribute('data-inv-cat-val')
      this.selectInvCategory(val)
      menu?.classList.add('hidden')
      btn?.setAttribute('aria-expanded', 'false')
      if (onSelectCallback) onSelectCallback()
    })

    addBtn?.addEventListener('click', () => {
      const val = search?.value.trim()
      if (!val) return
      this.selectInvCategory(val)
      menu?.classList.add('hidden')
      btn?.setAttribute('aria-expanded', 'false')
      if (onSelectCallback) onSelectCallback()
    })

    document.addEventListener('click', (e) => {
      if (!menu || menu.classList.contains('hidden')) return
      if (!menu.contains(e.target) && !btn?.contains(e.target)) {
        menu.classList.add('hidden')
        btn?.setAttribute('aria-expanded', 'false')
      }
    })
  }

  renderInvCategoryItems(filter = '') {
    const listEl = document.getElementById('inv-category-list')
    const hiddenInput = document.getElementById('inv-category')
    const addWrap = document.getElementById('inv-category-add-wrap')
    const addText = document.getElementById('inv-category-add-text')
    if (!listEl) return

    const cats = this.getAvailableCategories()
    const q = filter.trim().toLowerCase()
    const currentVal = String(hiddenInput?.value || 'Personal')

    let html = ''
    let exactMatch = false
    for (let i = 0; i < cats.length; i++) {
      const cat = cats[i]
      if (cat.toLowerCase() === q) exactMatch = true
      if (q && !cat.toLowerCase().includes(q)) continue
      const active = cat === currentVal
      html += `
        <li>
          <button id="inv-cat-opt-${i}" type="button" data-inv-cat-val="${cat}"
            class="w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition cursor-pointer ${
              active
                ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 font-bold'
                : 'hover:bg-slate-100 dark:hover:bg-slate-700/60 text-slate-800 dark:text-slate-200 font-medium'
            }">
            <span>${cat}</span>
          </button>
        </li>
      `
    }

    listEl.innerHTML = html || '<li class="px-3 py-2 text-center text-slate-400">Type below to add new category</li>'
    if (addWrap && addText) {
      if (filter.trim() && !exactMatch) {
        addWrap.classList.remove('hidden')
        addText.textContent = filter.trim()
      } else {
        addWrap.classList.add('hidden')
      }
    }
  }

  selectInvCategory(val) {
    const hiddenInput = document.getElementById('inv-category')
    const labelEl = document.getElementById('inv-category-label')
    const clean = String(val || 'Personal').trim() || 'Personal'
    if (hiddenInput) hiddenInput.value = clean
    if (labelEl) labelEl.textContent = clean
  }

  openCreateInvestment() {
    this.editingInvestmentId = null
    document.getElementById('inv-drawer-title').textContent = 'Add Personal Investment'
    document.getElementById('inv-drawer-sub').textContent = 'Track capital, quantity, and monthly returns'
    document.getElementById('inv-save-btn').textContent = 'Save Investment'

    const draft = storageManager.tempDraft.getDraft(INVESTMENT_DRAFT_KEY)
    const defaultMonth = new Date().toISOString().slice(0, 7)

    document.getElementById('inv-name').value = draft?.name || ''
    this.selectInvCategory(draft?.category || 'Personal')
    this.renderInvCategoryItems('')
    document.getElementById('inv-capital').value = draft?.capital || ''
    document.getElementById('inv-suggested-payment').value = draft?.suggested_payment || ''
    document.getElementById('inv-qty').value = draft?.quantity || '1'
    document.getElementById('inv-for-month').value = draft?.for_month || defaultMonth
    document.getElementById('inv-notes').value = draft?.notes || ''

    const cap = parseFormattedNumber(draft?.capital)
    const qty = Math.max(1, parseInt(draft?.quantity || '1', 10) || 1)
    document.getElementById('inv-total-preview').textContent = formatMoney(cap * qty)

    const drawer = document.getElementById('drawer-investment')
    drawer?.classList.remove('translate-y-full', 'sm:translate-x-full')
    drawer?.classList.add('translate-y-0', 'sm:translate-x-0')
    this.lockBodyScroll()
  }

  openEditInvestment(item) {
    if (!item) return
    this.editingInvestmentId = item.id
    document.getElementById('inv-drawer-title').textContent = `Edit ${item.ref_code || 'Investment'}`
    document.getElementById('inv-drawer-sub').textContent = item.name
    document.getElementById('inv-save-btn').textContent = 'Update Investment'

    document.getElementById('inv-name').value = item.name || ''
    this.selectInvCategory(item.category || 'Personal')
    this.renderInvCategoryItems('')
    document.getElementById('inv-capital').value = Number(item.capital || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })
    document.getElementById('inv-suggested-payment').value = Number(item.suggested_payment || 0) > 0
      ? Number(item.suggested_payment).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : ''
    document.getElementById('inv-qty').value = String(item.quantity || 1)
    document.getElementById('inv-for-month').value = item.for_month || new Date().toISOString().slice(0, 7)
    document.getElementById('inv-notes').value = item.notes || ''
    document.getElementById('inv-total-preview').textContent = formatMoney(Number(item.capital || 0) * Number(item.quantity || 1))

    const drawer = document.getElementById('drawer-investment')
    drawer?.classList.remove('translate-y-full', 'sm:translate-x-full')
    drawer?.classList.add('translate-y-0', 'sm:translate-x-0')
    this.lockBodyScroll()
  }

  closeInvestmentDrawer() {
    const drawer = document.getElementById('drawer-investment')
    drawer?.classList.remove('translate-y-0', 'sm:translate-x-0')
    drawer?.classList.add('translate-y-full', 'sm:translate-x-full')
    this.unlockBodyScroll()
  }

  async saveInvestment() {
    const username = storageManager.session.getUsername()
    const name = document.getElementById('inv-name')?.value.trim()
    const category = document.getElementById('inv-category')?.value.trim() || 'Personal'
    const capital = parseFormattedNumber(document.getElementById('inv-capital')?.value)
    const suggestedRaw = parseFormattedNumber(document.getElementById('inv-suggested-payment')?.value)
    const suggestedPayment = suggestedRaw > 0 ? suggestedRaw : null
    const quantity = Math.max(1, parseInt(document.getElementById('inv-qty')?.value || '1', 10) || 1)
    const forMonth = document.getElementById('inv-for-month')?.value || new Date().toISOString().slice(0, 7)
    const notes = document.getElementById('inv-notes')?.value.trim() || ''

    if (!name) {
      this.parent?.animations?.shake?.shake('#inv-name')
      this.parent?.animations?.toast?.show('Please enter an investment name.', 'warning')
      return
    }

    const saveBtn = document.getElementById('inv-save-btn')
    const originalText = saveBtn?.textContent || 'Save'
    if (saveBtn) {
      saveBtn.disabled = true
      saveBtn.textContent = 'Saving...'
    }

    const isEditing = this.editingInvestmentId !== null && this.editingInvestmentId !== undefined

    try {
      const res = isEditing
        ? await investmentsApi.updateInvestment(this.editingInvestmentId, {
            name,
            category,
            capital,
            suggested_payment: suggestedPayment,
            quantity,
            for_month: forMonth,
            notes
          })
        : await investmentsApi.createInvestment({
            username,
            name,
            category,
            capital,
            suggested_payment: suggestedPayment,
            quantity,
            for_month: forMonth,
            notes
          })

      if (!res.success) {
        throw new Error(res.error || 'Failed to save investment')
      }

      if (!isEditing) {
        storageManager.tempDraft.clearDraft(INVESTMENT_DRAFT_KEY)
      }
      this.closeInvestmentDrawer()
      await this.parent?.reloadData()
      this.parent?.animations?.toast?.show(
        isEditing ? 'Investment updated!' : 'Investment added to portfolio!'
      )
    } catch (err) {
      this.parent?.animations?.toast?.show(err.message || 'Could not save investment.', 'error')
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false
        saveBtn.textContent = originalText
      }
    }
  }

  // ========================================================================
  // DRAWER 2: ADD / EDIT MONTHLY PAYMENT LOG
  // ========================================================================
  bindLogDrawer() {
    const addLogBtn = document.getElementById('add-log-btn')
    const closeBtn = document.getElementById('close-log-drawer')
    const cancelBtn = document.getElementById('cancel-log-btn')
    const form = document.getElementById('log-form')
    const amountEl = document.getElementById('log-amount')
    const dateEl = document.getElementById('log-date')

    addLogBtn?.addEventListener('click', () => this.openCreateLog())
    closeBtn?.addEventListener('click', () => this.closeLogDrawer())
    cancelBtn?.addEventListener('click', () => {
      storageManager.tempDraft.clearDraft(LOG_DRAFT_KEY)
      this.closeLogDrawer()
    })

    const persistLogDraft = () => {
      if (this.editingLogId !== null) return
      storageManager.tempDraft.setDraft(
        LOG_DRAFT_KEY,
        {
          investment_id: document.getElementById('log-investment')?.value || '',
          amount: document.getElementById('log-amount')?.value || '',
          status: this.logStatus,
          for_month: document.getElementById('log-for-month')?.value || '',
          logged_date: document.getElementById('log-date')?.value || '',
          logged_time: document.getElementById('log-time')?.value || '',
          notes: document.getElementById('log-notes')?.value || ''
        },
        DRAFT_TTL_MS
      )
    }

    this.attachCommaFormatter(amountEl, persistLogDraft)
    this.bindDatepicker(dateEl, 'drawer-log')
    this.bindDatepicker(document.getElementById('log-for-month'), 'drawer-log', {
      format: 'yyyy-mm',
      pickLevel: 1,
      allowTyping: true
    })
    this.bindLogInvestmentDropdown(persistLogDraft)

    ;['log-investment', 'log-for-month', 'log-date', 'log-time', 'log-notes'].forEach((id) => {
      const el = document.getElementById(id)
      el?.addEventListener('input', persistLogDraft)
      el?.addEventListener('change', persistLogDraft)
    })

    document.querySelectorAll('[data-log-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setLogStatus(btn.getAttribute('data-log-status'))
        persistLogDraft()
      })
    })

    form?.addEventListener('submit', async (e) => {
      e.preventDefault()
      await this.saveLog()
    })
  }

  bindLogInvestmentDropdown(onSelectCallback = null) {
    const btn = document.getElementById('log-investment-btn')
    const menu = document.getElementById('log-investment-menu')
    const search = document.getElementById('log-investment-search')
    const listEl = document.getElementById('log-investment-list')

    btn?.addEventListener('click', (e) => {
      e.stopPropagation()
      const isHidden = menu?.classList.contains('hidden')
      if (isHidden) {
        menu?.classList.remove('hidden')
        btn.setAttribute('aria-expanded', 'true')
        this.renderLogInvestmentItems('')
        if (search) {
          search.value = ''
          setTimeout(() => search.focus(), 30)
        }
      } else {
        menu?.classList.add('hidden')
        btn.setAttribute('aria-expanded', 'false')
      }
    })

    search?.addEventListener('input', (e) => {
      this.renderLogInvestmentItems(e.target.value)
    })

    listEl?.addEventListener('click', (e) => {
      const itemBtn = e.target.closest('[data-log-inv-id]')
      if (!itemBtn) return
      const id = itemBtn.getAttribute('data-log-inv-id')
      this.selectLogInvestment(id)
      menu?.classList.add('hidden')
      btn?.setAttribute('aria-expanded', 'false')
      if (onSelectCallback) onSelectCallback()
    })

    document.addEventListener('click', (e) => {
      if (!menu || menu.classList.contains('hidden')) return
      if (!menu.contains(e.target) && !btn?.contains(e.target)) {
        menu.classList.add('hidden')
        btn?.setAttribute('aria-expanded', 'false')
      }
    })
  }

  renderLogInvestmentItems(filter = '') {
    const listEl = document.getElementById('log-investment-list')
    const hiddenInput = document.getElementById('log-investment')
    if (!listEl) return

    const list = this.parent?.investments || []
    const q = filter.trim().toLowerCase()
    const currentVal = String(hiddenInput?.value ?? '')

    if (list.length === 0) {
      listEl.innerHTML = '<li class="px-3 py-2 text-center text-slate-400">No investments yet — add one first</li>'
      return
    }

    let html = ''
    let count = 0
    for (let i = 0; i < list.length; i++) {
      const inv = list[i]
      if (q && !`${inv.name} ${inv.category} ${inv.ref_code}`.toLowerCase().includes(q)) continue
      count++
      const cap = formatMoney(Number(inv.capital || 0) * Number(inv.quantity || 1))
      const active = String(inv.id) === currentVal
      html += `
        <li>
          <button id="log-inv-opt-${inv.id}" type="button" data-log-inv-id="${inv.id}"
            class="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left transition cursor-pointer ${
              active
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 font-bold'
                : 'hover:bg-slate-100 dark:hover:bg-slate-700/60 text-slate-800 dark:text-slate-200 font-medium'
            }">
            <span class="truncate">${inv.name}</span>
            <span class="font-money text-[11px] font-bold text-slate-400 shrink-0">${cap}</span>
          </button>
        </li>
      `
    }

    listEl.innerHTML = count > 0
      ? html
      : '<li class="px-3 py-2 text-center text-slate-400">No matching investment found</li>'
  }

  selectLogInvestment(selectedId) {
    const hiddenInput = document.getElementById('log-investment')
    const labelEl = document.getElementById('log-investment-label')
    const amountEl = document.getElementById('log-amount')
    const list = this.parent?.investments || []
    const match = list.find((inv) => String(inv.id) === String(selectedId))

    if (match) {
      const cap = formatMoney(Number(match.capital || 0) * Number(match.quantity || 1))
      if (hiddenInput) hiddenInput.value = String(match.id)
      if (labelEl) labelEl.textContent = `${match.name} (${cap})`
      if (amountEl) {
        const sug = Number(match.suggested_payment || 0)
        amountEl.placeholder = sug > 0
          ? `Suggested: ${sug.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
          : 'INPUT AMOUNT'
      }
    } else {
      if (hiddenInput) hiddenInput.value = ''
      if (labelEl) labelEl.textContent = 'Select investment...'
      if (amountEl) amountEl.placeholder = 'INPUT AMOUNT'
    }
  }

  setLogStatus(status) {
    this.logStatus = ['collected', 'remitted', 'deduction'].includes(status) ? status : 'collected'
    const btns = {
      collected: document.getElementById('log-status-collected'),
      remitted: document.getElementById('log-status-remitted'),
      deduction: document.getElementById('log-status-deduction')
    }

    const activeStyles = {
      collected: ['bg-emerald-600', 'text-white', 'border-emerald-600', 'shadow-sm'],
      remitted: ['bg-amber-400', 'text-amber-950', 'border-amber-400', 'shadow-sm'],
      deduction: ['bg-rose-600', 'text-white', 'border-rose-600', 'shadow-sm']
    }
    const inactiveClasses = ['bg-white', 'dark:bg-slate-800', 'text-slate-600', 'dark:text-slate-300', 'border-slate-300', 'dark:border-slate-700']
    const allActiveClasses = [...activeStyles.collected, ...activeStyles.remitted, ...activeStyles.deduction]

    Object.entries(btns).forEach(([key, el]) => {
      if (!el) return
      el.classList.remove(...allActiveClasses, ...inactiveClasses)
      if (key === this.logStatus) {
        el.classList.add(...activeStyles[key])
      } else {
        el.classList.add(...inactiveClasses)
      }
    })
  }

  populateInvestmentSelect(selectedId = '') {
    const list = this.parent?.investments || []
    if (list.length === 0) {
      this.selectLogInvestment('')
      this.renderLogInvestmentItems('')
      return
    }
    const targetId = (selectedId !== null && selectedId !== undefined && selectedId !== '')
      ? selectedId
      : list[0].id
    this.selectLogInvestment(targetId)
    this.renderLogInvestmentItems('')
  }

  openCreateLog(presetInvestmentId = '', presetForMonth = '') {
    const list = this.parent?.investments || []
    if (list.length === 0) {
      this.parent?.animations?.toast?.show('Please add an investment first before logging a payment.', 'warning')
      this.openCreateInvestment()
      return
    }

    this.editingLogId = null
    document.getElementById('log-drawer-title').textContent = 'Log Monthly Payment'
    document.getElementById('log-drawer-sub').textContent = 'Updates Gross & Profit automatically'
    document.getElementById('log-save-btn').textContent = 'Save Log'

    const draft = storageManager.tempDraft.getDraft(LOG_DRAFT_KEY)
    const hasPreset = presetInvestmentId !== '' && presetInvestmentId !== null && presetInvestmentId !== undefined
    this.populateInvestmentSelect(hasPreset ? presetInvestmentId : (draft?.investment_id || list[0].id))
    document.getElementById('log-amount').value = draft?.amount || ''
    document.getElementById('log-for-month').value = presetForMonth || draft?.for_month || new Date().toISOString().slice(0, 7)
    document.getElementById('log-date').value = draft?.logged_date || new Date().toISOString().slice(0, 10)
    document.getElementById('log-time').value = draft?.logged_time || ''
    document.getElementById('log-notes').value = draft?.notes || ''
    this.setLogStatus(draft?.status || 'collected')

    const drawer = document.getElementById('drawer-log')
    drawer?.classList.remove('translate-y-full', 'sm:translate-x-full')
    drawer?.classList.add('translate-y-0', 'sm:translate-x-0')
    this.lockBodyScroll()
  }

  openEditLog(log) {
    if (!log) return
    this.editingLogId = log.id
    document.getElementById('log-drawer-title').textContent = 'Edit Payment Log'
    document.getElementById('log-drawer-sub').textContent = log.personal_investments?.name || 'Update monthly collection'
    document.getElementById('log-save-btn').textContent = 'Update Log'

    this.populateInvestmentSelect(log.investment_id)
    document.getElementById('log-amount').value = Number(log.amount || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })
    document.getElementById('log-for-month').value = log.for_month || new Date().toISOString().slice(0, 7)
    document.getElementById('log-date').value = log.logged_date || new Date().toISOString().slice(0, 10)
    document.getElementById('log-time').value = log.logged_time ? String(log.logged_time).slice(0, 5) : ''
    document.getElementById('log-notes').value = log.notes || ''
    this.setLogStatus(log.status || 'collected')

    const drawer = document.getElementById('drawer-log')
    drawer?.classList.remove('translate-y-full', 'sm:translate-x-full')
    drawer?.classList.add('translate-y-0', 'sm:translate-x-0')
    this.lockBodyScroll()
  }

  closeLogDrawer() {
    const drawer = document.getElementById('drawer-log')
    drawer?.classList.remove('translate-y-0', 'sm:translate-x-0')
    drawer?.classList.add('translate-y-full', 'sm:translate-x-full')
    this.unlockBodyScroll()
  }

  async saveLog() {
    const username = storageManager.session.getUsername()
    const investmentId = document.getElementById('log-investment')?.value
    const amount = parseFormattedNumber(document.getElementById('log-amount')?.value)
    const forMonth = document.getElementById('log-for-month')?.value || new Date().toISOString().slice(0, 7)
    const loggedDate = document.getElementById('log-date')?.value || new Date().toISOString().slice(0, 10)
    const loggedTime = document.getElementById('log-time')?.value || ''
    const notes = document.getElementById('log-notes')?.value.trim() || ''

    if (investmentId === '' || investmentId === null || investmentId === undefined) {
      this.parent?.animations?.toast?.show('Please select an investment.', 'warning')
      return
    }
    if (amount <= 0) {
      this.parent?.animations?.shake?.shake('#log-amount')
      this.parent?.animations?.toast?.show('Please enter an amount greater than 0.', 'warning')
      return
    }

    const saveBtn = document.getElementById('log-save-btn')
    const originalText = saveBtn?.textContent || 'Save Log'
    if (saveBtn) {
      saveBtn.disabled = true
      saveBtn.textContent = 'Saving...'
    }

    const isEditing = this.editingLogId !== null && this.editingLogId !== undefined

    try {
      const payload = {
        investment_id: Number(investmentId),
        username,
        amount,
        status: this.logStatus,
        for_month: forMonth,
        logged_date: loggedDate,
        logged_time: loggedTime || null,
        notes
      }

      const res = isEditing
        ? await investmentsApi.updateLog(this.editingLogId, payload)
        : await investmentsApi.createLog(payload)

      if (!res.success) {
        throw new Error(res.error || 'Failed to save payment log')
      }

      if (!isEditing) {
        storageManager.tempDraft.clearDraft(LOG_DRAFT_KEY)
      }
      this.closeLogDrawer()
      await this.parent?.reloadData()
      this.parent?.animations?.toast?.show(
        isEditing ? 'Payment log updated! Gross & Profit recalculated.' : 'Payment logged! Gross & Profit updated.'
      )
    } catch (err) {
      this.parent?.animations?.toast?.show(err.message || 'Could not save payment log.', 'error')
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false
        saveBtn.textContent = originalText
      }
    }
  }

  // ========================================================================
  // DRAWER 3: VIEW DETAILS DRAWER (BOTTOM SHEET ON MOBILE, RIGHT ON DESKTOP)
  // ========================================================================
  bindViewDrawer() {
    const closeBtn = document.getElementById('close-view')
    closeBtn?.addEventListener('click', () => this.closeViewDrawer())
  }

  openViewInvestment(item, investmentLogs = []) {
    const drawer = document.getElementById('drawer-view')
    const body = document.getElementById('view-body')
    if (!drawer || !body || !item) return

    document.getElementById('view-title').textContent = item.name
    document.getElementById('view-meta').textContent = `${item.ref_code || 'INV'} • ${item.category}`

    const profitClass = item.profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
    let logsHtml = ''
    if (investmentLogs.length === 0) {
      logsHtml = '<p class="text-xs text-slate-400 italic py-2">No monthly logs recorded for this investment yet.</p>'
    } else {
      for (let i = 0; i < Math.min(investmentLogs.length, 10); i++) {
        const l = investmentLogs[i]
        let badge = 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
        if (l.status === 'remitted') {
          badge = 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
        } else if (l.status === 'deduction') {
          badge = 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
        }
        logsHtml += `
          <div class="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800 text-xs">
            <div>
              <span class="font-bold text-slate-800 dark:text-slate-200">${formatMonthLabel(l.for_month)}</span>
              <span class="block text-[10px] text-slate-400 font-mono">${l.logged_date}${l.logged_time ? ` ${String(l.logged_time).slice(0, 5)}` : ''}</span>
            </div>
            <div class="flex items-center gap-2">
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${badge}">${l.status}</span>
              <span class="font-money font-extrabold ${l.status === 'deduction' ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}">${l.status === 'deduction' ? '-' : ''}${formatMoney(l.amount)}</span>
            </div>
          </div>
        `
      }
    }

    body.innerHTML = `
      <div class="space-y-3 text-sm">
        <div class="grid grid-cols-2 gap-2.5">
          <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
            <span class="block text-[10px] font-bold uppercase text-slate-400">Total Capital</span>
            <span class="font-money font-black text-base text-slate-900 dark:text-white">${formatMoney(item.total_capital)}</span>
            <span class="block text-[10px] text-slate-400">${formatMoney(item.capital)} × ${item.quantity}</span>
          </div>
          <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
            <span class="block text-[10px] font-bold uppercase text-slate-400">Net Gross</span>
            <span class="font-money font-black text-base text-blue-600 dark:text-blue-400">${formatMoney(item.gross)}</span>
            <span class="block text-[10px] text-slate-400">${item.logCount} log(s)</span>
          </div>
        </div>

        <div class="grid grid-cols-3 gap-2 text-xs">
          <div class="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60">
            <span class="block text-[9px] font-bold uppercase text-emerald-700 dark:text-emerald-300">Collected</span>
            <span class="font-money font-extrabold text-emerald-700 dark:text-emerald-300">${formatMoney(item.collectedTotal || 0)}</span>
          </div>
          <div class="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
            <span class="block text-[9px] font-bold uppercase text-amber-700 dark:text-amber-300">Remitted</span>
            <span class="font-money font-extrabold text-amber-700 dark:text-amber-300">${formatMoney(item.remittedTotal || 0)}</span>
          </div>
          <div class="p-2.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60">
            <span class="block text-[9px] font-bold uppercase text-rose-700 dark:text-rose-300">Deductions</span>
            <span class="font-money font-extrabold text-rose-700 dark:text-rose-300">${formatMoney(item.deductionTotal || 0)}</span>
          </div>
        </div>

        <div class="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
          <div>
            <span class="block text-[10px] font-bold uppercase text-slate-400">Net Profit / Recovery</span>
            <span class="font-money font-black text-xl ${profitClass}">${formatMoney(item.profit)}</span>
          </div>
          <span class="px-2.5 py-1 rounded-full text-xs font-extrabold ${item.profit >= 0 ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'}">
            ${item.roiPct.toFixed(1)}% ROI
          </span>
        </div>

        <div class="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800 text-xs">
          <span class="text-slate-400 font-medium">Start Month / Year</span>
          <span class="font-bold text-indigo-600 dark:text-indigo-400">${formatMonthLabel(item.for_month)}</span>
        </div>

        ${item.notes ? `<div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-700 dark:text-slate-300">${item.notes}</div>` : ''}

        <div class="pt-2">
          <div class="flex items-center justify-between mb-2">
            <span class="text-xs font-bold uppercase tracking-wider text-slate-400">Recent Payment Logs</span>
            <button id="view-quick-log-btn" type="button" class="px-2.5 py-1 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition cursor-pointer">
              + Log Payment
            </button>
          </div>
          <div class="max-h-56 overflow-y-auto scrollbar-subtle">${logsHtml}</div>
        </div>
      </div>
    `

    document.getElementById('view-quick-log-btn')?.addEventListener('click', () => {
      this.closeViewDrawer()
      this.openCreateLog(item.id)
    })

    drawer.classList.remove('translate-y-full', 'sm:translate-x-full')
    drawer.classList.add('translate-y-0', 'sm:translate-x-0')
    this.lockBodyScroll()
  }

  openViewLog(log) {
    const drawer = document.getElementById('drawer-view')
    const body = document.getElementById('view-body')
    if (!drawer || !body || !log) return

    const invName = log.personal_investments?.name || 'Investment'
    document.getElementById('view-title').textContent = formatMoney(log.amount)
    document.getElementById('view-meta').textContent = `${invName} • ${formatMonthLabel(log.for_month)}`

    let badge = 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
    if (log.status === 'remitted') {
      badge = 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
    } else if (log.status === 'deduction') {
      badge = 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
    }

    body.innerHTML = `
      <div class="space-y-3 text-sm">
        <div class="flex items-center justify-between py-2.5 border-b border-slate-100 dark:border-slate-800">
          <span class="text-slate-400 text-xs">Investment</span>
          <span class="font-bold text-slate-900 dark:text-white">${invName}</span>
        </div>
        <div class="flex items-center justify-between py-2.5 border-b border-slate-100 dark:border-slate-800">
          <span class="text-slate-400 text-xs">Status</span>
          <span class="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase ${badge}">${log.status}</span>
        </div>
        <div class="flex items-center justify-between py-2.5 border-b border-slate-100 dark:border-slate-800">
          <span class="text-slate-400 text-xs">For the Month</span>
          <span class="font-bold text-indigo-600 dark:text-indigo-400">${formatMonthLabel(log.for_month)}</span>
        </div>
        <div class="flex items-center justify-between py-2.5 border-b border-slate-100 dark:border-slate-800">
          <span class="text-slate-400 text-xs">Date & Time</span>
          <span class="font-mono text-xs text-slate-800 dark:text-slate-200">${log.logged_date}${log.logged_time ? ` • ${String(log.logged_time).slice(0, 5)}` : ''}</span>
        </div>
        <div class="pt-1">
          <span class="block text-xs font-semibold text-slate-400 mb-1.5">Notes</span>
          <div class="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200">
            ${log.notes || 'No notes recorded.'}
          </div>
        </div>
      </div>
    `

    drawer.classList.remove('translate-y-full', 'sm:translate-x-full')
    drawer.classList.add('translate-y-0', 'sm:translate-x-0')
    this.lockBodyScroll()
  }

  closeViewDrawer() {
    const drawer = document.getElementById('drawer-view')
    if (!drawer) return
    drawer.classList.remove('translate-y-0', 'sm:translate-x-0')
    drawer.classList.add('translate-y-full', 'sm:translate-x-full')
    this.unlockBodyScroll()
  }
}
