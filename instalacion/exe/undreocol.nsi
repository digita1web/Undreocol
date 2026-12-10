; Instalador de UndreoCol para Windows (un solo .exe, como un programa común).
; Lo arma instalacion/construir_instalador.sh con NSIS (makensis); no se edita a mano
; la versión ni las rutas: llegan como /D... desde ese script.
;
; Qué hace: asistente en español → acepta la licencia → correo y contraseña del
; acueducto (activación en línea; o clave manual, o "restaurar desde una copia") → copia el paquete y ejecuta los MISMOS scripts
; probados (scripts\instalar.ps1 o scripts\actualizar.ps1) → accesos directos,
; "Agregar o quitar programas" y desinstalador que conserva los datos por defecto.
; Si UndreoCol ya está instalado, el mismo .exe lo ACTUALIZA.

Unicode true
!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!include "TextFunc.nsh"

!ifndef PAQUETE
  !error "Falta /DPAQUETE=<carpeta del paquete armado por construir_paquete.sh>"
!endif
!ifndef VERSION
  !define VERSION "0.0.0"
!endif
!ifndef VERSION_NUM
  !define VERSION_NUM "0.0.0.0"
!endif
!ifndef SALIDA
  !define SALIDA "UndreoCol-Instalador.exe"
!endif
!ifndef LICENCIA
  !define LICENCIA "${PAQUETE}\LICENSE.txt"
!endif

!define PRODUCTO "UndreoCol"
!define EDITOR "Mateo Castro"
!define RAIZ "C:\UndreoCol"
!define CLAVE_DESINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\UndreoCol"
!define POWERSHELL "$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe"

Name "${PRODUCTO}"
Caption "Instalar ${PRODUCTO} ${VERSION}"
OutFile "${SALIDA}"
InstallDir "${RAIZ}"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
ShowInstDetails show
ShowUninstDetails show
BrandingText "${PRODUCTO} · ${EDITOR}"

Var Modo        ; nueva | restaurar | actualizar
Var Clave
Var Reinstalar  ; 1 si hay datos conservados de una instalación anterior
Var CampoClave
Var Correo
Var Contrasena
Var TokenTunel   ; token del túnel de Cloudflare (opcional, solo instalación sin ventanas)
Var UrlPublica   ; https://<acueducto>.undreocol.com (va con el token)
Var CampoCorreo
Var CampoContrasena
Var OpcionNueva
Var OpcionRestaurar
Var Resumen
Var BorrarDatos

; ---------------------------------------------------------------- Apariencia
!define MUI_ICON "undreocol.ico"
!define MUI_UNICON "undreocol.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "panel.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "panel.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "cabecera.bmp"
!define MUI_ABORTWARNING
!define MUI_ABORTWARNING_TEXT "¿Seguro que quiere cancelar la instalación de UndreoCol?"

; ---------------------------------------------------------------- Páginas
!define MUI_WELCOMEPAGE_TITLE "Bienvenido a UndreoCol ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "Este asistente instala UndreoCol en este PC: el sistema del acueducto para suscriptores, lecturas de medidores, recibos, pagos y caja.$\r$\n$\r$\nAntes de empezar:$\r$\n  •  Conecte el PC a la red de la oficina (mejor por cable).$\r$\n  •  Tenga a mano la clave de licencia que le entregó Mateo Castro.$\r$\n  •  La instalación tarda entre 5 y 10 minutos.$\r$\n$\r$\nSi UndreoCol ya está instalado, este mismo asistente lo actualiza sin tocar los datos."
!insertmacro MUI_PAGE_WELCOME

!define MUI_LICENSEPAGE_RADIOBUTTONS
!define MUI_LICENSEPAGE_RADIOBUTTONS_TEXT_ACCEPT "Acepto los términos de la licencia"
!define MUI_LICENSEPAGE_RADIOBUTTONS_TEXT_DECLINE "No acepto"
!insertmacro MUI_PAGE_LICENSE "${LICENCIA}"

Page custom PaginaClave PaginaClaveSalir

