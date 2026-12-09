package co.undreocol.lector;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Antes de crear el puente: el plugin instala la confianza en el certificado de la oficina.
        ConfianzaPlugin.instalar(this);
        registerPlugin(ConfianzaPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
