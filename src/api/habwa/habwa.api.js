import { supabase } from '../supabase.js'

export class HabwaApiController {
  async getAll() {
    try {
      const { data, error } = await supabase
        .from('habwa_logs')
        .select('*, users(id, full_name, avatar_url, category, units)')
        .order('harvested_at', { ascending: false })

      if (error) throw error
      return { success: true, data: data || [] }
    } catch {
      return { success: false, data: [] }
    }
  }

  async getByOwner(ownerId) {
    try {
      const { data, error } = await supabase
        .from('habwa_logs')
        .select('*, users(id, full_name, avatar_url, category, units)')
        .eq('owner_id', ownerId)
        .order('harvested_at', { ascending: false })

      if (error) throw error
      return { success: true, data: data || [] }
    } catch {
      return { success: false, data: [] }
    }
  }

  async getNextRefCode() {
    const { data, error } = await supabase
      .from('habwa_logs')
      .select('ref_code')

    if (error || !Array.isArray(data)) {
      return `HBW-${Date.now().toString().slice(-4)}`
    }

    const maxNum = data.reduce((max, row) => {
      const match = String(row?.ref_code || '').match(/(\d+)$/)
      const num = match ? parseInt(match[1], 10) : 0
      return Number.isFinite(num) && num > max ? num : max
    }, 0)

    return `HBW-${(maxNum + 1).toString().padStart(3, '0')}`
  }

  async create(payload) {
    try {
      const baseRecord = {
        owner_id: payload.owner_id,
        description: payload.description || payload.desc || 'Coin Box Habwa Collection',
        category: payload.category || 'Dual Coin Slot',
        amount: Number(payload.amount || 0),
        coins_breakdown: payload.coins_breakdown || payload.coins || '',
        attendant: payload.attendant || 'Admin Leo',
        status: payload.status || 'Audited',
        harvested_at: payload.harvested_at || payload.date || new Date().toISOString(),
        ...(payload.for_month ? { for_month: payload.for_month } : {})
      }

      let refCode = payload.ref_code || await this.getNextRefCode()

      for (let attempt = 0; attempt < 3; attempt++) {
        const record = { ...baseRecord, ref_code: refCode }
        const { data, error } = await supabase
          .from('habwa_logs')
          .insert(record)
          .select('*, users(id, full_name, avatar_url, category, units)')
          .single()

        if (!error) {
          return { success: true, data }
        }

        const isMissingCol = error.code === 'PGRST204' || error.code === '42703' || /for_month/i.test(error.message || '')
        if (isMissingCol && 'for_month' in baseRecord) {
          delete baseRecord.for_month
          continue
        }

        const isConflict = error.code === '23505' || error.status === 409 || /duplicate|conflict|unique/i.test(error.message || '')
        if (isConflict && attempt < 2) {
          refCode = await this.getNextRefCode()
          continue
        }

        throw error
      }
    } catch (err) {
      return { success: false, error: err.message }
    }
  }

  async update(id, updates) {
    try {
      const { data, error } = await supabase
        .from('habwa_logs')
        .update(updates)
        .eq('id', id)
        .select('*, users(id, full_name, avatar_url, category, units)')
        .single()

      if (error) throw error
      return { success: true, data }
    } catch (err) {
      return { success: false, error: err.message }
    }
  }

  async delete(id) {
    try {
      const { error } = await supabase
        .from('habwa_logs')
        .delete()
        .eq('id', id)

      if (error) throw error
      return { success: true }
    } catch (err) {
      return { success: false, error: err.message }
    }
  }
}

export const habwaApi = new HabwaApiController()