!define MUI_PAGE_CUSTOMFUNCTION_PRE AntesDeInstalar
!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_TITLE "UndreoCol quedó listo"
!define MUI_FINISHPAGE_TEXT_LARGE
!define MUI_FINISHPAGE_TEXT "UndreoCol está funcionando y arranca solo al encender el PC.$\r$\n$\r$\nEn el escritorio quedó «UndreoCol - datos de acceso»: la dirección para los celulares y la contraseña temporal del administrador. Bórrelo después de cambiar la contraseña.$\r$\n$\r$\nSiguiente paso: menú Inicio › UndreoCol › Configurar copias de seguridad."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Abrir UndreoCol ahora"
!define MUI_FINISHPAGE_RUN_FUNCTION AbrirUndreoCol
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Ver los datos de acceso"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION VerDatosDeAcceso
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "Spanish"

VIProductVersion "${VERSION_NUM}"
VIAddVersionKey /LANG=${LANG_SPANISH} "ProductName" "${PRODUCTO}"
VIAddVersionKey /LANG=${LANG_SPANISH} "CompanyName" "${EDITOR}"
VIAddVersionKey /LANG=${LANG_SPANISH} "LegalCopyright" "© 2026 ${EDITOR}. Todos los derechos reservados."
VIAddVersionKey /LANG=${LANG_SPANISH} "FileDescription" "Instalador de ${PRODUCTO}"
VIAddVersionKey /LANG=${LANG_SPANISH} "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=${LANG_SPANISH} "ProductVersion" "${VERSION}"

; ---------------------------------------------------------------- Inicio
Function .onInit
  !ifndef PRUEBA_UI   ; solo para ver las páginas en Wine de 32 bits (nunca en el instalador real)
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "UndreoCol necesita Windows 10 u 11 de 64 bits."
    Abort
  ${EndIf}
  !endif
  InitPluginsDir
  StrCpy $Modo "nueva"
  StrCpy $Reinstalar "0"
  ${If} ${FileExists} "${RAIZ}\datos\config\instalacion-completa.txt"
    ${If} ${FileExists} "${RAIZ}\app\be\artisan"
      StrCpy $Modo "actualizar"
    ${Else}
      StrCpy $Reinstalar "1"
    ${EndIf}
  ${EndIf}
  ; Instalación sin ventanas para técnicos:
  ;   UndreoCol-Instalador.exe /S /CORREO=tesoreria@acueducto.co /CONTRASENA=xxxx-xxxx-xxxx
  ;   UndreoCol-Instalador.exe /S /CLAVE=UNDREOCOL1....        (clave manual)
;   Con acceso desde datos móviles (túnel de Cloudflare, lo entrega tunel_acueducto.py):
;     ... /TOKENTUNEL=eyJhIjoi... /URLPUBLICA=https://limonar.undreocol.com
  ${GetParameters} $0
  ${GetOptions} $0 "/CLAVE=" $Clave
  ${GetOptions} $0 "/CORREO=" $Correo
  ${GetOptions} $0 "/CONTRASENA=" $Contrasena
  ${GetOptions} $0 "/TOKENTUNEL=" $TokenTunel
  ${GetOptions} $0 "/URLPUBLICA=" $UrlPublica
FunctionEnd

