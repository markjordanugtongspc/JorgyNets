import ApexCharts from 'apexcharts'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function formatPeso(val) {
  const num = Number(val || 0)
  const prefix = num < 0 ? '-₱' : '₱'
  return `${prefix}${Math.abs(num).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`
}

/**
 * Flowbite + ApexCharts analytics controller for Personal Investments.
 * Renders:
 * 1) 12-Month Gross Collections vs Collected/Remitted Trend
 * 2) Per-Investment Capital vs Gross Comparison
 */
export class InvestmentsChartsController {
  constructor(parent) {
    this.parent = parent
    this.monthlyChart = null
    this.breakdownChart = null
    this.lastInvestments = []
    this.lastLogs = []
    this.lastYear = new Date().getFullYear()
  }

  init() {
    this.renderMonthlyChart()
    this.renderBreakdownChart()
  }

  isDarkMode() {
    return document.documentElement.classList.contains('dark')
  }

  renderMonthlyChart() {
    const container = document.getElementById('pi-monthly-chart')
    if (!container) return

    const dark = this.isDarkMode()
    const options = {
      series: [
        { name: 'Collected (₱)', data: Array(12).fill(0) },
        { name: 'Remitted (₱)', data: Array(12).fill(0) },
        { name: 'Deduction (₱)', data: Array(12).fill(0) }
      ],
      chart: {
        height: window.innerWidth < 640 ? 260 : 300,
        type: 'area',
        fontFamily: 'Poppins, Averta, sans-serif',
        toolbar: { show: false }
      },
      colors: ['#10b981', '#f59e0b', '#f43f5e'],
      fill: {
        type: 'gradient',
        gradient: {
          shadeIntensity: 1,
          opacityFrom: 0.42,
          opacityTo: 0.04,
          stops: [0, 90, 100]
        }
      },
      dataLabels: { enabled: false },
      stroke: {
        curve: 'smooth',
        width: [3, 2.5, 2],
        dashArray: [0, 4, 2]
      },
      xaxis: {
        categories: MONTHS,
        labels: {
          style: { colors: '#94a3b8', fontSize: '11px', fontWeight: 600 }
        },
        axisBorder: { show: false },
        axisTicks: { show: false }
      },
      yaxis: {
        min: 0,
        tickAmount: 4,
        labels: {
          formatter: (val) => (val >= 1000 ? `₱${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k` : `₱${Math.round(val)}`),
          style: { colors: '#94a3b8', fontSize: '11px', fontWeight: 500 }
        }
      },
      grid: {
        borderColor: dark ? '#1e293b' : '#e2e8f0',
        strokeDashArray: 3,
        yaxis: { lines: { show: true } },
        xaxis: { lines: { show: false } }
      },
      markers: {
        size: [3, 3, 3],
        colors: ['#10b981', '#f59e0b', '#f43f5e'],
        strokeColors: dark ? '#0f172a' : '#ffffff',
        strokeWidth: 2,
        hover: { size: 6 }
      },
      legend: {
        show: true,
        position: 'top',
        horizontalAlign: 'right',
        fontSize: '11px',
        fontWeight: 600,
        labels: { colors: dark ? '#cbd5e1' : '#475569' }
      },
      tooltip: {
        custom: ({ series, dataPointIndex, w }) => {
          const month = w.globals.categoryLabels[dataPointIndex] || MONTHS[dataPointIndex]
          const collected = series[0]?.[dataPointIndex] || 0
          const remitted = series[1]?.[dataPointIndex] || 0
          const deduction = series[2]?.[dataPointIndex] || 0
          const total = collected + remitted - deduction

          return `
            <div class="bg-slate-900 border border-slate-700/80 rounded-xl p-3 shadow-2xl min-w-[210px] text-xs font-poppins">
              <div class="flex items-center justify-between pb-1.5 mb-2 border-b border-slate-700/60">
                <span class="font-extrabold text-white font-averta">${month} ${this.lastYear}</span>
                <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-950 text-blue-300 border border-blue-500/40">Net Gross</span>
              </div>
              <div class="space-y-1.5">
                <div class="flex items-center justify-between gap-3">
                  <span class="text-emerald-400">Collected:</span>
                  <span class="font-bold text-white font-money">${formatPeso(collected)}</span>
                </div>
                <div class="flex items-center justify-between gap-3">
                  <span class="text-amber-400">Remitted:</span>
                  <span class="font-bold text-white font-money">${formatPeso(remitted)}</span>
                </div>
                <div class="flex items-center justify-between gap-3">
                  <span class="text-rose-400">Deduction:</span>
                  <span class="font-bold text-rose-400 font-money">-${formatPeso(deduction)}</span>
                </div>
                <div class="pt-1.5 border-t border-slate-800 flex items-center justify-between gap-3">
                  <span class="text-slate-400 font-bold uppercase text-[10px]">Month Net:</span>
                  <span class="font-black text-emerald-400 font-money">${formatPeso(total)}</span>
                </div>
              </div>
            </div>
          `
        }
      }
    }

    this.monthlyChart = new ApexCharts(container, options)
    this.monthlyChart.render()
  }

