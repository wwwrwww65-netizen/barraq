; MISTER SMART POS — Custom NSIS Installer Hook
; Captures marketer referral code from installer filename (e.g. MisterSmart-Setup-REF_CODE.exe)
; and writes referral.json into both %ProgramData%\MisterSmart and %AppData%\baraaq.

!macro customInstall
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5

  ; $EXEFILE holds the exact filename launched by the user (e.g. MisterSmart-Setup-REF_AHMED20.exe)
  StrCpy $0 "$EXEFILE"
  StrLen $1 $0
  StrCpy $2 0
  StrCpy $3 ""

  ; Scan for "REF_" (case-insensitive via StrCmp)
  loop_find_ref:
    IntCmp $2 $1 done_find_ref done_find_ref 0
    StrCpy $4 $0 4 $2
    StrCmp $4 "REF_" found_ref
    IntOp $2 $2 + 1
    Goto loop_find_ref

  found_ref:
    IntOp $2 $2 + 4
    loop_read_code:
      IntCmp $2 $1 done_find_ref done_find_ref 0
      StrCpy $4 $0 1 $2
      ; Stop at '.' (extension), space, or parenthesis (e.g. " (1)")
      StrCmp $4 "." done_find_ref
      StrCmp $4 " " done_find_ref
      StrCmp $4 "(" done_find_ref
      StrCmp $4 ")" done_find_ref
      StrCpy $3 "$3$4"
      StrLen $5 $3
      IntCmp $5 40 done_find_ref 0 done_find_ref
      IntOp $2 $2 + 1
      Goto loop_read_code

  done_find_ref:
    StrLen $5 $3
    IntCmp $5 2 write_ref_files skip_ref_write write_ref_files

  write_ref_files:
    ; 1. Write to %ProgramData%\MisterSmart\referral.json (accessible to all Windows users even after UAC)
    SetShellVarContext all
    CreateDirectory "$APPDATA\MisterSmart"
    ClearErrors
    FileOpen $4 "$APPDATA\MisterSmart\referral.json" w
    IfErrors skip_all_users
    FileWrite $4 '{"referralCode":"$3","source":"installer_filename"}'
    FileClose $4
    skip_all_users:

    ; 2. Also write to current user's %AppData%\baraaq\referral.json
    SetShellVarContext current
    CreateDirectory "$APPDATA\baraaq"
    ClearErrors
    FileOpen $4 "$APPDATA\baraaq\referral.json" w
    IfErrors skip_ref_write
    FileWrite $4 '{"referralCode":"$3","source":"installer_filename"}'
    FileClose $4

  skip_ref_write:
    SetShellVarContext all
    Pop $5
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Pop $0

  ; Purge any auto-generated Windows Firewall BLOCK rules (e.g. Public profile Block created when user dismissed prompt)
  ; In Windows Firewall, an explicit Block rule overrides every Allow rule — breaking offline/no-internet LAN sync!
  ; Then add clean Allow rules scoped STRICTLY to RFC1918 Private LAN + Link-Local ranges (NEVER exposed to the internet).
  Push $0
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name=all program="$INSTDIR\Mister Smart.exe"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Mister Smart"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Mister Casher"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Mister Smart POS App LAN TCP"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Mister Smart POS App LAN UDP"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Mister Smart POS LAN Sync (TCP 41235)"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Mister Smart POS LAN Discovery (UDP 41234)"'
  Pop $0

  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="Mister Smart POS App LAN TCP" dir=in action=allow program="$INSTDIR\Mister Smart.exe" protocol=TCP localport=41235 remoteip=10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,169.254.0.0/16 profile=private,domain,public enable=yes'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="Mister Smart POS App LAN UDP" dir=in action=allow program="$INSTDIR\Mister Smart.exe" protocol=UDP localport=41234 remoteip=10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,169.254.0.0/16 profile=private,domain,public enable=yes'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="Mister Smart POS LAN Sync (TCP 41235)" dir=in action=allow protocol=TCP localport=41235 remoteip=10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,169.254.0.0/16 profile=private,domain,public enable=yes'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="Mister Smart POS LAN Discovery (UDP 41234)" dir=in action=allow protocol=UDP localport=41234 remoteip=10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,169.254.0.0/16 profile=private,domain,public enable=yes'
  Pop $0
  Pop $0
!macroend

!macro customUnInstall
  Push $0
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Mister Smart POS App LAN TCP"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Mister Smart POS App LAN UDP"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Mister Smart POS LAN Sync (TCP 41235)"'
  Pop $0
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="Mister Smart POS LAN Discovery (UDP 41234)"'
  Pop $0
  Pop $0
!macroend