; ---------------------------------------------------------------- Página de la clave
Function PaginaClave
  !insertmacro MUI_HEADER_TEXT "Licencia del acueducto" "Correo y contraseña del acueducto, y tipo de instalación"
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}

  ${If} $Modo == "actualizar"
    ${NSD_CreateLabel} 0 0 100% 60u "Se encontró UndreoCol instalado en ${RAIZ}.$\r$\n$\r$\nSe actualizará a la versión ${VERSION}. Antes se hace una copia de seguridad; la base de datos, las fotos, la licencia y la configuración no se tocan. Si algo falla, vuelve sola a la versión anterior."
    Pop $0
    nsDialogs::Show
    Return
  ${EndIf}

  ${If} $Reinstalar == "1"
    ${NSD_CreateLabel} 0 0 100% 36u "Se encontraron los datos de una instalación anterior de UndreoCol (base de datos, fotos y licencia). Se reinstalará el programa y se recuperarán esos datos tal como estaban."
    Pop $0
    nsDialogs::Show
    Return
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 28u "Escriba el correo y la contraseña del acueducto que le entregó Mateo Castro (se necesita internet). Si todavía no los tiene, déjelos vacíos: podrá activarlo después en Ajustes › Licencia."
  Pop $0
  ${NSD_CreateLabel} 0 32u 25% 12u "Correo:"
  Pop $0
  ${NSD_CreateText} 26% 30u 74% 13u "$Correo"
  Pop $CampoCorreo
  ${NSD_CreateLabel} 0 48u 25% 12u "Contraseña:"
  Pop $0
  ${NSD_CreatePassword} 26% 46u 74% 13u "$Contrasena"
  Pop $CampoContrasena
  ${NSD_CreateLabel} 0 64u 25% 12u "O clave (opcional):"
  Pop $0
  ${NSD_CreateText} 26% 62u 74% 13u "$Clave"
  Pop $CampoClave

  ${NSD_CreateRadioButton} 0 80u 100% 12u "Instalación nueva (recomendado)"
  Pop $OpcionNueva
  ${NSD_CreateRadioButton} 0 94u 100% 12u "PC nuevo: restaurar los datos desde una copia de seguridad (USB o Cloudflare R2)"
  Pop $OpcionRestaurar
  ${If} $Modo == "restaurar"
    ${NSD_Check} $OpcionRestaurar
  ${Else}
    ${NSD_Check} $OpcionNueva
  ${EndIf}
  ${NSD_CreateLabel} 0 110u 100% 26u "Para restaurar necesita la memoria USB de las copias (o los datos de Cloudflare R2) y la hoja con la clave de cifrado. Se abrirá una ventana que le irá preguntando."
  Pop $0
  ${NSD_SetFocus} $CampoCorreo
  nsDialogs::Show
FunctionEnd

Function PaginaClaveSalir
  ${If} $Modo == "actualizar"
  ${OrIf} $Reinstalar == "1"
    Return
  ${EndIf}
  ${NSD_GetText} $CampoClave $Clave
  ${NSD_GetText} $CampoCorreo $Correo
  ${NSD_GetText} $CampoContrasena $Contrasena
  ${NSD_GetState} $OpcionRestaurar $0
  ${If} $0 == ${BST_CHECKED}
    StrCpy $Modo "restaurar"
  ${Else}
    StrCpy $Modo "nueva"
  ${EndIf}
  ; Correo: con @ y sin comillas (se pasa como argumento). La contraseña va por una
  ; variable de entorno, nunca en la línea de comandos.
  ${If} $Correo != ""
    Push $Correo
    Call RevisarCorreo
    Pop $1
    ${If} $1 != "ok"
      MessageBox MB_ICONEXCLAMATION "El correo no parece válido. Escríbalo tal como se lo enviaron (con una @ y sin comillas ni espacios), o déjelo vacío para activarlo después."
      Abort
    ${EndIf}
    ${If} $Contrasena == ""
      MessageBox MB_ICONEXCLAMATION "Escriba también la contraseña que le entregaron con ese correo."
      Abort
    ${EndIf}
  ${EndIf}
  ; La clave solo lleva letras, números, punto, guion y guion bajo (base64url).
  ${If} $Clave != ""
    StrCpy $1 $Clave 11
    ${If} $1 != "UNDREOCOL1."
      MessageBox MB_ICONEXCLAMATION "La clave no parece de UndreoCol: debe empezar por UNDREOCOL1. Cópiela completa, tal como se la enviaron, o déjela vacía para ingresarla después."
      Abort
    ${EndIf}
  ${EndIf}
FunctionEnd

; Deja "ok" en la pila si el correo tiene exactamente una @ (no al inicio ni al final)
; y no lleva comillas ni espacios (se pasa como argumento a PowerShell).
Function RevisarCorreo
  Exch $0
  Push $1
  Push $2
  Push $3
  StrCpy $1 0   ; posición
  StrCpy $3 0   ; cuántas @
  StrLen $R8 $0
  ${If} $R8 < 3
    StrCpy $0 "mal"
    Goto fin
  ${EndIf}
  ${Do}
    StrCpy $2 $0 1 $1
    ${If} $2 == ""
      ${Break}
    ${EndIf}
    ${If} $2 == "@"
      IntOp $3 $3 + 1
      ${If} $1 == 0
        StrCpy $3 99
      ${EndIf}
      IntOp $R7 $R8 - 1
      ${If} $1 == $R7
        StrCpy $3 99
      ${EndIf}
    ${ElseIf} $2 == '"'
    ${OrIf} $2 == " "
    ${OrIf} $2 == "'"
      StrCpy $3 99
    ${EndIf}
    IntOp $1 $1 + 1
  ${Loop}
  ${If} $3 == 1
    StrCpy $0 "ok"
  ${Else}
    StrCpy $0 "mal"
  ${EndIf}
  fin:
  Pop $3
  Pop $2
  Pop $1
  Exch $0
