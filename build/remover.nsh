; Ao desinstalar (e nao numa atualizacao), tira o atalho de "Abrir junto com o Windows".
!macro customUnInstall
  ${ifNot} ${isUpdated}
    Delete "$SMSTARTUP\Onio.lnk"
  ${endIf}
!macroend
