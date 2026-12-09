package co.undreocol.lector;

import android.content.Context;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.security.cert.X509Certificate;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Puente de Capacitor hacia {@link ConfianzaNucleo} (la lógica de confianza, probada en la JVM).
 *
 * Al emparejar, el QR trae la huella SHA-256 del certificado raíz del PC. Se baja de https://IP/ca.crt,
 * se comprueba que su huella sea EXACTAMENTE la del QR y solo entonces se guarda en el almacenamiento
 * privado de la app, que desde ese momento es la única confianza de su HTTPS nativo.
 */
@CapacitorPlugin(name = "Confianza")
public class ConfianzaPlugin extends Plugin {

    private static final ExecutorService HILO = Executors.newSingleThreadExecutor();

    /** Instala la confianza guardada (se llama al abrir la app, antes de que la web haga su primera petición). */
    static void instalar(Context contexto) {
        ConfianzaNucleo.instalar(contexto.getFilesDir());
    }

    @Override
    public void load() {
        instalar(getContext());
    }

    @PluginMethod
    public void emparejar(PluginCall call) {
        final String url = call.getString("url");
        final String huella = call.getString("huella");
        if (url == null || huella == null) {
            call.reject("Faltan datos del código.");
            return;
        }
        HILO.execute(() -> {
            final X509Certificate ca;
            try {
                ca = ConfianzaNucleo.descargar(url);
            } catch (Exception e) {
                call.reject("No se pudo llegar al PC de la oficina. Revise que el celular esté en el Wi‑Fi de la oficina y que el PC esté encendido.");
                return;
            }
            try {
                ConfianzaNucleo.verificar(ca, huella);
                ConfianzaNucleo.guardar(getContext().getFilesDir(), ca);
                ConfianzaNucleo.instalar(getContext().getFilesDir());
                JSObject respuesta = new JSObject();
                respuesta.put("huella", ConfianzaNucleo.huella(ca));
                call.resolve(respuesta);
            } catch (SecurityException e) {
                call.reject(e.getMessage());
            } catch (Exception e) {
                call.reject("No se pudo guardar el certificado de seguridad. Intente de nuevo.");
            }
        });
    }

    @PluginMethod
    public void olvidar(PluginCall call) {
        ConfianzaNucleo.olvidar(getContext().getFilesDir());
        call.resolve();
    }
}