FunctionEnd

Function AntesDeInstalar
  StrCpy $Resumen "$PLUGINSDIR\resumen.txt"
FunctionEnd

; ---------------------------------------------------------------- Instalación
Section "UndreoCol" SecPrincipal
  SectionIn RO
  ${DisableX64FSRedirection}
  SetRegView 64
  StrCpy $Resumen "$PLUGINSDIR\resumen.txt"

  DetailPrint "Preparando los archivos del programa (puede tardar un par de minutos)..."
  SetDetailsPrint textonly      ; no listar los ~7.700 archivos uno por uno
  SetOutPath "$PLUGINSDIR\paquete"
  File /r "${PAQUETE}\*.*"
  SetDetailsPrint both

  ${If} $Modo == "actualizar"
    DetailPrint "Actualizando UndreoCol. Se abre una ventana con el avance: no la cierre."
    ClearErrors
    StrCpy $0 "no-inicio"
    ExecWait '"${POWERSHELL}" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\paquete\scripts\actualizar.ps1" -Raiz "${RAIZ}" -NoPreguntar' $0
    StrCpy $1 "actualizacion.log"
  ${ElseIf} $Modo == "restaurar"
    DetailPrint "Restaurando desde una copia. Responda las preguntas en la ventana que se abre."
    ClearErrors
    StrCpy $0 "no-inicio"
    ExecWait '"${POWERSHELL}" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\paquete\scripts\instalar.ps1" -Raiz "${RAIZ}" -Restaurar -ArchivoResumen "$Resumen"' $0
    StrCpy $1 "instalacion.log"
  ${Else}
    DetailPrint "Instalando UndreoCol. Se abre una ventana con el avance: no la cierre."
    ClearErrors
    StrCpy $0 "no-inicio"
    ; La contraseña pasa al instalador por una variable de entorno (no queda en la línea de comandos ni en los registros).
    ; Si la contraseña llegó por la variable de entorno (kit USB, instalación sin ventanas) se respeta.
    ${If} $Contrasena != ""
      StrCpy $R9 $Contrasena
      System::Call 'Kernel32::SetEnvironmentVariable(t "UNDREOCOL_CONTRASENA", t R9) i'
    ${EndIf}
    ; El token del túnel también va por variable de entorno (es un secreto).
    ${If} $TokenTunel != ""
      StrCpy $R8 $TokenTunel
      System::Call 'Kernel32::SetEnvironmentVariable(t "UNDREOCOL_TOKEN_TUNEL", t R8) i'
    ${EndIf}
    ExecWait '"${POWERSHELL}" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\paquete\scripts\instalar.ps1" -Raiz "${RAIZ}" -NoPreguntar -SinCopias -Correo "$Correo" -ClaveLicencia "$Clave" -UrlPublica "$UrlPublica" -ArchivoResumen "$Resumen"' $0
    System::Call 'Kernel32::SetEnvironmentVariable(t "UNDREOCOL_TOKEN_TUNEL", p 0) i'
    StrCpy $TokenTunel ""
    System::Call 'Kernel32::SetEnvironmentVariable(t "UNDREOCOL_CONTRASENA", p 0) i'
    StrCpy $Contrasena ""
    StrCpy $1 "instalacion.log"
  ${EndIf}

  ${If} ${Errors}
    StrCpy $0 "no-inicio"
  ${EndIf}
  ${If} $0 == "no-inicio"
    DetailPrint "No se pudo ejecutar PowerShell de Windows."
    MessageBox MB_ICONSTOP "No se pudo ejecutar PowerShell de Windows, que UndreoCol necesita para instalarse.$\r$\n$\r$\nRevise que el antivirus o las políticas del PC no lo bloqueen y vuelva a ejecutar este instalador." /SD IDOK
    SetErrorLevel 2
    Abort "No se pudo ejecutar PowerShell."
  ${EndIf}
  ; El código de salida no basta (un PowerShell bloqueado o sustituido puede devolver 0
  ; sin hacer nada): se exige la prueba que dejan los scripts al terminar bien.
  ${If} $0 == 0
    ${If} $Modo == "actualizar"
      ClearErrors
      FileOpen $2 "${RAIZ}\VERSION.txt" r
      FileRead $2 $3
      FileClose $2
      ${TrimNewLines} $3 $3
      ${If} $3 != "${VERSION}"
        StrCpy $0 "sin-confirmar"
      ${EndIf}
    ${ElseIfNot} ${FileExists} "${RAIZ}\datos\config\instalacion-completa.txt"
      StrCpy $0 "sin-confirmar"
    ${EndIf}
  ${EndIf}
  ${If} $0 != 0
    DetailPrint "La instalación no terminó (código $0)."
    MessageBox MB_ICONSTOP "UndreoCol no se pudo instalar.$\r$\n$\r$\nNo se perdió nada: puede volver a ejecutar este instalador.$\r$\nEl detalle está en ${RAIZ}\datos\logs\$1$\r$\n$\r$\nSi se repite, envíe ese archivo a Mateo Castro." /SD IDOK
    SetErrorLevel 2
    Abort "La instalación no terminó. Revise ${RAIZ}\datos\logs\$1"
  ${EndIf}

  ; Ícono, guía y accesos directos (para todos los usuarios del PC).
  SetDetailsPrint textonly
  SetOutPath "${RAIZ}"
  File "undreocol.ico"
  SetOutPath "${RAIZ}\docs"
  File /nonfatal "${PAQUETE}\docs\INSTALACION-WINDOWS.md"
  File /oname=AVISO-LEGAL.md "${PAQUETE}\AVISO-LEGAL.md"
  File /oname=AVISOS-DE-TERCEROS.md "${PAQUETE}\AVISOS-DE-TERCEROS.md"
  SetOutPath "${RAIZ}"
  SetDetailsPrint both
  DetailPrint "Creando los accesos directos..."

  SetShellVarContext all
  CreateDirectory "$SMPROGRAMS\UndreoCol"
  CreateShortcut "$SMPROGRAMS\UndreoCol\Abrir UndreoCol.lnk" "${RAIZ}\ABRIR.bat" "" "${RAIZ}\undreocol.ico" 0 SW_SHOWMINIMIZED
  CreateShortcut "$SMPROGRAMS\UndreoCol\Estado del sistema.lnk" "${RAIZ}\ESTADO.bat" "" "${RAIZ}\undreocol.ico"
  CreateShortcut "$SMPROGRAMS\UndreoCol\Hacer una copia de seguridad ahora.lnk" "${RAIZ}\COPIA-AHORA.bat" "" "${RAIZ}\undreocol.ico"
  CreateShortcut "$SMPROGRAMS\UndreoCol\Configurar copias de seguridad.lnk" "${RAIZ}\CONFIGURAR-COPIAS.bat" "" "${RAIZ}\undreocol.ico"
  CreateShortcut "$SMPROGRAMS\UndreoCol\Mostrar claves de las copias.lnk" "${RAIZ}\MOSTRAR-CLAVES.bat" "" "${RAIZ}\undreocol.ico"
  CreateShortcut "$SMPROGRAMS\UndreoCol\Cambiar la dirección del PC.lnk" "${RAIZ}\CAMBIAR-IP.bat" "" "${RAIZ}\undreocol.ico"
  CreateShortcut "$SMPROGRAMS\UndreoCol\Restaurar desde una copia.lnk" "${RAIZ}\RESTAURAR.bat" "" "${RAIZ}\undreocol.ico"
  CreateShortcut "$SMPROGRAMS\UndreoCol\Guía de UndreoCol.lnk" "$WINDIR\notepad.exe" '"${RAIZ}\docs\INSTALACION-WINDOWS.md"'
  CreateShortcut "$SMPROGRAMS\UndreoCol\Desinstalar UndreoCol.lnk" "${RAIZ}\Desinstalar-UndreoCol.exe"
  CreateShortcut "$DESKTOP\UndreoCol.lnk" "${RAIZ}\ABRIR.bat" "" "${RAIZ}\undreocol.ico" 0 SW_SHOWMINIMIZED

  ; Datos de acceso en el escritorio de quien instala (no en el público).
  SetShellVarContext current
  ${If} ${FileExists} "$Resumen"
    CopyFiles /SILENT "$Resumen" "$DESKTOP\UndreoCol - datos de acceso.txt"
  ${EndIf}

  ; "Agregar o quitar programas"
  WriteUninstaller "${RAIZ}\Desinstalar-UndreoCol.exe"
  WriteRegStr HKLM "${CLAVE_DESINST}" "DisplayName" "${PRODUCTO}"
  WriteRegStr HKLM "${CLAVE_DESINST}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${CLAVE_DESINST}" "Publisher" "${EDITOR}"
  WriteRegStr HKLM "${CLAVE_DESINST}" "DisplayIcon" "${RAIZ}\undreocol.ico"
  WriteRegStr HKLM "${CLAVE_DESINST}" "InstallLocation" "${RAIZ}"
  WriteRegStr HKLM "${CLAVE_DESINST}" "UninstallString" '"${RAIZ}\Desinstalar-UndreoCol.exe"'
  WriteRegDWORD HKLM "${CLAVE_DESINST}" "NoModify" 1
  WriteRegDWORD HKLM "${CLAVE_DESINST}" "NoRepair" 1
  ${GetSize} "${RAIZ}" "/S=0K" $2 $3 $4
  WriteRegDWORD HKLM "${CLAVE_DESINST}" "EstimatedSize" $2
  DetailPrint "Listo."
