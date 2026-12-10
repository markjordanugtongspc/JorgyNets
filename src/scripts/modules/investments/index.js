import { investmentsApi, storageManager } from '../../../api/index.js'
import { AnimationsManager } from '../animations.js'
import { injectComponent } from '../injector.js'
import { ThemeCustomizerController } from './customizer.js'
import { InvestmentsChartsController } from './charts.js'
import { InvestmentsDrawerController } from './drawer.js'
import { InvestmentsTableController } from './table.js'
import { FloatingActionMenuController } from './fab-menu.js'

// START: PersonalInvestmentsManager - Parent OOP coordinator for Personal Investments Monitoring page
export class PersonalInvestmentsManager {
  constructor() {
    this.animations = new AnimationsManager()
    this.customizer = new ThemeCustomizerController(this)
    this.charts = new InvestmentsChartsController(this)
    this.drawer = new InvestmentsDrawerController(this)
    this.table = new InvestmentsTableController(this)
    this.fabMenu = new FloatingActionMenuController(this)

    this.settings = {
      overall_capital_pool: 0,
      default_year: new Date().getFullYear()
    }
    this.investments = []
    this.logs = []
  }

  // START: PersonalInvestmentsManager.init - Bootstraps customizer, drawers, table, charts, and FAB subchild
  async init() {
    // Inject customizer drawer component
    await injectComponent('#customizer-slot', '/src/components/investments/customizer-drawer.html')

    // Initialize client-side cookie theme customizer (Light Mode default)
    this.customizer.init()

    // Initialize UI controllers
    this.drawer.init()
    this.table.init()
    this.charts.init()
    this.fabMenu.init()

    // Bind header toggles (Summary Cards & Analytics Charts)
    this.bindHeaderToggles()

    // Load live Supabase data
    await this.reloadData()

    // Run skeleton reveal, MoneyCounter, and mobile StackedDeckController
    this.animations.init()
  }
  // END: PersonalInvestmentsManager.init

  // START: PersonalInvestmentsManager.bindHeaderToggles - Binds summary cards and analytics charts visibility toggles
  bindHeaderToggles() {
    const summaryBtn = document.getElementById('summary-toggle')
    const summaryCards = document.getElementById('summary-cards')
    const deckDots = document.getElementById('kpi-deck-indicators')

    summaryBtn?.addEventListener('click', () => {
      summaryCards?.classList.toggle('hidden')
      deckDots?.classList.toggle('hidden')
    })

    const chartsBtn = document.getElementById('charts-toggle')
    const chartsSection = document.getElementById('pi-charts-section')
    chartsBtn?.addEventListener('click', () => {
      chartsSection?.classList.toggle('hidden')
      if (!chartsSection?.classList.contains('hidden')) {
        this.charts.update(this.table.computedInvestments, this.logs, this.table.getNumericYear())
      }
    })
  }
  // END: PersonalInvestmentsManager.bindHeaderToggles

  // START: PersonalInvestmentsManager.reloadData - Fetches settings, investments, and logs from Supabase
  async reloadData() {
    const username = storageManager.session.getUsername()
    if (!username) return

    const [settingsRes, invRes, logsRes] = await Promise.all([
      investmentsApi.getSettings(username),
      investmentsApi.getInvestments(username),
      investmentsApi.getLogs(username)
    ])

    if (settingsRes.success && settingsRes.data) {
      this.settings = settingsRes.data
    }

    if (invRes.success) {
      this.investments = invRes.data || []
    } else if (invRes.error) {
      this.animations?.toast?.show(
        'Database tables not ready yet. Run the SQL migration in Supabase SQL Editor.',
        'warning',
        5000
      )
    }

    if (logsRes.success) {
      this.logs = logsRes.data || []
    }

    this.table.recomputeAndRender()
  }
  // END: PersonalInvestmentsManager.reloadData
}
// END: PersonalInvestmentsManager
