import { apiRequest } from './apiClient'

/** Daftar periode dari backend: data riil (tagihan/meter/setoran) + periode aktif. */
export const periodRealRepository = {
  async listPeriods(): Promise<string[]> {
    const response = await apiRequest<{ data: string[] }>('/admin/periods')
    return Array.isArray(response.data) ? response.data : []
  },
}