import { supabase } from '../supabase.js'

export class InvestmentsApiController {
  async getSettings(username) {
    try {
      if (!username) return { success: false, data: null }
      const { data, error } = await supabase
        .from('personal_investment_settings')
        .select('*')
        .eq('username', username)
        .maybeSingle()

      if (error) throw error
      return {
        success: true,
        data: data || {
          username,
          overall_capital_pool: 0,
          default_year: new Date().getFullYear()
        }
      }
    } catch (err) {
      return { success: false, data: null, error: err.message }
    }
  }

  async upsertSettings(username, { overall_capital_pool, default_year }) {
    try {
      if (!username) return { success: false, error: 'Missing username' }
      const payload = {
        username,
        overall_capital_pool: Number(overall_capital_pool || 0),
        default_year: Number(default_year || new Date().getFullYear())
      }

      const { data, error } = await supabase
        .from('personal_investment_settings')
        .upsert(payload, { onConflict: 'username' })
        .select('*')
        .single()

      if (error) throw error
      return { success: true, data }
    } catch (err) {
      return { success: false, error: err.message }
    }
  }

  async getInvestments(username) {
    try {
      if (!username) return { success: false, data: [] }
      const { data, error } = await supabase
        .from('personal_investments')
        .select('*')
        .eq('username', username)
        .order('id', { ascending: true })

      if (error) throw error
      return { success: true, data: data || [] }
    } catch (err) {
      return { success: false, data: [], error: err.message }
    }
  }

  async getLogs(username, investmentId = null) {
    try {
      if (!username) return { success: false, data: [] }
      let query = supabase
        .from('personal_investment_logs')
        .select('*, personal_investments(id, name, category, ref_code)')
        .eq('username', username)
        .order('logged_date', { ascending: false })
        .order('id', { ascending: false })

      if (investmentId !== null && investmentId !== undefined && investmentId !== '') {
        query = query.eq('investment_id', Number(investmentId))
      }

      const { data, error } = await query
      if (error) throw error
      return { success: true, data: data || [] }
    } catch (err) {
      return { success: false, data: [], error: err.message }
    }
  }

  async getNextRefCode(username) {
    const { data, error } = await supabase
      .from('personal_investments')
      .select('ref_code')
      .eq('username', username)

    if (error || !Array.isArray(data)) {
      return `INV-${Date.now().toString().slice(-4)}`
    }

    const maxNum = data.reduce((max, row) => {
      const match = String(row?.ref_code || '').match(/(\d+)$/)
      const num = match ? parseInt(match[1], 10) : 0
      return Number.isFinite(num) && num > max ? num : max
    }, 0)

    return `INV-${(maxNum + 1).toString().padStart(3, '0')}`
  }

  async getNextId(tableName) {
    try {
      const { data, error } = await supabase
        .from(tableName)
        .select('id')
        .order('id', { ascending: false })
        .limit(1)

      if (error || !Array.isArray(data) || data.length === 0) {
        return 0
      }
      return Number(data[0].id) + 1
    } catch {
      return null
    }
  }

  async createInvestment(payload) {
    try {
      const username = payload.username
      let refCode = payload.ref_code || await this.getNextRefCode(username)
      let nextId = await this.getNextId('personal_investments')

      const baseRecord = {
        username,
        name: String(payload.name || '').trim(),
        category: String(payload.category || 'Personal').trim() || 'Personal',
        capital: Number(payload.capital || 0),
        quantity: Math.max(1, parseInt(payload.quantity || '1', 10) || 1),
        suggested_payment: payload.suggested_payment !== null && payload.suggested_payment !== undefined && Number(payload.suggested_payment) > 0
          ? Number(payload.suggested_payment)
          : null,
        for_month: payload.for_month || new Date().toISOString().slice(0, 7),
        notes: String(payload.notes || '').trim()
      }

      for (let attempt = 0; attempt < 3; attempt++) {
        const record = {
          ...(nextId !== null ? { id: nextId } : {}),
          ...baseRecord,
          ref_code: refCode
        }
        const { data, error } = await supabase
          .from('personal_investments')
          .insert(record)
          .select('*')
          .single()

        if (!error) {
          return { success: true, data }
        }

        const isConflict = error.code === '23505' || error.status === 409 || /duplicate|conflict|unique/i.test(error.message || '')
        if (isConflict && attempt < 2) {
          refCode = await this.getNextRefCode(username)
          nextId = await this.getNextId('personal_investments')
          continue
        }

        throw error
      }
    } catch (err) {
      return { success: false, error: err.message }
    }
  }

