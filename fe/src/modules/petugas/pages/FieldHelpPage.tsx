import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'

const guideCards = [
  {
    icon: 'chart',
    title: 'Lectura de medidor',
    points: ['Abra el menú Lectura de medidor.', 'Busque al suscriptor por nombre o código.', 'Escriba el número que marca el medidor.', 'Pulse Guardar y generar factura; la fecha queda registrada sola.'],
    note: 'La lectura no puede ser menor que la del periodo anterior.',
  },
  {
    icon: 'receipt',
    title: 'Pagos',
    points: ['El lector no recibe dinero.', 'Los suscriptores pagan en la oficina del acueducto por Nequi, Daviplata o transferencia bancaria.', 'Si un suscriptor pregunta, indíquele que lleve el recibo a la oficina.'],
    note: 'Su trabajo en campo es registrar las lecturas del medidor.',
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
          <span>Software libre (licencia MIT)</span>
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
