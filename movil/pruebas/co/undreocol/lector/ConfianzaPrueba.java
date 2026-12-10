package co.undreocol.lector;

import java.io.File;
import java.io.FileOutputStream;
import java.net.URL;
import java.nio.file.Files;
import java.security.cert.X509Certificate;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLException;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * Prueba de la lógica de confianza del APK contra DOS Caddy reales (cada uno con su CA interna).
 * Uso: ConfianzaPrueba <IP-privada> <puerto-servidor-A> <puerto-servidor-B>
 * Sale con código 1 si algo falla.
 */
public class ConfianzaPrueba {
    static int fallos = 0, pasos = 0;

    static void ok(boolean condicion, String nombre) {
        pasos++;
        if (condicion) System.out.println("  ✔ " + nombre);
        else { fallos++; System.out.println("  ✘ " + nombre); }
    }

    interface Accion { void correr() throws Exception; }

    /** La acción DEBE fallar con una excepción de la clase dada. */
    static void falla(Class<? extends Throwable> clase, String nombre, Accion a) {
        pasos++;
        try { a.correr(); fallos++; System.out.println("  ✘ " + nombre + " (no falló)"); }
        catch (Throwable t) {
            if (clase.isInstance(t)) System.out.println("  ✔ " + nombre + "  → " + t.getClass().getSimpleName());
            else { fallos++; System.out.println("  ✘ " + nombre + " (falló distinto: " + t + ")"); }
        }
    }

    /** true si la excepción es «no hay red» (no dice nada de los certificados). */
    static boolean sinRed(Throwable t) {
        return t instanceof java.net.SocketTimeoutException || t instanceof java.net.UnknownHostException || t instanceof java.net.ConnectException || t instanceof java.net.NoRouteToHostException;
    }

    /** Como falla(), para sitios de INTERNET: si no hay red, se omite con aviso en vez de fallar. */
    static void fallaInternet(String nombre, Accion a) {
        try { a.correr(); pasos++; fallos++; System.out.println("  ✘ " + nombre + " (no falló)"); }
        catch (Throwable t) {
            if (sinRed(t)) { System.out.println("  · " + nombre + ": omitido, sin salida a internet (" + t.getClass().getSimpleName() + ")"); return; }
            pasos++;
            if (t instanceof SSLException) System.out.println("  ✔ " + nombre + "  → " + t.getClass().getSimpleName());
            else { fallos++; System.out.println("  ✘ " + nombre + " (falló distinto: " + t + ")"); }
        }
    }

    static String get(String url, javax.net.ssl.SSLSocketFactory fabrica) throws Exception {
        HttpsURLConnection c = (HttpsURLConnection) new URL(url).openConnection();
        if (fabrica != null) c.setSSLSocketFactory(fabrica);
        c.setConnectTimeout(5000); c.setReadTimeout(5000);
        try (java.io.InputStream in = c.getInputStream()) { return new String(in.readAllBytes()).trim(); }
        finally { c.disconnect(); }
    }