SectionEnd

Function AbrirUndreoCol
  ExecShell "" "${RAIZ}\ABRIR.bat" "" SW_SHOWMINIMIZED
FunctionEnd

Function VerDatosDeAcceso
  SetShellVarContext current
  ${If} ${FileExists} "$DESKTOP\UndreoCol - datos de acceso.txt"
    ExecShell "open" "$DESKTOP\UndreoCol - datos de acceso.txt"
  ${EndIf}
FunctionEnd

; ---------------------------------------------------------------- Desinstalación
Function un.onInit
  InitPluginsDir
FunctionEnd

Section "Uninstall"
  ${DisableX64FSRedirection}
  SetRegView 64
  StrCpy $BorrarDatos ""
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "¿Borrar también los DATOS del acueducto (base de datos, fotos, configuración y claves de las copias)?$\r$\n$\r$\nRecomendado: NO. Así podrá reinstalar UndreoCol y recuperar todo.$\r$\nSi elige Sí, asegúrese antes de tener una copia de seguridad." /SD IDNO IDNO seguir
  MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "¿Seguro? Los datos se borrarán de este PC y NO se pueden recuperar sin una copia de seguridad." /SD IDNO IDNO seguir
  StrCpy $BorrarDatos "-BorrarDatos"
  seguir:

  ; El script se ejecuta desde una copia: él mismo borra C:\UndreoCol\scripts.
  CreateDirectory "$PLUGINSDIR\desinstalar\scripts"
  CopyFiles /SILENT "${RAIZ}\scripts\*.*" "$PLUGINSDIR\desinstalar\scripts"
  CopyFiles /SILENT "${RAIZ}\versiones.psd1" "$PLUGINSDIR\desinstalar"
  DetailPrint "Deteniendo UndreoCol y quitando el programa..."
  ClearErrors
  StrCpy $0 "no-inicio"
  ExecWait '"${POWERSHELL}" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\desinstalar\scripts\desinstalar.ps1" -Raiz "${RAIZ}" $BorrarDatos' $0
  ${If} ${Errors}
    StrCpy $0 "no-inicio"
  ${EndIf}
  ${If} $0 != 0
    MessageBox MB_ICONEXCLAMATION "La desinstalación tuvo problemas (código $0). Revise que no haya ventanas de UndreoCol abiertas y vuelva a intentarlo." /SD IDOK
  ${EndIf}

  SetShellVarContext all
  RMDir /r "$SMPROGRAMS\UndreoCol"
  Delete "$DESKTOP\UndreoCol.lnk"
  DeleteRegKey HKLM "${CLAVE_DESINST}"
  Delete "${RAIZ}\Desinstalar-UndreoCol.exe"
SectionEnd
