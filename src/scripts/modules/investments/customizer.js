import { storageManager } from '../../../api/index.js'
import { themeController } from '../theme.js'

const PRESETS = {
  'default-light': {
    mode: 'light',
    preset: 'default-light',
    cardBg: '',
    tableHeadBg: '',
    tableBodyBg: '',
    buttonBg: '',
    fontFamily: 'poppins'
  },
  'emerald-ledger': {
    mode: 'custom',
    preset: 'emerald-ledger',
    cardBg: '#047857',
    tableHeadBg: '#065f46',
    tableBodyBg: '#f0fdf4',
    buttonBg: '#059669',
    fontFamily: 'poppins'
  },
  'royal-indigo': {
    mode: 'custom',
    preset: 'royal-indigo',
    cardBg: '#4338ca',
    tableHeadBg: '#312e81',
    tableBodyBg: '#eef2ff',
    buttonBg: '#4f46e5',
    fontFamily: 'averta'
  },
  'amber-gold': {
    mode: 'custom',
    preset: 'amber-gold',
    cardBg: '#b45309',
    tableHeadBg: '#92400e',
    tableBodyBg: '#fffbeb',
    buttonBg: '#d97706',
    fontFamily: 'poppins'
  }
}

const FONT_STACKS = {
  poppins: 'var(--font-poppins)',
  averta: 'var(--font-averta)',
  money: 'var(--font-money)',
  system: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
}

/**
 * Manages client-only cookie theme & color preferences for Personal Investments.
 * Defaults to Light Mode and never mutates other users' views.
 */
export class ThemeCustomizerController {
  constructor(parent) {
    this.parent = parent
    this.prefs = storageManager.investmentPrefs.getPrefs()
  }

  init() {
    this.apply(this.prefs, false)
    this.bindEvents()
  }

  bindEvents() {
    const openBtn = document.getElementById('customize-theme-btn')
    const closeBtn = document.getElementById('close-customizer')
    const doneBtn = document.getElementById('cust-done-btn')
    const resetBtn = document.getElementById('cust-reset-btn')

    openBtn?.addEventListener('click', () => this.openDrawer())
    closeBtn?.addEventListener('click', () => this.closeDrawer())
    doneBtn?.addEventListener('click', () => this.closeDrawer())

    document.querySelectorAll('[data-pi-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-pi-mode')
        if (mode === 'light') {
          this.update({ mode: 'light' })
        } else if (mode === 'dark') {
          this.update({ mode: 'dark' })
        } else {
          this.update({ mode: 'custom' })
        }
      })
    })

    document.querySelectorAll('[data-pi-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-pi-preset')
        const preset = PRESETS[key]
        if (preset) {
          this.update(preset)
          this.parent?.animations?.toast?.show(`Applied "${btn.textContent.trim()}" theme!`)
        }
      })
    })

    const bindColorInput = (id, key) => {
      const el = document.getElementById(id)
      if (!el) return
      el.addEventListener('input', (e) => {
        this.update({ mode: 'custom', preset: 'custom', [key]: e.target.value })
      })
    }

    bindColorInput('cust-card-bg', 'cardBg')
    bindColorInput('cust-thead-bg', 'tableHeadBg')
    bindColorInput('cust-tbody-bg', 'tableBodyBg')
    bindColorInput('cust-button-bg', 'buttonBg')

    document.querySelectorAll('[data-pi-clear]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-pi-clear')
        this.update({ [key]: '' })
      })
    })

    const fontSelect = document.getElementById('cust-font-select')
    fontSelect?.addEventListener('change', (e) => {
      this.update({ fontFamily: e.target.value })
    })

    resetBtn?.addEventListener('click', () => {
      const defaults = storageManager.investmentPrefs.resetPrefs()
      this.prefs = defaults
      this.apply(defaults, true)
      this.parent?.animations?.toast?.show('Restored default Light Mode theme!')
    })
  }

  openDrawer() {
    const drawer = document.getElementById('drawer-customizer')
    if (!drawer) return
    drawer.classList.remove('translate-x-full')
    drawer.classList.add('translate-x-0')
    this.parent?.drawer?.lockBodyScroll?.()
    this.syncControls()
  }

  closeDrawer() {
    const drawer = document.getElementById('drawer-customizer')
    if (!drawer) return
    drawer.classList.remove('translate-x-0')
    drawer.classList.add('translate-x-full')
    this.parent?.drawer?.unlockBodyScroll?.()
  }

  update(partial) {
    this.prefs = storageManager.investmentPrefs.savePrefs(partial)
    this.apply(this.prefs, true)
  }

  apply(prefs, refreshCharts = false) {
    const rootScope = document.getElementById('investments-root')
    const targetDark = prefs.mode === 'dark' ? 'dark' : 'light'
    themeController.apply(targetDark)

    if (rootScope) {
      rootScope.style.setProperty('--pi-font-family', FONT_STACKS[prefs.fontFamily] || FONT_STACKS.poppins)

      const toggleVar = (varName, className, value) => {
        if (value) {
          rootScope.style.setProperty(varName, value)
          rootScope.classList.add(className)
        } else {
          rootScope.style.removeProperty(varName)
          rootScope.classList.remove(className)
        }
      }

      toggleVar('--pi-card-bg', 'has-custom-cards', prefs.cardBg)
      toggleVar('--pi-thead-bg', 'has-custom-thead', prefs.tableHeadBg)
      toggleVar('--pi-tbody-bg', 'has-custom-tbody', prefs.tableBodyBg)
      toggleVar('--pi-btn-bg', 'has-custom-btn', prefs.buttonBg)
    }

    this.syncControls()

    if (refreshCharts && this.parent?.charts) {
      this.parent.charts.refreshTheme()
    }
  }

  syncControls() {
    const prefs = this.prefs
    document.querySelectorAll('[data-pi-mode]').forEach((btn) => {
      const m = btn.getAttribute('data-pi-mode')
      if (m === prefs.mode) {
        btn.className = 'px-3 py-2.5 text-xs font-bold rounded-xl border border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-500 transition cursor-pointer text-center'
      } else {
        btn.className = 'px-3 py-2.5 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition cursor-pointer text-center'
      }
    })

    const setVal = (id, val, fallback) => {
      const el = document.getElementById(id)
      if (el) el.value = val || fallback
    }

    setVal('cust-card-bg', prefs.cardBg, '#059669')
    setVal('cust-thead-bg', prefs.tableHeadBg, '#2563eb')
    setVal('cust-tbody-bg', prefs.tableBodyBg, '#f8fafc')
    setVal('cust-button-bg', prefs.buttonBg, '#2563eb')

    const fontSelect = document.getElementById('cust-font-select')
    if (fontSelect) fontSelect.value = prefs.fontFamily || 'poppins'
  }
}
