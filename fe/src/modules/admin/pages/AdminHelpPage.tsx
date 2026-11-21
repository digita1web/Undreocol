import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'

export function AdminHelpPage() {
  const adminGuides = [
    ['Inicio', ['Revise los indicadores principales y la actividad reciente.', 'Revise lo recaudado en el mes y las facturas por pagar.', 'Use el botón de caja para ver los movimientos.'], 'Los indicadores cambian cuando se registran o verifican movimientos.'],
    ['Suscriptores', ['Busque por código, nombre o zona.', 'Use Agregar/Editar para actualizar datos y zona.', 'Abra Detalle para ver lecturas e historial de facturas.'], 'Elimine solo registros mal digitados: cada suscriptor tiene lecturas, recibos y pagos asociados.'],
    ['Lectores', ['Agregue un lector para crear su cuenta de campo.', 'Elija sector, zona y manzana disponibles.', 'Use Detalle/Editar para cambiar sus zonas.'], 'Las zonas en gris ya están asignadas a otro lector.'],
    ['Imprimir recibos', ['Elija lector y periodo.', 'Marque los recibos sin imprimir.', 'Revise la vista previa e imprima (3 recibos por hoja).'], 'Si corrige una lectura, el recibo debe imprimirse de nuevo.'],
    ['Registrar pagos', ['Busque al suscriptor por código, nombre o dirección.', 'Pulse Registrar pago, elija el medio (Nequi, Daviplata o transferencia) y escriba el número de comprobante.', 'Use la fecha en que se recibió el dinero: de ella depende el recargo por mora.'], 'Si se equivocó, anule el pago indicando el motivo: la factura vuelve a quedar pendiente y el comprobante se puede volver a usar.'],
    ['Caja y gastos', ['Registre ingresos o traslade dinero entre cajas.', 'Registre los gastos con su soporte.', 'Registre en caja para que cambien el saldo y el resumen.'], 'Los soportes solo los ve la administración; nunca salen en el sitio público.'],
    ['Informe mensual', ['Elija el periodo.', 'Revise ingresos, gastos y saldo.', 'Descargue en PDF/Word o imprima el informe.'], 'Verifique que todos los movimientos estén registrados antes del informe final.'],
  ]

  return (
    <>
      <PageHeader subtitle="Guía interna para la administración y los lectores." title="Ayuda" />
      <section className="help-hero panel">
        <div>
          <span className="stat-icon"><Icon name="help" /></span>
          <h2>Guía de uso</h2>
          <p>Consulte esta guía cuando necesite ayuda con alguna función del sistema.</p>
        </div>
        <div className="developer-card">
          <small>UndreoCol</small>
          <strong>Creador: Mateo Castro</strong>
          <span>Software libre (licencia MIT)</span>
        </div>
      </section>
      <section className="help-guide-list">
        {adminGuides.map(([title, points, note]) => (
          <article className="panel help-guide-card" key={title as string}>
            <span className="stat-icon"><Icon name="receipt" /></span>
            <div>
              <h3>{title as string}</h3>
              <ol>
                {(points as string[]).map((point) => <li key={point}>{point}</li>)}
              </ol>
              <p className="help-note"><strong>Nota:</strong> {note as string}</p>
            </div>
          </article>
        ))}
      </section>
    </>
  )
}