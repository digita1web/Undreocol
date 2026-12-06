import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'

const guideCards = [
  {
    icon: 'chart',
    title: 'Lectura de medidor',
    points: ['Abra el menú Lectura y busque al suscriptor por nombre o código.', 'Tome la foto del medidor: sin foto no se puede guardar.', 'La app sugiere el número que ve en la foto. Revíselo y corríjalo si hace falta.', 'Pulse Guardar y generar factura; la fecha queda registrada sola.'],
    note: 'La lectura no puede ser menor que la del periodo anterior.',
  },
  {
    icon: 'search',
    title: 'Escanear medidor',
    points: ['Abra Escanear y acerque el celular al medidor: el círculo se pone rojo, amarillo o verde y le dice qué corregir. En verde la foto se toma sola (lo puede apagar).', 'Escriba la serie impresa debajo de la fecha (ej.: 26 012680) y pulse Buscar suscriptor.', 'Si ya está registrado, se abre su lectura. Si no: elíjalo de la lista («Es de un suscriptor que ya existe») o registre uno nuevo.', 'Suscriptor nuevo: nombre completo, cédula, celular WhatsApp, manzana, lote, autorización con firma y, si puede, la primera lectura.'],
    note: 'Si la manzana no está en su ruta, escríbala, toque «+ Crear» y ponga el barrio: queda en su zona y la oficina la ve al sincronizar. Si la serie se parece a otra ya registrada, la app pregunta. Sin señal también funciona.',
  },
  {
    icon: 'upload',
    title: 'Trabajar sin señal',
    points: ['Antes de salir, abra la app con señal (por ejemplo, con el Wi‑Fi de la oficina) para descargar su ruta.', 'Sin señal, las lecturas, autorizaciones y envíos quedan guardados en el celular.', 'Al volver la señal se envían solos. En Sincronización ve lo que falta por enviar.'],
    note: 'No desinstale la app ni borre los datos del navegador mientras haya algo por enviar.',
  },
  {
    icon: 'whatsapp',
    title: 'Enviar el recibo por WhatsApp o correo',
    points: ['En Suscriptores, abra al suscriptor y pulse Pedir autorización y guardar contacto.', 'Lea el texto en voz alta. El suscriptor firma con el dedo o autoriza de palabra delante de un testigo.', 'Con la lectura del mes registrada, pulse Enviar por WhatsApp o Enviar por correo.', 'Se abre WhatsApp o el correo con el recibo escrito: solo toque Enviar.'],
    note: 'Sin autorización no se guarda el celular ni se envía nada. Si la lectura aún no se envió a la oficina, el recibo avisa que el valor se calculó en campo.',
  },
  {
    icon: 'receipt',
    title: 'Pagos',
    points: ['El lector no recibe dinero.', 'Los suscriptores pagan en la oficina del acueducto por Nequi, Daviplata o transferencia bancaria.', 'Si un suscriptor pregunta, indíquele que lleve el recibo a la oficina.'],
    note: 'Su trabajo en campo es registrar las lecturas del medidor y, si el suscriptor quiere, enviarle el recibo.',
  },
]

export function FieldHelpPage() {
  return (
    <>
      <PageHeader
        subtitle="Guía rápida para el lector en campo."
        title="Ayuda"
      />
      <section className="help-hero panel">
        <div>
          <span className="stat-icon"><Icon name="help" /></span>
          <h2>¿Necesita ayuda en campo?</h2>
          <p>Anote qué pantalla falló, el suscriptor y el último paso que hizo, y avise a la administración.</p>
        </div>
        <div className="developer-card">
          <small>UndreoCol</small>
          <strong>Creador: Mateo Castro</strong>
          <span>Software propietario, de uso por suscripción</span>
        </div>
      </section>
      <section className="help-card-grid">
        {guideCards.map((card) => (
          <article className="panel help-card" key={card.title}>
            <span className="stat-icon"><Icon name={card.icon} /></span>
            <h3>{card.title}</h3>
            <ol>{card.points.map((point) => <li key={point}>{point}</li>)}</ol>
            <p className="help-note"><strong>Nota:</strong> {card.note}</p>
          </article>
        ))}
      </section>
    </>
  )
}
