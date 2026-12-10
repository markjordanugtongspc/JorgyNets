// START: FloatingActionMenuController - Subchild managing the bottom-right vertical floating action menu
export class FloatingActionMenuController {
  constructor(parent) {
    this.parent = parent
    this.isOpen = false
    this.containerId = 'pi-fab-container'
  }

  // START: FloatingActionMenuController.init - Mounts floating menu DOM, binds toggle & action listeners
  init() {
    this.mount()
    this.bindEvents()
    if (window.initFlowbite) {
      window.initFlowbite()
    }
  }
  // END: FloatingActionMenuController.init

  // START: FloatingActionMenuController.mount - Renders bottom-right FAB with vertical rounded action items & tooltips
  mount() {
    if (document.getElementById(this.containerId)) return

    const items = [
      {
        id: 'fab-theme-btn',
        label: 'Theme',
        tooltip: 'Customize theme & colors',
        colorClass: 'bg-indigo-600 text-white hover:bg-indigo-700',
        icon: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01" />`,
        onClick: () => this.parent?.customizer?.openDrawer?.()
      },
      {
        id: 'fab-charts-btn',
        label: 'Charts',
        tooltip: 'Show or hide analytics charts',
        colorClass: 'bg-violet-600 text-white hover:bg-violet-700',
        icon: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />`,
        onClick: () => {
          const chartsSection = document.getElementById('pi-charts-section')
          chartsSection?.classList.toggle('hidden')
          if (chartsSection && !chartsSection.classList.contains('hidden')) {
            this.parent?.charts?.update(this.parent.table.computedInvestments, this.parent.logs, this.parent.table.getNumericYear())
          }
        }
      },
      {
        id: 'fab-cards-btn',
        label: 'Cards',
        tooltip: 'Toggle summary KPI cards',
        colorClass: 'bg-blue-600 text-white hover:bg-blue-700',
        icon: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zm10 0a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zm10 0a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />`,
        onClick: () => {
          document.getElementById('summary-cards')?.classList.toggle('hidden')
          document.getElementById('kpi-deck-indicators')?.classList.toggle('hidden')
        }
      },
      {
        id: 'fab-export-btn',
        label: 'Export',
        tooltip: 'Export current view to CSV',
        colorClass: 'bg-sky-600 text-white hover:bg-sky-700',
        icon: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />`,
        onClick: () => this.parent?.table?.exportCsv?.(false)
      },
      {
        id: 'fab-print-btn',
        label: 'Print',
        tooltip: 'Print current investments report',
        colorClass: 'bg-amber-500 text-amber-950 hover:bg-amber-400',
        icon: `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4H7v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />`,
        onClick: () => window.print()
      }
    ]

    this.items = items

    const wrapper = document.createElement('div')
    wrapper.id = this.containerId
    wrapper.className = 'hidden sm:flex fixed bottom-6 right-6 z-40 flex-col items-center gap-2.5 select-none print:hidden'

    const itemsHtml = items
      .map(
        (item) => `
          <div class="flex flex-col items-center gap-1">
            <button id="${item.id}" type="button" data-tooltip-target="tt-${item.id}" data-tooltip-placement="left"
              class="w-11 h-11 rounded-full shadow-lg flex items-center justify-center transition-transform duration-150 hover:scale-105 active:scale-95 cursor-pointer ${item.colorClass}">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                ${item.icon}
              </svg>
              <span class="sr-only">${item.label}</span>
            </button>
            <span class="px-1.5 py-0.5 rounded-md text-[10px] font-bold leading-none bg-white/95 dark:bg-slate-900/95 text-slate-800 dark:text-slate-100 shadow-xs border border-slate-200/80 dark:border-slate-700/80">
              ${item.label}
            </span>
            <div id="tt-${item.id}" role="tooltip"
              class="absolute z-50 invisible inline-block px-2.5 py-1 text-xs font-medium text-white bg-slate-900 rounded-lg shadow-xl opacity-0 tooltip dark:bg-slate-800 border border-slate-700 pointer-events-none whitespace-nowrap">
              ${item.tooltip}
              <div class="tooltip-arrow" data-popper-arrow></div>
            </div>
          </div>
        `
      )
      .join('')

    wrapper.innerHTML = `
      <!-- Vertical Straight Action Stack -->
      <div id="pi-fab-items" class="hidden flex flex-col items-center gap-2.5 transition-all duration-200 opacity-0 translate-y-3">
        ${itemsHtml}
      </div>

      <!-- Main Floating Menu Toggle Button -->
      <button id="pi-fab-toggle" type="button" data-tooltip-target="tt-pi-fab-toggle" data-tooltip-placement="left" aria-expanded="false"
        class="w-13 h-13 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white shadow-xl shadow-emerald-600/35 flex items-center justify-center transition-all duration-200 cursor-pointer">
        <svg id="pi-fab-icon-menu" class="w-6 h-6 transition-transform duration-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M4 6h16M4 12h16M4 18h16" />
        </svg>
        <svg id="pi-fab-icon-close" class="hidden w-6 h-6 transition-transform duration-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M6 18L18 6M6 6l12 12" />
        </svg>
        <span class="sr-only">Quick Actions Menu</span>
      </button>

      <div id="tt-pi-fab-toggle" role="tooltip"
        class="absolute z-50 invisible inline-block px-2.5 py-1 text-xs font-medium text-white bg-slate-900 rounded-lg shadow-xl opacity-0 tooltip dark:bg-slate-800 border border-slate-700 pointer-events-none whitespace-nowrap">
        Quick Actions Menu
        <div class="tooltip-arrow" data-popper-arrow></div>
      </div>
    `

    document.body.appendChild(wrapper)
  }
  // END: FloatingActionMenuController.mount

  // START: FloatingActionMenuController.bindEvents - Binds toggle, action buttons, and outside click dismissal
  bindEvents() {
    const toggleBtn = document.getElementById('pi-fab-toggle')
    const container = document.getElementById(this.containerId)

    toggleBtn?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.toggle()
    })

    if (Array.isArray(this.items)) {
      for (let i = 0; i < this.items.length; i++) {
        const item = this.items[i]
        document.getElementById(item.id)?.addEventListener('click', (e) => {
          e.stopPropagation()
          item.onClick()
          this.close()
        })
      }
    }

    document.addEventListener('click', (e) => {
      if (!this.isOpen) return
      if (container && !container.contains(e.target)) {
        this.close()
      }
    })

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (this.isOpen) this.close()
        this.closeMobileMenu()
      }
    })

    // Mobile-only Quick Actions Menu toggle & grid buttons
    const mobToggle = document.getElementById('mobile-actions-toggle')
    const mobPanel = document.getElementById('mobile-actions-panel')
    const mobChevron = document.getElementById('mobile-actions-chevron')

    mobToggle?.addEventListener('click', () => {
      const isHidden = mobPanel?.classList.contains('hidden')
      if (isHidden) {
        mobPanel?.classList.remove('hidden')
        mobToggle.setAttribute('aria-expanded', 'true')
        mobToggle.classList.add('opacity-80')
        mobChevron?.classList.add('rotate-180')
      } else {
        this.closeMobileMenu()
      }
    })

    const mobBindings = [
      { id: 'mob-theme-btn', action: this.items?.[0]?.onClick },
      { id: 'mob-charts-btn', action: this.items?.[1]?.onClick },
      { id: 'mob-cards-btn', action: this.items?.[2]?.onClick },
      { id: 'mob-export-btn', action: this.items?.[3]?.onClick },
      { id: 'mob-print-btn', action: this.items?.[4]?.onClick }
    ]

    for (let i = 0; i < mobBindings.length; i++) {
      const b = mobBindings[i]
      document.getElementById(b.id)?.addEventListener('click', () => {
        b.action?.()
        this.closeMobileMenu()
      })
    }

    // Auto-hide mobile menu when switching tabs or leaving page
    document.querySelectorAll('[data-pi-tab]').forEach((tab) => {
      tab.addEventListener('click', () => this.closeMobileMenu())
    })
    window.addEventListener('pagehide', () => this.closeMobileMenu())
  }
  // END: FloatingActionMenuController.bindEvents

  // START: FloatingActionMenuController.closeMobileMenu - Collapses mobile quick actions grid
  closeMobileMenu() {
    const mobToggle = document.getElementById('mobile-actions-toggle')
    const mobPanel = document.getElementById('mobile-actions-panel')
    const mobChevron = document.getElementById('mobile-actions-chevron')
    mobPanel?.classList.add('hidden')
    mobToggle?.setAttribute('aria-expanded', 'false')
    mobToggle?.classList.remove('opacity-80')
    mobChevron?.classList.remove('rotate-180')
  }
  // END: FloatingActionMenuController.closeMobileMenu

  // START: FloatingActionMenuController.toggle - Toggles vertical menu open/closed
  toggle() {
    if (this.isOpen) {
      this.close()
    } else {
      this.open()
    }
  }
  // END: FloatingActionMenuController.toggle

  // START: FloatingActionMenuController.open - Expands vertical stack and lowers main FAB opacity
  open() {
    this.isOpen = true
    const stack = document.getElementById('pi-fab-items')
    const toggleBtn = document.getElementById('pi-fab-toggle')
    const menuIcon = document.getElementById('pi-fab-icon-menu')
    const closeIcon = document.getElementById('pi-fab-icon-close')

    if (stack) {
      stack.classList.remove('hidden')
      requestAnimationFrame(() => {
        stack.classList.remove('opacity-0', 'translate-y-3')
        stack.classList.add('opacity-100', 'translate-y-0')
      })
    }

    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', 'true')
      toggleBtn.classList.add('opacity-55', 'hover:opacity-90')
    }
    menuIcon?.classList.add('hidden')
    closeIcon?.classList.remove('hidden')
  }
  // END: FloatingActionMenuController.open

  // START: FloatingActionMenuController.close - Collapses vertical stack and restores solid filled FAB
  close() {
    this.isOpen = false
    const stack = document.getElementById('pi-fab-items')
    const toggleBtn = document.getElementById('pi-fab-toggle')
    const menuIcon = document.getElementById('pi-fab-icon-menu')
    const closeIcon = document.getElementById('pi-fab-icon-close')

    if (stack) {
      stack.classList.remove('opacity-100', 'translate-y-0')
      stack.classList.add('opacity-0', 'translate-y-3')
      setTimeout(() => {
        if (!this.isOpen) {
          stack.classList.add('hidden')
        }
      }, 180)
    }

    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', 'false')
      toggleBtn.classList.remove('opacity-55', 'hover:opacity-90')
    }
    closeIcon?.classList.add('hidden')
    menuIcon?.classList.remove('hidden')
  }
  // END: FloatingActionMenuController.close
}
// END: FloatingActionMenuController
