#!/usr/bin/env python3
"""Crea, consulta o borra el túnel de Cloudflare de UN acueducto: <subdominio>.undreocol.com.

  scripts/cloudflare/tunel_acueducto.py crear  limonar --salida ~/tunel-limonar.token
  scripts/cloudflare/tunel_acueducto.py estado limonar
  scripts/cloudflare/tunel_acueducto.py borrar limonar

Variables: CLOUDFLARE_API_TOKEN (obligatoria; permisos: Cuenta→Cloudflare Tunnel→Editar y
Zona→DNS→Editar), UNDREOCOL_DOMINIO (por defecto undreocol.com), UNDREOCOL_SERVICIO_LOCAL
(a dónde manda el túnel en el PC del acueducto; por defecto http://127.0.0.1:8081, el sitio de Caddy que solo escucha en ese PC).

Reglas de seguridad (están probadas en fe/tests-e2e/... y en la prueba del propio script):
  * SOLO toca la zona del dominio de UndreoCol: nunca lista ni modifica otras zonas de la cuenta.
  * NUNCA pisa un registro DNS que no sea el CNAME de ESTE túnel (un «www» o un correo propio quedan intactos).
  * Es idempotente: ejecutarlo dos veces deja lo mismo.
  * El token de conexión del PC (secreto) se escribe en un archivo con permisos 600 que usted elige; nunca se imprime.
"""
import argparse, base64, json, os, re, secrets, stat, sys, urllib.error, urllib.request

API = "https://api.cloudflare.com/client/v4"
RESERVADOS = {"www", "api", "admin", "mail", "correo", "smtp", "imap", "ftp", "panel", "licencias", "soporte", "app", "ns", "ns1", "ns2", "dev", "test", "status", "cdn"}
SUB_OK = re.compile(r"^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$")


class Falla(Exception):
    pass


