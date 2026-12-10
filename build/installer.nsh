; Clipboard Vibe - 自定义安装向导页面
; 在「选择安装目录」之后增加「启动选项」页，由用户决定是否开机自启动。
; 选择结果通过 HKCU\...\Run 注册表项实现（当前用户级，无需管理员权限）。

!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"

!ifndef BUILD_UNINSTALLER
Var AutoLaunchCheckbox
Var AutoLaunchState
!endif

!macro customPageAfterChangeDir
  Page custom AutoLaunchPageCreate AutoLaunchPageLeave
!macroend

!ifndef BUILD_UNINSTALLER
Function AutoLaunchPageCreate
  !insertmacro MUI_HEADER_TEXT "启动选项" "选择 Clipboard Vibe 是否随 Windows 自动启动"

  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}

  ${NSD_CreateCheckbox} 0 12u 100% 12u "开机时自动启动 Clipboard Vibe"
  Pop $AutoLaunchCheckbox

  ; 已是安装/升级时，沿用现有的自启动状态；首次安装默认勾选
  ClearErrors
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Clipboard Vibe"
  ${If} ${Errors}
    ${NSD_SetState} $AutoLaunchCheckbox ${BST_CHECKED}
  ${ElseIf} $0 == ""
    ${NSD_SetState} $AutoLaunchCheckbox ${BST_UNCHECKED}
  ${Else}
    ${NSD_SetState} $AutoLaunchCheckbox ${BST_CHECKED}
  ${EndIf}

  nsDialogs::Show
FunctionEnd

Function AutoLaunchPageLeave
  ${NSD_GetState} $AutoLaunchCheckbox $AutoLaunchState
FunctionEnd
!endif

!macro customInstall
  ; 静默安装（如 /S）时不会显示该页面，此时保持原有设置不变
  ${If} $AutoLaunchState == ${BST_CHECKED}
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Clipboard Vibe" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
  ${ElseIf} $AutoLaunchState == ${BST_UNCHECKED}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Clipboard Vibe"
  ${EndIf}
!macroend

!macro customUnInstall
  ; 覆盖升级时不删除；真正卸载时移除自启动项
  ${IfNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Clipboard Vibe"
  ${EndIf}
!macroend
