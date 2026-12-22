; Windows may have cached the shortcut's icon while the program was still being copied:
; tell the shell to look at the icons again (SHCNE_ASSOCCHANGED, SHCNF_FLUSH).
!macro NSIS_HOOK_POSTINSTALL
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)'
!macroend
