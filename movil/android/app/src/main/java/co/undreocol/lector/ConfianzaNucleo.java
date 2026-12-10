package co.undreocol.lector;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Locale;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.TrustManagerFactory;
import javax.net.ssl.X509TrustManager;

/**
 * Lógica de confianza del APK, SIN dependencias de Android: así se prueba en la JVM contra un Caddy real
 * (movil/pruebas/probar_confianza.sh). {@link ConfianzaPlugin} solo la conecta con Capacitor.
 */
final class ConfianzaNucleo {

    static final String ARCHIVO = "ca-oficina.crt";
    private static final int MAX_BYTES = 16 * 1024;
    /**
     * Confianza del SISTEMA, capturada al cargar la clase (antes de fijar nada). {@link #olvidar} la
     * restaura: al pasar a una dirección pública (…undreocol.com) la CA de oficina fijada rechazaría
     * su certificado público.
     */
    private static final SSLSocketFactory DEL_SISTEMA = HttpsURLConnection.getDefaultSSLSocketFactory();

    private ConfianzaNucleo() { }

    /** Baja el certificado raíz de https://host/ca.crt. Sin validar el canal: el contenido se valida por su huella. */
    static X509Certificate descargar(String base) throws Exception {
        URL destino = new URL(base);
        if (!"https".equals(destino.getProtocol()) || !esLocal(destino.getHost())) {
            throw new IOException("Dirección no permitida");
        }
        // nosemgrep: java.lang.security.audit.weak-ssl-context.weak-ssl-context -- «TLS» negocia lo más alto que el sistema permite; el servidor (Caddy) exige TLS 1.2 como mínimo. Revisado en la auditoría 2026-12-10.
        SSLContext sinValidar = SSLContext.getInstance("TLS");
        // Confianza total SOLO para bajar el certificado PÚBLICO (/ca.crt) de una dirección local por https, sin redirecciones y con tope de tamaño;
        // su contenido NO se acepta sin pasar por verificar(): huella SHA-256 idéntica a la del QR, que sea una CA y que esté vigente.
        sinValidar.init(null, new TrustManager[] { new ConfiaEnTodo() }, null);
        HttpsURLConnection c = (HttpsURLConnection) new URL(destino.getProtocol(), destino.getHost(), destino.getPort(), "/ca.crt").openConnection();
        c.setSSLSocketFactory(sinValidar.getSocketFactory());
        c.setHostnameVerifier((host, sesion) -> true);
        c.setConnectTimeout(8000);
        c.setReadTimeout(8000);
        c.setInstanceFollowRedirects(false);
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream salida = new ByteArrayOutputStream();
                byte[] buffer = new byte[2048];
                int n;
                while ((n = in.read(buffer)) > 0) {
                    salida.write(buffer, 0, n);
                    if (salida.size() > MAX_BYTES) throw new IOException("Archivo demasiado grande");
                }
                return (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(salida.toByteArray()));
            }
        } finally {
            c.disconnect();
        }
    }

    /** Lanza una excepción con mensaje para el lector si la huella no es EXACTAMENTE la esperada o no es una CA vigente. */
    static void verificar(X509Certificate ca, String huellaEsperada) throws Exception {
        byte[] esperada = hex(huellaEsperada);
        byte[] real = MessageDigest.getInstance("SHA-256").digest(ca.getEncoded());
        if (esperada.length != 32 || !MessageDigest.isEqual(esperada, real)) {
            throw new SecurityException("El certificado del PC no coincide con el del código. No se conectó: pídale al administrador un código nuevo.");
        }
        if (ca.getBasicConstraints() < 0) {
            throw new SecurityException("El certificado no es de una autoridad. No se conectó.");
        }
        ca.checkValidity();
    }

    static String huella(X509Certificate ca) throws Exception {
        return aHex(MessageDigest.getInstance("SHA-256").digest(ca.getEncoded()));
    }

    static void guardar(File carpeta, X509Certificate ca) throws Exception {
        File destino = new File(carpeta, ARCHIVO);
        File temporal = new File(carpeta, ARCHIVO + ".tmp");
        try (FileOutputStream f = new FileOutputStream(temporal)) {
            f.write(ca.getEncoded());
            f.getFD().sync();
        }
        if (!temporal.renameTo(destino)) throw new IOException("No se pudo guardar el certificado");
    }

    /** Borra la CA guardada y devuelve el HTTPS de la app a la confianza del sistema (efecto inmediato). */
    static void olvidar(File carpeta) {
        //noinspection ResultOfMethodCallIgnored
        new File(carpeta, ARCHIVO).delete();
        HttpsURLConnection.setDefaultSSLSocketFactory(DEL_SISTEMA);
    }

    /** true si el HTTPS de la app está fijado a una CA de oficina (no a la del sistema). */
    static boolean fijada() {
        return HttpsURLConnection.getDefaultSSLSocketFactory() != DEL_SISTEMA;
    }

    /** Fábrica SSL que confía ÚNICAMENTE en el certificado guardado, o null si no hay. */
    static SSLSocketFactory fabrica(File carpeta) throws Exception {
        File archivo = new File(carpeta, ARCHIVO);
        if (!archivo.isFile()) return null;
        try (FileInputStream f = new FileInputStream(archivo)) {
            X509Certificate ca = (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(f);
            KeyStore almacen = KeyStore.getInstance(KeyStore.getDefaultType());
            almacen.load(null, null);
            almacen.setCertificateEntry("undreocol", ca);
            TrustManagerFactory tm = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
            tm.init(almacen);
            // nosemgrep: java.lang.security.audit.weak-ssl-context.weak-ssl-context -- la confianza es SOLO la CA fijada por huella; el servidor exige TLS 1.2 o más. Revisado en la auditoría 2026-12-10.
            SSLContext contexto = SSLContext.getInstance("TLS");
            contexto.init(null, tm.getTrustManagers(), null);
            return contexto.getSocketFactory();
        }
    }

    /** Deja como única confianza del HTTPS de la app el certificado guardado (si existe). */
    static void instalar(File carpeta) {
        try {
            SSLSocketFactory fabrica = fabrica(carpeta);
            if (fabrica != null) HttpsURLConnection.setDefaultSSLSocketFactory(fabrica);
        } catch (Exception ignorado) {
            // Sin certificado válido la app no puede hablar con el PC: se pide emparejar de nuevo.
        }
    }

    /** Solo redes locales: IP privada o nombre .local. Nunca internet. */
    static boolean esLocal(String host) {
        if (host == null) return false;
        if (host.toLowerCase(Locale.ROOT).matches("[a-z0-9-]+\\.local")) return true;
        String[] p = host.split("\\.");
        if (p.length != 4) return false;
        try {
            int a = Integer.parseInt(p[0]);
            int b = Integer.parseInt(p[1]);
            int c = Integer.parseInt(p[2]);
            int d = Integer.parseInt(p[3]);
            if (a > 255 || b > 255 || c > 255 || d > 255 || a < 0 || b < 0 || c < 0 || d < 0) return false;
            return a == 10 || (a == 192 && b == 168) || (a == 172 && b >= 16 && b <= 31);
        } catch (NumberFormatException e) {
            return false;
        }
    }

    static byte[] hex(String texto) {
        String limpio = texto.replaceAll("[^0-9A-Fa-f]", "");
        byte[] bytes = new byte[limpio.length() / 2];
        for (int i = 0; i < bytes.length; i++) bytes[i] = (byte) Integer.parseInt(limpio.substring(2 * i, 2 * i + 2), 16);
        return bytes;
    }

    static String aHex(byte[] bytes) {
        StringBuilder s = new StringBuilder();
        for (byte b : bytes) s.append(String.format(Locale.ROOT, "%02X", b));
        return s.toString();
    }

    /** Solo para bajar el certificado público: su integridad se comprueba por la huella. */
    private static final class ConfiaEnTodo implements X509TrustManager {
        // nosemgrep: java.lang.security.audit.crypto.ssl.insecure-trust-manager.insecure-trust-manager -- ver el comentario de la clase: solo baja el certificado público y luego verificar() exige la huella del QR.
        @Override public void checkClientTrusted(X509Certificate[] cadena, String tipo) { }
        // nosemgrep: java.lang.security.audit.crypto.ssl.insecure-trust-manager.insecure-trust-manager -- ídem.
        @Override public void checkServerTrusted(X509Certificate[] cadena, String tipo) { }
        @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
    }
}