  async updateInvestment(id, updates) {
    try {
      const safeUpdates = {}
      if (updates.name !== undefined) safeUpdates.name = String(updates.name).trim()
      if (updates.category !== undefined) safeUpdates.category = String(updates.category).trim() || 'Personal'
      if (updates.capital !== undefined) safeUpdates.capital = Number(updates.capital || 0)
      if (updates.quantity !== undefined) safeUpdates.quantity = Math.max(1, parseInt(updates.quantity || '1', 10) || 1)
      if (updates.suggested_payment !== undefined) {
        safeUpdates.suggested_payment = updates.suggested_payment !== null && Number(updates.suggested_payment) > 0
          ? Number(updates.suggested_payment)
          : null
      }
      if (updates.for_month !== undefined) safeUpdates.for_month = updates.for_month
      if (updates.notes !== undefined) safeUpdates.notes = String(updates.notes).trim()

      const { data, error } = await supabase
        .from('personal_investments')
        .update(safeUpdates)
        .eq('id', Number(id))
        .select('*')
        .single()

      if (error) throw error
      return { success: true, data }
    } catch (err) {
      return { success: false, error: err.message }
    }
  }

  async deleteInvestment(id) {
    try {
      const { error } = await supabase
        .from('personal_investments')
        .delete()
        .eq('id', Number(id))

      if (error) throw error
      return { success: true }
    } catch (err) {
      return { success: false, error: err.message }
    }
  }

  async createLog(payload) {
    try {
      const allowedStatus = ['collected', 'remitted', 'deduction']
      const status = allowedStatus.includes(payload.status) ? payload.status : 'collected'
      const nextId = await this.getNextId('personal_investment_logs')
      const record = {
        ...(nextId !== null ? { id: nextId } : {}),
        investment_id: Number(payload.investment_id),
        username: payload.username,
        amount: Number(payload.amount || 0),
        status,
        for_month: payload.for_month || new Date().toISOString().slice(0, 7),
        logged_date: payload.logged_date || new Date().toISOString().slice(0, 10),
        logged_time: payload.logged_time ? payload.logged_time : null,
        notes: String(payload.notes || '').trim()
      }

      const { data, error } = await supabase
        .from('personal_investment_logs')
        .insert(record)
        .select('*, personal_investments(id, name, category, ref_code)')
        .single()

      if (error) throw error
      return { success: true, data }
    } catch (err) {
      return { success: false, error: err.message }
    }
  }

  async updateLog(id, updates) {
    try {
      const safeUpdates = {}
      if (updates.investment_id !== undefined) safeUpdates.investment_id = Number(updates.investment_id)
      if (updates.amount !== undefined) safeUpdates.amount = Number(updates.amount || 0)
      if (updates.status !== undefined) {
        const allowedStatus = ['collected', 'remitted', 'deduction']
        safeUpdates.status = allowedStatus.includes(updates.status) ? updates.status : 'collected'
      }
      if (updates.for_month !== undefined) safeUpdates.for_month = updates.for_month
      if (updates.logged_date !== undefined) safeUpdates.logged_date = updates.logged_date
      if (updates.logged_time !== undefined) safeUpdates.logged_time = updates.logged_time ? updates.logged_time : null
      if (updates.notes !== undefined) safeUpdates.notes = String(updates.notes).trim()

      const { data, error } = await supabase
        .from('personal_investment_logs')
        .update(safeUpdates)
        .eq('id', Number(id))
        .select('*, personal_investments(id, name, category, ref_code)')
        .single()

      if (error) throw error
      return { success: true, data }
    } catch (err) {
      return { success: false, error: err.message }
    }
  }

  async deleteLog(id) {
    try {
      const { error } = await supabase
        .from('personal_investment_logs')
        .delete()
        .eq('id', Number(id))

      if (error) throw error
      return { success: true }
    } catch (err) {
      return { success: false, error: err.message }
    }
  }
}

export const investmentsApi = new InvestmentsApiController()
