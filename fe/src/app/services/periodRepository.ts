import { appEnvironment } from '../config/environment'
import { periodMockRepository } from './periodMockRepository'
import { periodRealRepository } from './periodRealRepository'

/*
 * Sumber daftar periode yang pernah aktif.
 *
 * Mode mock: dari data simulasi (setoran + pengaturan).
 * Mode real: dari endpoint backend `/admin/periods` yang membaca data riil
 * (tagihan, meter, setoran) + periode tagihan aktif di pengaturan.
 */
export const periodRepository = appEnvironment.useMockApi ? periodMockRepository : periodRealRepository

export async function listPeriods(): Promise<string[]> {
  return periodRepository.listPeriods()
}