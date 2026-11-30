export type AreaUnit = {
  dusun: 'Sector 1' | 'Sector 3'
  rw: string
  rt: string
  kampung: string
  households: number
}

export const areaUnits: AreaUnit[] = [
  { dusun: 'Sector 1', rw: 'Zona 5', rt: 'Manzana 1', kampung: 'La Esperanza', households: 22 },
  { dusun: 'Sector 1', rw: 'Zona 5', rt: 'Manzana 2', kampung: 'El Prado', households: 21 },
  { dusun: 'Sector 1', rw: 'Zona 5', rt: 'Manzana 3', kampung: 'Los Pinos', households: 21 },
  { dusun: 'Sector 3', rw: 'Zona 6', rt: 'Manzana 1', kampung: 'San Jorge', households: 15 },
  { dusun: 'Sector 3', rw: 'Zona 6', rt: 'Manzana 2', kampung: 'El Mirador', households: 22 },
  { dusun: 'Sector 3', rw: 'Zona 6', rt: 'Manzana 4', kampung: 'Villa Rosa', households: 38 },
  { dusun: 'Sector 3', rw: 'Zona 6', rt: 'Manzana 5', kampung: 'Santa Ana', households: 29 },
]

export function formatArea(unit: AreaUnit) {
  return `${unit.dusun} / ${unit.rw} / ${unit.rt} - ${unit.kampung}`
}

export function countHouseholds(area: string) {
  const unit = areaUnits.find((item) => formatArea(item) === area)
  return unit?.households ?? 0
}

export function findAreaByKampung(kampung: string) {
  return areaUnits.find((unit) => unit.kampung.toLowerCase() === kampung.toLowerCase())
}
