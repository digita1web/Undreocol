import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'

export function AdminHelpPage() {
  const adminGuides = [
    ['Inicio', ['Revise los indicadores principales y la actividad reciente.', 'Revise lo recaudado en el mes y las facturas por pagar.', 'Use el botón de caja para ver los movimientos.'], 'Los indicadores cambian cuando se registran o verifican movimientos.'],
    ['Suscriptores', ['Busque por código, nombre, zona, cédula o serie del medidor.', 'Use Agregar/Editar para actualizar datos y zona. La cédula es obligatoria para suscriptores nuevos; también puede guardar lote, serie y fecha de fabricación del medidor.', 'Para guardar el celular WhatsApp marque que el suscriptor lo autorizó.', 'Abra Detalle para ver lecturas e historial de facturas.'], 'Los lectores también registran suscriptores desde el celular (Escanear medidor). La cédula nunca sale en la página pública ni en el recibo.'],
    ['Lectores', ['Agregue un lector para crear su cuenta de campo.', 'Elija sector, zona y manzana disponibles.', 'Use Detalle/Editar para cambiar sus zonas.'], 'Las zonas en gris ya están asignadas a otro lector.'],
    ['Conectar un celular', ['Abra Registros → Conectar un celular.', 'El lector escanea el código QR con el celular conectado al Wi‑Fi de la oficina.', 'Siga los pasos para instalar el certificado y la app.'], 'El celular debe estar en la misma red Wi‑Fi que este PC.'],
    ['Imprimir recibos', ['Elija lector y periodo.', 'Marque los recibos sin imprimir.', 'Revise la vista previa e imprima (1, 2 o 4 recibos por hoja, según Ajustes → Formato del recibo).'], 'Un recibo ya impreso se puede imprimir otra vez las veces que necesite: márquelo y sale igual a la primera vez. Si corrige una lectura, el recibo debe imprimirse de nuevo.'],
    ['Conflictos de lecturas', ['Abra Facturación → Conflictos de lecturas.', 'Compare la lectura guardada con la que llegó del celular y mire la foto del medidor.', 'Pulse Usar la del celular o Conservar registrada.'],'El sistema nunca reemplaza solo una lectura: si dos llegan para el mismo mes, decide la administración.'],
    ['Registrar pagos', ['Busque al suscriptor por código, nombre o dirección.', 'Pulse Registrar pago, elija el medio (Nequi, Daviplata o transferencia) y escriba el número de comprobante.', 'Use la fecha en que se recibió el dinero: de ella depende el recargo por mora.'], 'Si se equivocó, anule el pago indicando el motivo: la factura vuelve a quedar pendiente y el comprobante se puede volver a usar.'],
    ['Caja y gastos', ['Registre ingresos o traslade dinero entre cajas.', 'Registre los gastos con su soporte.', 'Registre en caja para que cambien el saldo y el resumen.'], 'Los soportes solo los ve la administración; nunca salen en el sitio público.'],
    ['Informe mensual', ['Elija el periodo.', 'Revise ingresos, gastos y saldo.', 'Descargue en PDF/Word o imprima el informe.'], 'Verifique que todos los movimientos estén registrados antes del informe final.'],
    ['Recibos por WhatsApp o correo', ['Los envía el lector desde su celular, solo a suscriptores que autorizaron sus datos (con firma o de palabra con testigo).', 'Cada envío queda registrado con la fecha, el lector y el canal.'], 'Si un suscriptor pide que ya no le escriban, la autorización se retira y se borran su celular y su correo.'],
    ['Licencia y actualizaciones', ['En Ajustes → Licencia vea hasta cuándo está vigente y active el PC con el correo y la contraseña del acueducto.', 'En Ajustes → Actualizaciones vea si hay una versión nueva y pulse Actualizar ahora.'], 'Antes de actualizar, el sistema hace una copia de seguridad. Sus datos no se borran.'],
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
          <span>Software propietario, de uso por suscripción</span>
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