    /** Certificado hoja que presenta el servidor (conexión sin validar, solo para el caso de prueba). */
    static X509Certificate hoja(String ip, int puerto) throws Exception {
        SSLContext sin = SSLContext.getInstance("TLS");
        sin.init(null, new TrustManager[] { new X509TrustManager() {
            public void checkClientTrusted(X509Certificate[] a, String b) { }
            public void checkServerTrusted(X509Certificate[] a, String b) { }
            public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; } } }, null);
        HttpsURLConnection c = (HttpsURLConnection) new URL("https://" + ip + ":" + puerto + "/").openConnection();
        c.setSSLSocketFactory(sin.getSocketFactory()); c.setHostnameVerifier((h, s) -> true);
        c.connect();
        try { return (X509Certificate) c.getServerCertificates()[0]; } finally { c.disconnect(); }
    }

    public static void main(String[] args) throws Exception {
        String ip = args[0]; int pa = Integer.parseInt(args[1]), pb = Integer.parseInt(args[2]);
        String a = "https://" + ip + ":" + pa, b = "https://" + ip + ":" + pb;
        File carpeta = Files.createTempDirectory("confianza-").toFile();

        System.out.println("1) Descarga y verificación por huella");
        X509Certificate ca = ConfianzaNucleo.descargar(a);
        String huella = ConfianzaNucleo.huella(ca);
        ok(ca.getBasicConstraints() >= 0, "lo descargado es una autoridad certificadora");
        ConfianzaNucleo.verificar(ca, huella);
        ok(true, "huella correcta → se acepta");
        ConfianzaNucleo.verificar(ca, huella.toLowerCase().replaceAll("(..)(?=.)", "$1:"));
        ok(true, "huella en minúsculas y con «:» → se acepta (formato del QR)");
        char c0 = huella.charAt(0); String mala = (c0 == 'A' ? 'B' : 'A') + huella.substring(1);
        falla(SecurityException.class, "huella con UN dígito distinto → se rechaza", () -> ConfianzaNucleo.verificar(ca, mala));
        falla(SecurityException.class, "huella vacía → se rechaza", () -> ConfianzaNucleo.verificar(ca, ""));
        falla(SecurityException.class, "huella corta (31 bytes) → se rechaza", () -> ConfianzaNucleo.verificar(ca, huella.substring(2)));
        falla(SecurityException.class, "huella larga (33 bytes) → se rechaza", () -> ConfianzaNucleo.verificar(ca, huella + "00"));
        X509Certificate otra = ConfianzaNucleo.descargar(b);
        falla(SecurityException.class, "certificado de OTRO servidor con la huella del QR → se rechaza", () -> ConfianzaNucleo.verificar(otra, huella));
        X509Certificate leaf = hoja(ip, pa);
        falla(SecurityException.class, "un certificado que no es autoridad (hoja) aunque su huella coincida → se rechaza",
            () -> ConfianzaNucleo.verificar(leaf, ConfianzaNucleo.huella(leaf)));

        System.out.println("2) Solo redes locales");
        falla(java.io.IOException.class, "IP pública 8.8.8.8", () -> ConfianzaNucleo.descargar("https://8.8.8.8"));
        falla(java.io.IOException.class, "nombre de internet", () -> ConfianzaNucleo.descargar("https://example.com"));
        falla(java.io.IOException.class, "http sin cifrar", () -> ConfianzaNucleo.descargar("http://" + ip + ":" + pa));
        falla(java.io.IOException.class, "host disfrazado con usuario@", () -> ConfianzaNucleo.descargar("https://" + ip + "@8.8.8.8"));
        ok(ConfianzaNucleo.esLocal("192.168.1.5") && ConfianzaNucleo.esLocal("10.1.2.3") && ConfianzaNucleo.esLocal("172.16.0.1") && ConfianzaNucleo.esLocal("172.31.255.1") && ConfianzaNucleo.esLocal("acueducto.local"), "rangos privados y .local permitidos");
        ok(!ConfianzaNucleo.esLocal("172.32.0.1") && !ConfianzaNucleo.esLocal("172.15.0.1") && !ConfianzaNucleo.esLocal("192.169.0.1") && !ConfianzaNucleo.esLocal("1.2.3.4") && !ConfianzaNucleo.esLocal("192.168.0.256") && !ConfianzaNucleo.esLocal("192.168.0.1.evil.com") && !ConfianzaNucleo.esLocal("evil.local.com") && !ConfianzaNucleo.esLocal("localhost") && !ConfianzaNucleo.esLocal(null), "fuera de rango / disfraces rechazados");

        System.out.println("3) Control: SIN la CA guardada, el servidor NO es de confianza (certificado propio)");
        falla(SSLException.class, "conexión con la confianza por defecto del sistema", () -> get(a + "/", null));

        System.out.println("4) Con la CA guardada");
        ConfianzaNucleo.guardar(carpeta, ca);
        javax.net.ssl.SSLSocketFactory fabrica = ConfianzaNucleo.fabrica(carpeta);
        ok(fabrica != null, "la fábrica se arma desde el archivo guardado (sobrevive a reiniciar la app)");
        ok("ok".equals(get(a + "/", fabrica)), "el servidor emparejado responde");
        falla(SSLException.class, "OTRO servidor (otra CA) NO es de confianza (fijado a una sola CA)", () -> get(b + "/", fabrica));
        falla(SSLException.class, "mismo servidor por 127.0.0.1: el nombre no coincide con el certificado (IP verificada)", () -> get("https://127.0.0.1:" + pa + "/", fabrica));
        fallaInternet("internet (certificados públicos) NO es de confianza para la app", () -> get("https://example.com/", fabrica));

        System.out.println("5) Instalación global (lo que hace la app al abrir)");
        ConfianzaNucleo.instalar(carpeta);
        ok("ok".equals(get(a + "/", null)), "tras instalar, el HTTPS por defecto confía en el servidor");
        falla(SSLException.class, "y sigue sin confiar en el otro", () -> get(b + "/", null));

        System.out.println("6) Fallar cerrado");
        try (FileOutputStream f = new FileOutputStream(new File(carpeta, ConfianzaNucleo.ARCHIVO))) { f.write(new byte[] { 1, 2, 3 }); }
        falla(Exception.class, "archivo de certificado corrupto → no se arma fábrica", () -> ConfianzaNucleo.fabrica(carpeta));
        ConfianzaNucleo.instalar(carpeta); // no debe lanzar ni ampliar la confianza
        ok(true, "instalar() con archivo corrupto no lanza");
        ConfianzaNucleo.olvidar(carpeta);
        ok(ConfianzaNucleo.fabrica(carpeta) == null, "olvidar() borra el certificado");

        System.out.println("7) Pasar a dirección pública: olvidar() suelta la CA fijada SIN reiniciar la app");
        ConfianzaNucleo.guardar(carpeta, ca);
        ConfianzaNucleo.instalar(carpeta);
        ok(ConfianzaNucleo.fijada(), "con la CA de oficina instalada, el HTTPS está fijado");
        fallaInternet("fijado: un sitio con certificado PÚBLICO se rechaza (por eso hay que soltarlo)", () -> get("https://example.com/", null));
        ConfianzaNucleo.olvidar(carpeta);
        ok(!ConfianzaNucleo.fijada(), "tras olvidar(), vuelve la confianza del sistema (mismo objeto que al arrancar)");
        ok(!new File(carpeta, ConfianzaNucleo.ARCHIVO).exists(), "y el archivo de la CA ya no existe");
        try {
            String cuerpo = get("https://example.com/", null);
            ok(cuerpo.contains("Example Domain"), "un sitio con certificado PÚBLICO vuelve a funcionar (example.com)");
        } catch (SSLException e) {
            fallos++; pasos++; System.out.println("  ✘ el certificado público sigue rechazado tras olvidar(): " + e);
        } catch (java.io.IOException e) {
            if (!sinRed(e)) { fallos++; pasos++; System.out.println("  ✘ example.com falló distinto: " + e); }
            else System.out.println("  · (sin salida directa a internet desde este equipo: se omite la conexión a example.com; la comprobación de identidad de arriba sí corrió)");
        }
        falla(SSLException.class, "y la oficina de la CA olvidada ya no es de confianza", () -> get(a + "/", null));

        System.out.println();
        System.out.println(fallos == 0 ? "TODO BIEN: " + pasos + " comprobaciones" : "FALLARON " + fallos + " de " + pasos);
        System.exit(fallos == 0 ? 0 : 1);
    }
}
