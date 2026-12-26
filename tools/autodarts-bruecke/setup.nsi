; Installationsprogramm fuer Autodarts mit der Dart-App (ab Bruecke 1.7.0).
; Gebaut von baue-exe.mjs mit makensis. Hier stehen nur die Fenster und die
; Verknuepfungen; alles andere macht die Bruecke selbst (bruecke.mjs, "Aufrufe
; des Installationsprogramms"). Ohne Administratorrechte, nur fuer dieses
; Windows-Konto.
Unicode true
!include MUI2.nsh
!include nsDialogs.nsh
!include LogicLib.nsh

Name "Okki Liga Autodarts"
OutFile "${AUS}"
InstallDir "$LOCALAPPDATA\Programs\Autodarts-Bruecke"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ManifestDPIAware true
AutoCloseWindow true
BrandingText "Okki Liga ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1031 "ProductName" "Okki Liga Autodarts"
VIAddVersionKey /LANG=1031 "FileDescription" "Autodarts mit der Okki-App einrichten"
VIAddVersionKey /LANG=1031 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1031 "LegalCopyright" "Okki Liga"

!define REG "Software\OkkiLiga\Autodarts"
!define UNREG "Software\Microsoft\Windows\CurrentVersion\Uninstall\OkkiAutodarts"
!define MUI_ICON "${HIER}/okki.ico"
!define MUI_UNICON "${HIER}/okki.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "${HIER}/setup-seite.bmp"
!define MUI_ABORTWARNING

Var Dialog
Var WoFeld
Var AutoFeld
Var DesktopFeld
Var DeckelFeld
Var DeckelText
Var CodeFeld
Var SeiteFeld
Var Wo          ; pc | tablet
Var Auto        ; alles | bruecke | nichts
Var Symbol
Var Deckel
Var HatAutodarts
Var Verbunden
Var Hinweis
Var Ini
Var Ende

!define MUI_WELCOMEPAGE_TITLE "Autodarts einrichten"
!define MUI_WELCOMEPAGE_TEXT "Dieses Programm verbindet die Kameras an deiner Scheibe mit der Okki-App.$\r$\n$\r$\nDu wählst gleich aus, was du möchtest. Danach richtet sich alles Gewählte von selbst ein.$\r$\n$\r$\nLäuft schon eine ältere Version, wird sie ersetzt."
!insertmacro MUI_PAGE_WELCOME
Page custom AuswahlZeigen AuswahlMerken
!insertmacro MUI_PAGE_INSTFILES
Page custom CodeZeigen CodeSenden
Page custom FertigZeigen FertigSchluss
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "German"

Function .onInit
  InitPluginsDir
  StrCpy $Ini "$PLUGINSDIR\ergebnis.ini"
  ; Beim zweiten Mal steht da, was zuletzt gewaehlt war.
  ReadRegStr $Wo HKCU "${REG}" "Wo"
  ReadRegStr $Auto HKCU "${REG}" "Auto"
  ReadRegStr $Symbol HKCU "${REG}" "Desktop"
  ReadRegStr $Deckel HKCU "${REG}" "Deckel"
  ${If} $Wo == ""
    StrCpy $Wo "pc"
  ${EndIf}
  ${If} $Auto == ""
    StrCpy $Auto "alles"
  ${EndIf}
  ${If} $Symbol == ""
    StrCpy $Symbol "1"
  ${EndIf}
  ${If} $Deckel == ""
    StrCpy $Deckel "0"
  ${EndIf}
FunctionEnd

; ---------- Auswahl ----------
Function AuswahlZeigen
  !insertmacro MUI_HEADER_TEXT "Was möchtest du?" "Alles hier kannst du später ändern: einfach dieses Programm noch einmal starten."
  nsDialogs::Create 1018
  Pop $Dialog
  ${NSD_CreateLabel} 0 0 100% 10u "Wo willst du zählen?"
  Pop $0
  ${NSD_CreateDropList} 0 11u 220u 80u ""
  Pop $WoFeld
  ${NSD_CB_AddString} $WoFeld "Auf diesem Bildschirm"
  ${NSD_CB_AddString} $WoFeld "Auf dem Tablet, dieser PC erkennt nur die Darts"
  ${NSD_CreateLabel} 0 31u 100% 10u "Was soll nach dem Hochfahren von selbst starten?"
  Pop $0
  ${NSD_CreateDropList} 0 42u 220u 80u ""
  Pop $AutoFeld
  ${NSD_CB_AddString} $AutoFeld "Alles: Autodarts, Erkennung und App im Vollbild"
  ${NSD_CB_AddString} $AutoFeld "Nur die Verbindung zur App, unsichtbar im Hintergrund"
  ${NSD_CB_AddString} $AutoFeld "Nichts, ich starte selbst"
  ${NSD_CreateCheckbox} 0 63u 100% 11u "Symbol „Okki Liga“ auf den Desktop legen"
  Pop $DesktopFeld
  ${NSD_CreateCheckbox} 0 77u 100% 11u "Laptop soll zugeklappt weiterlaufen"
  Pop $DeckelFeld
  ${NSD_CreateLabel} 12u 89u 95% 34u "So geht es: Netzteil anstecken und stecken lassen, dann den Deckel schließen. Am Netzteil schläft der Laptop danach nicht mehr ein. Häkchen weg oder deinstallieren stellt die alten Energie-Einstellungen wieder her."
  Pop $DeckelText
  ${If} $Wo == "tablet"
    SendMessage $WoFeld ${CB_SETCURSEL} 1 0
  ${Else}
    SendMessage $WoFeld ${CB_SETCURSEL} 0 0
  ${EndIf}
  ${If} $Auto == "bruecke"
    SendMessage $AutoFeld ${CB_SETCURSEL} 1 0
  ${ElseIf} $Auto == "nichts"
    SendMessage $AutoFeld ${CB_SETCURSEL} 2 0
  ${Else}
    SendMessage $AutoFeld ${CB_SETCURSEL} 0 0
  ${EndIf}
  ${If} $Symbol == "1"
    ${NSD_Check} $DesktopFeld
  ${EndIf}
  ${If} $Deckel == "1"
    ${NSD_Check} $DeckelFeld
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:Installieren"
  nsDialogs::Show
FunctionEnd

Function AuswahlMerken
  SendMessage $WoFeld ${CB_GETCURSEL} 0 0 $0
  StrCpy $Wo "pc"
  ${If} $0 = 1
    StrCpy $Wo "tablet"
  ${EndIf}
  SendMessage $AutoFeld ${CB_GETCURSEL} 0 0 $0
  StrCpy $Auto "alles"
  ${If} $0 = 1
    StrCpy $Auto "bruecke"
  ${ElseIf} $0 = 2
    StrCpy $Auto "nichts"
  ${EndIf}
  ${NSD_GetState} $DesktopFeld $0
  StrCpy $Symbol "0"
  ${If} $0 = ${BST_CHECKED}
    StrCpy $Symbol "1"
  ${EndIf}
  ${NSD_GetState} $DeckelFeld $0
  StrCpy $Deckel "0"
  ${If} $0 = ${BST_CHECKED}
    StrCpy $Deckel "1"
  ${EndIf}
FunctionEnd

; ---------- Installieren ----------
Section "-Alles"
  SetDetailsPrint both
  DetailPrint "Dateien vorbereiten …"
  SetOutPath "$PLUGINSDIR"
  File "/oname=autodarts-bruecke.exe" "${EXE}"
  DetailPrint "Einrichten, das dauert bis zu einer halben Minute …"
  nochmal:
  Delete "$Ini"
  ; Die Bruecke hat kein Fenster. Sie beendet eine laufende aeltere, kopiert
  ; sich an ihren Platz und schreibt das Ergebnis in die INI.
  ExecWait '"$PLUGINSDIR\autodarts-bruecke.exe" --einrichten --wo $Wo --auto $Auto --zugeklappt $Deckel --ergebnis "$Ini"' $0
  ReadINIStr $1 "$Ini" "ergebnis" "ok"
  ${If} $1 != "1"
    ReadINIStr $2 "$Ini" "ergebnis" "fehler"
    ${If} $2 == ""
      StrCpy $2 "Unbekannter Fehler ($0)."
    ${EndIf}
    DetailPrint "$2"
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Das hat nicht geklappt.$\r$\n$\r$\n$2" IDRETRY nochmal
    Abort "Nicht fertig eingerichtet."
  ${EndIf}
  ReadINIStr $HatAutodarts "$Ini" "ergebnis" "autodarts"
  ReadINIStr $Verbunden "$Ini" "ergebnis" "gekoppelt"
  ReadINIStr $Hinweis "$Ini" "ergebnis" "hinweis"
  ${If} $Hinweis != ""
    DetailPrint "$Hinweis"
  ${EndIf}

  DetailPrint "Symbole anlegen …"
  SetOutPath "$INSTDIR"
  File "/oname=okki.ico" "${HIER}/okki.ico"
  File "/oname=LIZENZ-autodarts-dartcounter-bridge.txt" "${HIER}/LICENSE-autodarts-dartcounter-bridge.txt"
  ; Im Namen kein "Autodarts": darueber findet die Bruecke das Programm selbst.
  CreateDirectory "$SMPROGRAMS\Okki Liga"
  CreateShortcut "$SMPROGRAMS\Okki Liga\Okki Liga.lnk" "$INSTDIR\autodarts-bruecke.exe" "--app-fenster" "$INSTDIR\okki.ico"
  CreateShortcut "$SMPROGRAMS\Okki Liga\Kameras und Tablet einrichten.lnk" "$INSTDIR\autodarts-bruecke.exe" "" "$INSTDIR\okki.ico"
  ${If} $Symbol == "1"
    CreateShortcut "$DESKTOP\Okki Liga.lnk" "$INSTDIR\autodarts-bruecke.exe" "--app-fenster" "$INSTDIR\okki.ico"
  ${Else}
    Delete "$DESKTOP\Okki Liga.lnk"
  ${EndIf}
  WriteUninstaller "$INSTDIR\deinstallieren.exe"
  WriteRegStr HKCU "${REG}" "Wo" "$Wo"
  WriteRegStr HKCU "${REG}" "Auto" "$Auto"
  WriteRegStr HKCU "${REG}" "Desktop" "$Symbol"
  WriteRegStr HKCU "${REG}" "Deckel" "$Deckel"
  WriteRegStr HKCU "${UNREG}" "DisplayName" "Okki Liga Autodarts"
  WriteRegStr HKCU "${UNREG}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNREG}" "Publisher" "Okki Liga"
  WriteRegStr HKCU "${UNREG}" "DisplayIcon" "$INSTDIR\okki.ico"
  WriteRegStr HKCU "${UNREG}" "UninstallString" '"$INSTDIR\deinstallieren.exe"'
  WriteRegDWORD HKCU "${UNREG}" "NoModify" 1
  WriteRegDWORD HKCU "${UNREG}" "NoRepair" 1
  DetailPrint "Fertig."
SectionEnd

; ---------- Tablet verbinden ----------
Function CodeZeigen
  ${If} $Wo != "tablet"
  ${OrIf} $Verbunden == "1"
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "Tablet verbinden" "Einmal den Code eingeben, dann zählt das Tablet."
  nsDialogs::Create 1018
  Pop $Dialog
  ${NSD_CreateLabel} 0 0 100% 44u "1.  Am Tablet die Okki-App öffnen und anmelden.$\r$\n2.  Einstellungen › Autodarts öffnen und „Scheibe verbinden“ tippen.$\r$\n3.  Die sechs Ziffern hier eingeben:"
  Pop $0
  ${NSD_CreateText} 0 46u 90u 20u ""
  Pop $CodeFeld
  CreateFont $1 "Segoe UI" 16 700
  SendMessage $CodeFeld ${WM_SETFONT} $1 1
  ${NSD_SetTextLimit} $CodeFeld 7
  ${NSD_CreateLabel} 0 76u 100% 24u "Kein Tablet zur Hand? Lass das Feld leer. Das geht später im Startmenü unter Okki Liga › „Kameras und Tablet einrichten“."
  Pop $0
  GetDlgItem $0 $HWNDPARENT 3
  EnableWindow $0 0
  ${NSD_SetFocus} $CodeFeld
  nsDialogs::Show
FunctionEnd

Function CodeSenden
  ${NSD_GetText} $CodeFeld $0
  ${If} $0 == ""
    Return
  ${EndIf}
  ; Leerzeichen und alles andere ausser Ziffern raus
  StrCpy $1 ""
  StrCpy $2 0
  ${Do}
    StrCpy $3 $0 1 $2
    ${If} $3 == ""
      ${ExitDo}
    ${EndIf}
    ${If} $3 S>= "0"
    ${AndIf} $3 S<= "9"
      StrCpy $1 "$1$3"
    ${EndIf}
    IntOp $2 $2 + 1
  ${Loop}
  StrLen $2 $1
  ${If} $2 <> 6
    MessageBox MB_OK|MB_ICONEXCLAMATION "Der Code hat sechs Ziffern."
    Abort
  ${EndIf}
  Delete "$Ini"
  ExecWait '"$PLUGINSDIR\autodarts-bruecke.exe" --code $1 --ergebnis "$Ini"' $2
  ReadINIStr $3 "$Ini" "ergebnis" "ok"
  ${If} $3 != "1"
    ReadINIStr $4 "$Ini" "ergebnis" "fehler"
    ${If} $4 == ""
      StrCpy $4 "Unbekannter Fehler ($2)."
    ${EndIf}
    MessageBox MB_OK|MB_ICONEXCLAMATION "$4"
    Abort
  ${EndIf}
  StrCpy $Verbunden "1"
FunctionEnd

; ---------- Fertig ----------
Function FertigZeigen
  !insertmacro MUI_HEADER_TEXT "Installiert" "Das bleibt noch, einmalig und von Hand."
  nsDialogs::Create 1018
  Pop $Dialog
  ${If} $HatAutodarts == "1"
    StrCpy $Ende "1.  In Autodarts anmelden und das Board anlegen."
  ${Else}
    StrCpy $Ende "1.  Autodarts Desktop laden und installieren, dort anmelden und das Board anlegen."
  ${EndIf}
  StrCpy $Ende "$Ende$\r$\n2.  Die drei Kameras zuordnen, „Calibrate“ drücken und die Erkennung starten."
  ${If} $Wo == "pc"
    StrCpy $Ende "$Ende$\r$\n3.  Die Okki-App öffnen, anmelden, dann Einstellungen › Autodarts › „Einschalten“. Fragt der Browser nach dem lokalen Netzwerk: Zulassen."
  ${ElseIf} $Verbunden == "1"
    StrCpy $Ende "$Ende$\r$\n3.  Das Tablet ist verbunden und zählt, sobald die Kameras bereit sind."
  ${Else}
    StrCpy $Ende "$Ende$\r$\n3.  Das Tablet verbinden: Startmenü › Okki Liga › „Kameras und Tablet einrichten“."
  ${EndIf}
  ${NSD_CreateLabel} 0 0 100% 58u "$Ende"
  Pop $0
  ${If} $HatAutodarts != "1"
    ${NSD_CreateButton} 0 60u 130u 16u "Autodarts herunterladen"
    Pop $0
    ${NSD_OnClick} $0 AutodartsLaden
  ${EndIf}
  ${If} $Wo == "pc"
    ${NSD_CreateButton} 138u 60u 130u 16u "Okki-App öffnen"
    Pop $0
    ${NSD_OnClick} $0 AppOeffnen
  ${EndIf}
  ${If} $Hinweis != ""
    ${NSD_CreateLabel} 0 80u 100% 34u "Zugeklappt weiterlaufen: $Hinweis"
    Pop $0
  ${EndIf}
  ${NSD_CreateCheckbox} 0 122u 100% 11u "Im Browser anzeigen, was noch fehlt"
  Pop $SeiteFeld
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:Fertigstellen"
  GetDlgItem $0 $HWNDPARENT 3
  EnableWindow $0 0
  GetDlgItem $0 $HWNDPARENT 2
  EnableWindow $0 0
  nsDialogs::Show
FunctionEnd

Function AutodartsLaden
  Pop $0
  ExecShell "open" "https://autodarts.com/downloads"
FunctionEnd

Function AppOeffnen
  Pop $0
  Exec '"$INSTDIR\autodarts-bruecke.exe" --app-fenster'
FunctionEnd

Function FertigSchluss
  ${NSD_GetState} $SeiteFeld $0
  ${If} $0 = ${BST_CHECKED}
    ExecShell "open" "http://127.0.0.1:3190/"
  ${EndIf}
FunctionEnd

; ---------- Deinstallieren ----------
Section "Uninstall"
  DetailPrint "Einstellungen zurücknehmen …"
  InitPluginsDir
  CopyFiles /SILENT "$INSTDIR\autodarts-bruecke.exe" "$PLUGINSDIR"
  ExecWait '"$PLUGINSDIR\autodarts-bruecke.exe" --entfernen'
  Delete "$DESKTOP\Okki Liga.lnk"
  RMDir /r "$SMPROGRAMS\Okki Liga"
  Delete "$INSTDIR\autodarts-bruecke.exe"
  Delete "$INSTDIR\okki.ico"
  Delete "$INSTDIR\LIZENZ-autodarts-dartcounter-bridge.txt"
  Delete "$INSTDIR\start.json"
  Delete "$INSTDIR\kopplung.json"
  Delete "$INSTDIR\energie.json"
  Delete "$INSTDIR\autostart-gefragt"
  Delete "$INSTDIR\deinstallieren.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNREG}"
  DeleteRegKey HKCU "${REG}"
SectionEnd
