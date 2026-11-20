
export type PublicServiceCard = {
  desc: string
  icon: string
  title: string
}

export type PublicMember = {
  description: string
  id: string
  image?: string
  name: string
  role: string
}

export type PublicProfileContent = {
  address: string
  contactLabel: string
  contactWhatsapp: string
  description: string
  established: string
  name: string
  officeHoursDays: string
  officeHoursTime: string
  title: string
}

export type PublicMapSettings = {
  title: string
  description: string
  mapNote: string
  coverage: string
  contactLabel: string
  contactWhatsapp: string
  image: string
  status: 'Sistem Normal' | 'Perlu Perhatian'
  guideTitle: string
  guideDescription: string
  guideSteps: string[]
}

export type PublicComplaint = {
  id: string
  name: string
  phone: string
  area: string
  category: string
  description: string
  status: 'Baru' | 'Diproses' | 'Selesai'
  createdAt: string
}

// Default public content for a fresh installation. It is deliberately
// generic: no real map, people or phone numbers. Each aqueduct fills in its
// own data from the admin panel (Perfil público / Mapa de la red).
export const defaultPublicMapSettings: PublicMapSettings = {
  title: 'Red de agua y guía de conexión',
  description:
    'El mapa de la red lo publica la administración; la guía de conexión se muestra aquí para que cualquier persona la entienda.',
  mapNote: 'La administración actualiza el mapa según el estado de la red.',
  coverage: 'Zonas por definir',
  contactLabel: 'Contacte a la administración para solicitar una conexión nueva',
  contactWhatsapp: '',
  image: '',
  status: 'Sistem Normal',
  guideTitle: 'Guía para conectarse al servicio',
  guideDescription:
    'Pasos para solicitar una conexión nueva al acueducto.',
  guideSteps: [
    'Escriba por WhatsApp a la administración con su nombre y la dirección de la vivienda.',
    'Un lector revisa si la vivienda está cerca de la red de tubería.',
    'La administración programa la visita técnica o la instalación del medidor.',
    'Espere la confirmación para la conexión.',
  ],
}

export const defaultPublicProfile: PublicProfileContent = {
  address: 'Dirección por definir',
  contactLabel: 'WhatsApp de contacto',
  contactWhatsapp: '',
  description:
    'Acueducto comunitario administrado por sus usuarios: distribuye el agua a los hogares, registra lecturas y pagos y mantiene la red.',
  established: '',
  name: 'Acueducto comunitario',
  officeHoursDays: 'Lunes a viernes',
  officeHoursTime: '08:00 - 16:00',
  title: 'Administrado por la comunidad, abierto a la comunidad.',
}

export const defaultPublicServiceCards: PublicServiceCard[] = [
  {
    desc: 'Mapa de la red, suscriptores y pagos conectados para que todos vean el estado del servicio.',
    icon: 'drop',
    title: 'Servicio transparente',
  },
  {
    desc: 'Resumen sencillo de ingresos y gastos.',
    icon: 'money',
    title: 'Caja bajo control',
  },
  {
    desc: 'Lectores y administración trabajan con los mismos registros.',
    icon: 'shield',
    title: 'Operación ordenada',
  },
]

// No fictitious people: the board is added from the admin panel.
export const defaultPublicMembers: PublicMember[] = []

export const publicFaq = [
  {
    category: 'Pagos',
    items: [
      {
        question: '¿Cómo pago la factura del agua?',
        answer: 'En la oficina del acueducto, por Nequi, Daviplata o transferencia bancaria. Lleve su recibo; el lector no recibe dinero.',
      },
      {
        question: '¿Hasta qué día puedo pagar sin recargo?',
        answer: 'La fecha límite aparece en el recibo. Después de esa fecha se cobra el recargo por mora.',
      },
    ],
  },
  {
    category: 'Reclamos',
    items: [
      {
        question: '¿Cómo reporto una fuga?',
        answer: 'Escriba por WhatsApp a la administración con la dirección exacta y, si puede, una foto.',
      },
    ],
  },
]

export const publicProfile = defaultPublicProfile
export const publicServiceCards = defaultPublicServiceCards