def llamar(token, metodo, ruta, cuerpo=None):
    pedido = urllib.request.Request(API + ruta, method=metodo, data=None if cuerpo is None else json.dumps(cuerpo).encode(),
                                    headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(pedido, timeout=40) as r:
            datos = json.load(r)
    except urllib.error.HTTPError as e:
        try:
            datos = json.load(e)
        except Exception:
            datos = {"success": False, "errors": [{"message": f"HTTP {e.code}"}]}
    if not datos.get("success"):
        mensajes = "; ".join(str(x.get("message")) for x in datos.get("errors", [])) or "error desconocido"
        raise Falla(f"{metodo} {ruta.split('?')[0]}: {mensajes}")
    return datos.get("result")


def validar_sub(sub):
    if not SUB_OK.match(sub or ""):
        raise Falla("El nombre debe tener solo letras minúsculas, números y guiones (sin tildes ni espacios), por ejemplo «limonar».")
    if sub in RESERVADOS:
        raise Falla(f"«{sub}» está reservado. Use el nombre del acueducto.")


def contexto(token, dominio):
    zonas = llamar(token, "GET", f"/zones?name={dominio}")
    if len(zonas) != 1:
        raise Falla(f"No encontré la zona «{dominio}» con este token.")
    return zonas[0]["id"], zonas[0]["account"]["id"]


def buscar_tunel(token, cuenta, nombre):
    lista = llamar(token, "GET", f"/accounts/{cuenta}/cfd_tunnel?is_deleted=false&name={nombre}")
    return next((t for t in lista if t["name"] == nombre), None)


def buscar_dns(token, zona, host):
    return next(iter(llamar(token, "GET", f"/zones/{zona}/dns_records?name={host}")), None)


def crear(args):
    validar_sub(args.sub)
    token = args.api_token
    zona, cuenta = contexto(token, args.dominio)
    host, nombre = f"{args.sub}.{args.dominio}", f"undreocol-{args.sub}"
    tunel = buscar_tunel(token, cuenta, nombre)
    if tunel:
        print(f"= El túnel {nombre} ya existe: se reutiliza.")
    else:
        tunel = llamar(token, "POST", f"/accounts/{cuenta}/cfd_tunnel",
                       {"name": nombre, "config_src": "cloudflare", "tunnel_secret": base64.b64encode(secrets.token_bytes(32)).decode()})
        print(f"+ Túnel {nombre} creado.")
    destino = f"{tunel['id']}.cfargotunnel.com"
    # Qué recibe el túnel: solo este nombre; todo lo demás, 404.
    llamar(token, "PUT", f"/accounts/{cuenta}/cfd_tunnel/{tunel['id']}/configurations",
           {"config": {"ingress": [{"hostname": host, "service": args.servicio, "originRequest": {"connectTimeout": 10}}, {"service": "http_status:404"}]}})
    print(f"+ Ruta: {host} → {args.servicio}")
    registro = buscar_dns(token, zona, host)
    if registro is None:
        llamar(token, "POST", f"/zones/{zona}/dns_records", {"type": "CNAME", "name": host, "content": destino, "proxied": True, "comment": f"UndreoCol: {nombre}"})
        print(f"+ DNS: {host} → {destino} (con proxy de Cloudflare)")
    elif registro["type"] == "CNAME" and registro["content"] == destino:
        if not registro.get("proxied"):
            llamar(token, "PATCH", f"/zones/{zona}/dns_records/{registro['id']}", {"proxied": True})
        print("= DNS ya apuntaba a este túnel.")
    else:
        raise Falla(f"Ya existe un registro DNS «{host}» ({registro['type']} → {registro['content']}) que NO es de este túnel. No lo piso: revíselo a mano.")
    if args.salida:
        conexion = llamar(token, "GET", f"/accounts/{cuenta}/cfd_tunnel/{tunel['id']}/token")
        ruta = os.path.expanduser(args.salida)
        descriptor = os.open(ruta, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, stat.S_IRUSR | stat.S_IWUSR)
        with os.fdopen(descriptor, "w") as f:
            f.write(conexion + "\n")
        os.chmod(ruta, 0o600)
        print(f"+ Token de conexión del PC guardado en {ruta} (permisos 600). Es un SECRETO: no lo comparta.")
    print(f"LISTO: https://{host}")


def estado(args):
    validar_sub(args.sub)
    token = args.api_token
    zona, cuenta = contexto(token, args.dominio)
    host, nombre = f"{args.sub}.{args.dominio}", f"undreocol-{args.sub}"
    tunel = buscar_tunel(token, cuenta, nombre)
    if not tunel:
        print(f"No hay túnel {nombre}."); return 1
    conexiones = llamar(token, "GET", f"/accounts/{cuenta}/cfd_tunnel/{tunel['id']}/connections")
    registro = buscar_dns(token, zona, host)
    print(f"túnel {nombre}: {tunel['status']} · conexiones activas: {sum(len(c.get('conns', [])) for c in conexiones)}")
    print(f"DNS {host}: {'→ ' + registro['content'] if registro else 'no existe'}")
    return 0


def borrar(args):
    validar_sub(args.sub)
    token = args.api_token
    zona, cuenta = contexto(token, args.dominio)
    host, nombre = f"{args.sub}.{args.dominio}", f"undreocol-{args.sub}"
    tunel = buscar_tunel(token, cuenta, nombre)
    registro = buscar_dns(token, zona, host)
    if registro:
        if tunel and registro["type"] == "CNAME" and registro["content"] == f"{tunel['id']}.cfargotunnel.com":
            llamar(token, "DELETE", f"/zones/{zona}/dns_records/{registro['id']}"); print(f"- DNS {host} borrado.")
        else:
            print(f"! DNS {host} existe pero NO es de este túnel: se deja intacto.")
    if tunel:
        llamar(token, "DELETE", f"/accounts/{cuenta}/cfd_tunnel/{tunel['id']}/connections")  # cierra conexiones abiertas
        llamar(token, "DELETE", f"/accounts/{cuenta}/cfd_tunnel/{tunel['id']}"); print(f"- Túnel {nombre} borrado.")
    else:
        print(f"= No había túnel {nombre}.")
    print("LISTO")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("accion", choices=["crear", "estado", "borrar"])
    p.add_argument("sub", help="nombre del acueducto en minúsculas, ej.: limonar")
    p.add_argument("--salida", help="archivo donde guardar el token de conexión del PC (permisos 600)")
    p.add_argument("--dominio", default=os.environ.get("UNDREOCOL_DOMINIO", "undreocol.com"))
    p.add_argument("--servicio", default=os.environ.get("UNDREOCOL_SERVICIO_LOCAL", "http://127.0.0.1:8081"))
    args = p.parse_args()
    args.api_token = os.environ.get("CLOUDFLARE_API_TOKEN", "")
    if not args.api_token:
        print("Falta CLOUDFLARE_API_TOKEN."); return 2
    try:
        return {"crear": crear, "estado": estado, "borrar": borrar}[args.accion](args) or 0
    except Falla as e:
        print(f"ERROR: {e}"); return 1


if __name__ == "__main__":
    sys.exit(main())