  renderBreakdownChart() {
    const container = document.getElementById('pi-breakdown-chart')
    if (!container) return

    const dark = this.isDarkMode()
    const options = {
      series: [
        { name: 'Total Capital (₱)', data: [] },
        { name: 'Gross Return (₱)', data: [] }
      ],
      chart: {
        type: 'bar',
        height: window.innerWidth < 640 ? 260 : 300,
        fontFamily: 'Poppins, Averta, sans-serif',
        toolbar: { show: false }
      },
      plotOptions: {
        bar: {
          horizontal: true,
          borderRadius: 4,
          barHeight: '72%'
        }
      },
      colors: ['#6366f1', '#10b981'],
      dataLabels: { enabled: false },
      xaxis: {
        categories: [],
        labels: {
          formatter: (val) => (val >= 1000 ? `₱${(val / 1000).toFixed(0)}k` : `₱${Math.round(val)}`),
          style: { colors: dark ? '#cbd5e1' : '#475569', fontSize: '11px', fontWeight: 600 }
        }
      },
      yaxis: {
        labels: {
          style: { colors: dark ? '#e2e8f0' : '#1e293b', fontSize: '12px', fontWeight: 700 },
          maxWidth: 145
        }
      },
      grid: {
        borderColor: dark ? '#1e293b' : '#e2e8f0',
        strokeDashArray: 3
      },
      legend: {
        show: true,
        position: 'top',
        horizontalAlign: 'right',
        fontSize: '11px',
        fontWeight: 600,
        labels: { colors: dark ? '#cbd5e1' : '#475569' }
      },
      noData: {
        text: 'Add investments & logs to compare Capital vs Gross',
        style: { color: '#94a3b8', fontSize: '12px', fontFamily: 'Poppins, sans-serif' }
      },
      tooltip: {
        custom: ({ series, dataPointIndex, w }) => {
          const label = w.globals.labels[dataPointIndex] || 'Investment'
          const capital = series[0]?.[dataPointIndex] || 0
          const gross = series[1]?.[dataPointIndex] || 0
          const profit = gross - capital

          return `
            <div class="bg-slate-900 border border-slate-700/80 rounded-xl p-3 shadow-2xl min-w-[210px] text-xs font-poppins">
              <div class="pb-1.5 mb-2 border-b border-slate-700/60 font-extrabold text-white font-averta truncate max-w-[200px]">
                ${label}
              </div>
              <div class="space-y-1.5">
                <div class="flex items-center justify-between gap-3">
                  <span class="text-indigo-300">Capital:</span>
                  <span class="font-bold text-white font-money">${formatPeso(capital)}</span>
                </div>
                <div class="flex items-center justify-between gap-3">
                  <span class="text-emerald-400">Gross:</span>
                  <span class="font-bold text-white font-money">${formatPeso(gross)}</span>
                </div>
                <div class="pt-1.5 border-t border-slate-800 flex items-center justify-between gap-3">
                  <span class="text-slate-400 font-bold uppercase text-[10px]">Net Profit:</span>
                  <span class="font-black ${profit >= 0 ? 'text-emerald-400' : 'text-rose-400'} font-money">${formatPeso(profit)}</span>
                </div>
              </div>
            </div>
          `
        }
      }
    }

    this.breakdownChart = new ApexCharts(container, options)
    this.breakdownChart.render()
  }

  update(investmentsWithTotals = [], logs = [], year = new Date().getFullYear()) {
    this.lastInvestments = investmentsWithTotals
    this.lastLogs = logs
    this.lastYear = Number(year) || new Date().getFullYear()

    const collected = Array(12).fill(0)
    const remitted = Array(12).fill(0)
    const deduction = Array(12).fill(0)

    for (let i = 0; i < logs.length; i++) {
      const log = logs[i]
      const ym = log.for_month || (log.logged_date ? log.logged_date.slice(0, 7) : '')
      if (!/^\d{4}-\d{2}/.test(ym)) continue
      const [y, m] = ym.split('-').map(Number)
      if (y !== this.lastYear || m < 1 || m > 12) continue

      const amt = Number(log.amount || 0)
      if (log.status === 'remitted') {
        remitted[m - 1] += amt
      } else if (log.status === 'deduction') {
        deduction[m - 1] += amt
      } else {
        collected[m - 1] += amt
      }
    }

    if (this.monthlyChart) {
      this.monthlyChart.updateSeries([
        { name: 'Collected (₱)', data: collected.map((v) => Math.round(v * 100) / 100) },
        { name: 'Remitted (₱)', data: remitted.map((v) => Math.round(v * 100) / 100) },
        { name: 'Deduction (₱)', data: deduction.map((v) => Math.round(v * 100) / 100) }
      ])
    }

    // Show all investments (sorted by highest activity/capital), scaled dynamically for smooth scrolling
    const allItems = [...investmentsWithTotals]
      .sort((a, b) => (b.gross + b.total_capital) - (a.gross + a.total_capital))

    const categories = []
    const capData = []
    const grossData = []

    for (let i = 0; i < allItems.length; i++) {
      const item = allItems[i]
      categories.push(item.name.length > 22 ? `${item.name.slice(0, 20)}…` : item.name)
      capData.push(Math.round(Number(item.total_capital || 0) * 100) / 100)
      grossData.push(Math.round(Number(item.gross || 0) * 100) / 100)
    }

    const dynamicHeight = Math.max(260, allItems.length * 34)

    if (this.breakdownChart) {
      this.breakdownChart.updateOptions({
        chart: { height: dynamicHeight },
        xaxis: { categories }
      })
      this.breakdownChart.updateSeries([
        { name: 'Total Capital (₱)', data: capData },
        { name: 'Gross Return (₱)', data: grossData }
      ])
    }
  }

  refreshTheme() {
    const dark = this.isDarkMode()
    const gridColor = dark ? '#1e293b' : '#e2e8f0'
    const legendColor = dark ? '#cbd5e1' : '#475569'

    if (this.monthlyChart) {
      this.monthlyChart.updateOptions({
        grid: { borderColor: gridColor },
        legend: { labels: { colors: legendColor } }
      })
    }

    if (this.breakdownChart) {
      this.breakdownChart.updateOptions({
        grid: { borderColor: gridColor },
        legend: { labels: { colors: legendColor } },
        yaxis: { labels: { style: { colors: dark ? '#cbd5e1' : '#334155', fontSize: '11px', fontWeight: 600 } } }
      })
    }
  }
}
